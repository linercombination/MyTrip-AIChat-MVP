import { useCallback, useMemo, useRef } from 'react';
import { prepareChatMessages } from '../services/contextOrchestrator';
import { createTypewriterSink } from '../services/typewriterSink';
import { streamPostSse } from '../services/streamPostSse';
import { useAppStore } from '../store/useAppStore';

const RETRY_OPTIONS = {
  maxAttempts: 4,
  initialDelayMs: 1200,
  maxDelayMs: 8000,
  jitterRatio: 0.35,
};

/**
 * 这个 hook 负责把消息存储、上下文滑窗和流式渲染组织成一条完整链路。
 */
export function useChatController() {
  const messageMap = useAppStore((state) => state.messageMap);
  const messageOrder = useAppStore((state) => state.messageOrder);
  const composerValue = useAppStore((state) => state.composerValue);
  const isStreaming = useAppStore((state) => state.isStreaming);
  const setComposerValue = useAppStore((state) => state.setComposerValue);
  const setIsStreaming = useAppStore((state) => state.setIsStreaming);
  const setConnectionState = useAppStore((state) => state.setConnectionState);
  const setRetryMeta = useAppStore((state) => state.setRetryMeta);
  const setSessionId = useAppStore((state) => state.setSessionId);
  const appendConversation = useAppStore((state) => state.appendConversation);
  const patchMessage = useAppStore((state) => state.patchMessage);
  const resetRetryMeta = useAppStore((state) => state.resetRetryMeta);
  const setCurrentSummary = useAppStore((state) => state.setCurrentSummary);
  const markSummaryFallbackToastShown = useAppStore(
    (state) => state.markSummaryFallbackToastShown,
  );
  const abortRef = useRef(null);
  const writerRef = useRef(null);
  // 同步互斥锁：zustand 的 isStreaming 在 await prepareChatMessages 之前还没置 true，
  // 闸门有窗口期，第二次点击/Enter 能穿过。ref 改值是同步的，能在第一行就挡住重入。
  const sendingRef = useRef(false);

  // 不直接在 zustand selector 里返回新数组，避免每次订阅都生成新引用导致运行时死循环。
  const messages = useMemo(
    () => messageOrder.map((id) => messageMap.get(id)).filter(Boolean),
    [messageMap, messageOrder],
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    writerRef.current?.clear();
    abortRef.current = null;
    setIsStreaming(false);
    setConnectionState('aborted');
  }, [setConnectionState, setIsStreaming]);

  const sendMessage = useCallback(
    async (overridePrompt) => {
      if (sendingRef.current) {
        return;
      }
      const prompt = (
        overridePrompt ?? useAppStore.getState().composerValue
      ).trim();

      if (!prompt || useAppStore.getState().isStreaming) {
        return;
      }
      sendingRef.current = true;

      const currentState = useAppStore.getState();
      const fullHistory = currentState.messageOrder
        .map((id) => currentState.messageMap.get(id))
        .filter(Boolean)
        .map((message) => ({ role: message.role, content: message.content }));
      const userMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: prompt,
      };
      const assistantMessageId = crypto.randomUUID();
      let contextWindow;
      try {
        contextWindow = await prepareChatMessages({
          history: fullHistory,
          userMessage: { role: 'user', content: prompt },
          runtimeSettings: currentState.runtimeSettings,
          previousSummary: currentState.currentSummary,
          summarizedCount: currentState.summarizedCount,
        });
      } catch (error) {
        // prepare 阶段出错时，必须主动释放锁，否则后续 sendMessage 永远被挡住。
        sendingRef.current = false;
        throw error;
      }

      if (
        contextWindow.fallbackReason === 'summary-failed' &&
        !currentState.summaryFallbackToastShown
      ) {
        markSummaryFallbackToastShown();
      }
      if (contextWindow.summaryUsed) {
        setCurrentSummary(
          contextWindow.newSummary,
          contextWindow.newSummarizedCount,
        );
      }

      appendConversation(userMessage, {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        status: 'pending',
      });
      setComposerValue('');
      setIsStreaming(true);
      setConnectionState('connecting');

      writerRef.current = createTypewriterSink({
        delayMs: 18,
        onFlush: (chunk) => {
          patchMessage(assistantMessageId, (message) => ({
            ...message,
            content: `${message.content}${chunk}`,
            status: 'streaming',
          }));
        },
      });

      const abortController = new AbortController();
      abortRef.current = abortController;

      try {
        await streamPostSse({
          url: '/api/chat',
          body: {
            sessionId: useAppStore.getState().sessionId,
            messages: contextWindow.messages,
            prompt,
            apiKey: useAppStore.getState().runtimeSettings.apiKey,
            model: useAppStore.getState().runtimeSettings.model,
            baseUrl: useAppStore.getState().runtimeSettings.baseUrl,
            mode: useAppStore.getState().runtimeSettings.responseMode,
            contextMeta: {
              summaryUsed: Boolean(contextWindow.summaryUsed),
              fallbackReason: contextWindow.fallbackReason || '',
              usedTokens: contextWindow.usedTokens,
              availableBudget: contextWindow.availableBudget,
            },
          },
          signal: abortController.signal,
          retry: RETRY_OPTIONS,
          onOpen: () => setConnectionState('streaming'),
          onSession: ({ sessionId }) => {
            if (sessionId) {
              setSessionId(sessionId);
            }
          },
          onRetry: ({ attempt, maxAttempts, delayMs }) => {
            setConnectionState('retrying');
            setRetryMeta({
              attempt,
              maxAttempts,
              scope: 'client',
              delayMs: delayMs || 0,
              statusCode: 0,
            });
          },
          onServerRetry: ({ attempt, maxAttempts, delayMs, statusCode }) => {
            setConnectionState('upstream-retrying');
            setRetryMeta({
              attempt,
              maxAttempts,
              scope: 'upstream',
              delayMs: delayMs || 0,
              statusCode: statusCode || 0,
            });
          },
          onToken: (token) => {
            setConnectionState('streaming');
            writerRef.current?.push(token);
          },
          onComplete: async () => {
            await writerRef.current?.drain();
            patchMessage(assistantMessageId, (message) => ({
              ...message,
              status: 'done',
            }));
            setConnectionState('idle');
            resetRetryMeta();
            // console.log('前端完成数据消耗',Date.now())
          },
        });
      } catch (error) {
        const status = error.name === 'AbortError' ? 'aborted' : 'error';
        writerRef.current?.clear();
        patchMessage(assistantMessageId, (message) => ({
          ...message,
          content:
            status === 'error'
              ? `${message.content}\n\n> 当前响应已中断，请检查网络或稍后重试。`
              : message.content,
          status,
        }));
        setConnectionState(status);
      } finally {
        sendingRef.current = false;
        setIsStreaming(false);
        abortRef.current = null;
        writerRef.current = null;
      }
    },
    [
      appendConversation,
      markSummaryFallbackToastShown,
      patchMessage,
      resetRetryMeta,
      setComposerValue,
      setConnectionState,
      setCurrentSummary,
      setIsStreaming,
      setRetryMeta,
      setSessionId,
    ],
  );

  const runDemoPrompt = useCallback(() => {
    sendMessage(
      '请演示流式输出、Markdown 渲染、代码高亮、复制按钮和虚拟列表效果。',
    );
  }, [sendMessage]);

  return {
    messages,
    composerValue,
    isStreaming,
    sendMessage,
    stopStreaming,
    runDemoPrompt,
  };
}
