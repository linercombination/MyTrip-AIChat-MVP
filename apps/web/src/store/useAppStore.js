import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export const starterPrompt = `你是 MyTrip 的 AI 旅行助理。请帮我规划一次 3 天 2 晚的杭州行程：

- 预算控制在 3000 元以内
- 第一天上午到达，第三天下午返程
- 喜欢城市漫步、咖啡馆和夜景
- 输出请包含每日安排、交通建议和注意事项`;

const welcomeMessage =
  '# 欢迎使用 MyTrip\n\n你可以直接输入旅行规划问题，或点击右上角 `运行 Demo` 查看流式输出、Markdown 渲染和虚拟列表效果。';

const initialRetryMeta = {
  attempt: 0,
  maxAttempts: 4,
  scope: 'idle',
  delayMs: 0,
  statusCode: 0,
};

export const RESPONSE_MODES = ['fast', 'think', 'deep'];
const RESPONSE_MODE_SET = new Set(RESPONSE_MODES);

export const DEFAULT_RUNTIME_SETTINGS = {
  apiKey: '',
  model: '',
  baseUrl: '',
  summaryModel: '',
  contextBudget: 2400,
  keepRecentN: 6,
  responseMode: 'think',
};

const initialWelcomeId = crypto.randomUUID();

/**
 * 会话记录拆成两部分维护：
 * 1. messageMap: 按 id 存储消息实体
 * 2. messageOrder: 单独存渲染顺序
 *
 * sessionId 由后端生成，前端这里只负责缓存和后续回传。
 */
export const useAppStore = create(
  persist(
    (set) => ({
      theme: 'light',
      isSettingsOpen: false,
      runtimeSettings: { ...DEFAULT_RUNTIME_SETTINGS },
      currentSummary: '',
      summarizedCount: 0,
      summaryFallbackToastShown: false,
      sessionId: '',
      messageMap: new Map([
        [
          initialWelcomeId,
          {
            id: initialWelcomeId,
            role: 'assistant',
            status: 'ready',
            content: welcomeMessage,
          },
        ],
      ]),
      messageOrder: [initialWelcomeId],
      composerValue: starterPrompt,
      isStreaming: false,
      connectionState: 'idle',
      retryMeta: initialRetryMeta,

      setTheme: (updater) =>
        set((state) => ({
          theme: typeof updater === 'function' ? updater(state.theme) : updater,
        })),
      openSettings: () => set({ isSettingsOpen: true }),
      closeSettings: () => set({ isSettingsOpen: false }),
      saveRuntimeSettings: (runtimeSettings) =>
        set({ runtimeSettings: normalizeRuntimeSettings(runtimeSettings) }),
      updateRuntimeSettings: (partial) =>
        set((state) => ({
          runtimeSettings: normalizeRuntimeSettings({
            ...state.runtimeSettings,
            ...partial,
          }),
        })),
      setResponseMode: (mode) =>
        set((state) => ({
          runtimeSettings: normalizeRuntimeSettings({
            ...state.runtimeSettings,
            responseMode: mode,
          }),
        })),
      setCurrentSummary: (summary, summarizedCount) =>
        set({
          currentSummary: typeof summary === 'string' ? summary : '',
          summarizedCount:
            Number.isInteger(summarizedCount) && summarizedCount >= 0
              ? summarizedCount
              : 0,
        }),
      markSummaryFallbackToastShown: () =>
        set({ summaryFallbackToastShown: true }),
      resetSummaryFallbackToast: () =>
        set({ summaryFallbackToastShown: false }),
      setSessionId: (sessionId) => set({ sessionId }),
      setComposerValue: (composerValue) => set({ composerValue }),
      setIsStreaming: (isStreaming) => set({ isStreaming }),
      setConnectionState: (connectionState) => set({ connectionState }),
      setRetryMeta: (retryMeta) => set({ retryMeta }),

      appendConversation: (userMessage, assistantMessage) =>
        set((state) => {
          const nextMap = new Map(state.messageMap);
          nextMap.set(userMessage.id, userMessage);
          nextMap.set(assistantMessage.id, assistantMessage);

          return {
            messageMap: nextMap,
            messageOrder: [
              ...state.messageOrder,
              userMessage.id,
              assistantMessage.id,
            ],
          };
        }),

      patchMessage: (messageId, updater) =>
        set((state) => {
          const current = state.messageMap.get(messageId);
          if (!current) {
            return state;
          }

          const nextMap = new Map(state.messageMap);
          nextMap.set(messageId, updater(current));

          return {
            messageMap: nextMap,
          };
        }),

      resetRetryMeta: () => set({ retryMeta: initialRetryMeta }),
    }),
    {
      name: 'mytrip-app-store',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        theme: state.theme,
        runtimeSettings: state.runtimeSettings,
        sessionId: state.sessionId,
      }),
      merge: (persisted, current) => {
        if (!persisted || typeof persisted !== 'object') {
          return current;
        }
        return {
          ...current,
          ...persisted,
          runtimeSettings: normalizeRuntimeSettings({
            ...DEFAULT_RUNTIME_SETTINGS,
            ...(persisted.runtimeSettings || {}),
          }),
        };
      },
    },
  ),
);

export function selectOrderedMessages(state) {
  return state.messageOrder
    .map((id) => state.messageMap.get(id))
    .filter(Boolean);
}

export function getActiveContextConfig(state) {
  const settings = state?.runtimeSettings || DEFAULT_RUNTIME_SETTINGS;
  return {
    contextBudget: settings.contextBudget,
    keepRecentN: settings.keepRecentN,
  };
}

function normalizeRuntimeSettings(raw) {
  const merged = { ...DEFAULT_RUNTIME_SETTINGS, ...(raw || {}) };
  const contextBudget = Number(merged.contextBudget);
  const keepRecentN = Number(merged.keepRecentN);
  return {
    apiKey: typeof merged.apiKey === 'string' ? merged.apiKey : '',
    model: typeof merged.model === 'string' ? merged.model : '',
    baseUrl: typeof merged.baseUrl === 'string' ? merged.baseUrl : '',
    summaryModel:
      typeof merged.summaryModel === 'string' ? merged.summaryModel : '',
    contextBudget:
      Number.isInteger(contextBudget) && contextBudget > 0
        ? contextBudget
        : DEFAULT_RUNTIME_SETTINGS.contextBudget,
    keepRecentN:
      Number.isInteger(keepRecentN) && keepRecentN > 0
        ? keepRecentN
        : DEFAULT_RUNTIME_SETTINGS.keepRecentN,
    responseMode: RESPONSE_MODE_SET.has(merged.responseMode)
      ? merged.responseMode
      : DEFAULT_RUNTIME_SETTINGS.responseMode,
  };
}
