import { buildContextWindow, estimateMessagesTokens } from './contextWindow';

const SUMMARIZE_TIMEOUT_MS = 10000;
const RESERVED_REPLY_TOKENS = 600;
const MAX_SINGLE_MESSAGE_TOKENS = 1200;

/**
 * 统一的上下文构造入口：
 * - 当全部历史 + 当前输入在预算内时，走原有滑窗截断；
 * - 当超预算时，调用 /api/summarize 把更早的历史压缩为 system 摘要，
 *   再拼接「最近 N 条原文 + 当前用户输入」；
 * - 摘要请求失败/超时回退到滑窗截断，调用方据 fallbackReason 决定是否提示用户。
 */
export async function prepareChatMessages({
  history,
  userMessage,
  runtimeSettings,
  previousSummary,
  summarizedCount = 0,
  apiOverrides,
}) {
  const { contextBudget, keepRecentN, summaryModel, apiKey, baseUrl } =
    runtimeSettings;

  const fullSequence = [...history, userMessage];
  const { totalTokens } = await estimateMessagesTokens(fullSequence);

  if (totalTokens <= contextBudget) {
    const fallback = await buildContextWindow(fullSequence, {
      maxContextTokens: contextBudget,
      reservedReplyTokens: RESERVED_REPLY_TOKENS,
      maxSingleMessageTokens: MAX_SINGLE_MESSAGE_TOKENS,
    });
    return {
      messages: fallback.messages,
      summaryUsed: false,
      newSummary: '',
      newSummarizedCount: 0,
      usedTokens: fallback.usedTokens,
      availableBudget: fallback.availableBudget,
    };
  }

  const splitIndex = Math.max(0, history.length - keepRecentN);
  const recent = history.slice(splitIndex);
  const toSummarize = history.slice(summarizedCount, splitIndex);

  if (toSummarize.length === 0) {
    const fallback = await buildContextWindow(fullSequence, {
      maxContextTokens: contextBudget,
      reservedReplyTokens: RESERVED_REPLY_TOKENS,
      maxSingleMessageTokens: MAX_SINGLE_MESSAGE_TOKENS,
    });
    return {
      messages: fallback.messages,
      summaryUsed: false,
      newSummary: previousSummary || '',
      newSummarizedCount: summarizedCount,
      usedTokens: fallback.usedTokens,
      availableBudget: fallback.availableBudget,
    };
  }

  try {
    const result = await postSummarize({
      messages: toSummarize,
      previousSummary,
      apiKey,
      model: summaryModel,
      baseUrl,
      apiOverrides,
    });

    const summary = result?.summary || previousSummary;
    if (!summary) {
      throw new Error('empty summary returned');
    }

    return finalizeWithSummary({
      summary,
      recent,
      userMessage,
      summarizedCount: splitIndex,
      cached: result?.cached,
    });
  } catch (error) {
    const fallback = await buildContextWindow(fullSequence, {
      maxContextTokens: contextBudget,
      reservedReplyTokens: RESERVED_REPLY_TOKENS,
      maxSingleMessageTokens: MAX_SINGLE_MESSAGE_TOKENS,
    });
    return {
      messages: fallback.messages,
      summaryUsed: false,
      newSummary: previousSummary || '',
      newSummarizedCount: summarizedCount,
      usedTokens: fallback.usedTokens,
      availableBudget: fallback.availableBudget,
      fallbackReason:
        error?.code === 'SUMMARY_DISABLED_IN_DEVELOP'
          ? 'summary-skipped'
          : 'summary-failed',
      fallbackError: error?.message || 'unknown summary error',
    };
  }
}

function finalizeWithSummary({
  summary,
  recent,
  userMessage,
  summarizedCount,
  cached,
}) {
  const messages = [
    { role: 'system', content: formatSummaryAsSystemMessage(summary) },
    ...recent,
    userMessage,
  ];
  return {
    messages,
    summaryUsed: true,
    summaryCached: Boolean(cached),
    newSummary: summary,
    newSummarizedCount: summarizedCount,
  };
}

function formatSummaryAsSystemMessage(summary) {
  return `以下是早期对话的中文摘要，请把它视为已经发生的上下文：\n${summary}`;
}

async function postSummarize({
  messages,
  previousSummary,
  apiKey,
  model,
  baseUrl,
  apiOverrides,
}) {
  const transport = apiOverrides?.fetch || fetch;
  const url = apiOverrides?.summarizeUrl || '/api/summarize';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUMMARIZE_TIMEOUT_MS);

  try {
    const response = await transport(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
        previousSummary,
        apiKey,
        model,
        baseUrl,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await safeReadText(response);
      const error = new Error(
        `summary endpoint returned ${response.status}: ${text || 'no body'}`,
      );
      error.code = readErrorCode(text);
      throw error;
    }

    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function safeReadText(response) {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

function readErrorCode(text) {
  if (!text) {
    return '';
  }

  try {
    const parsed = JSON.parse(text);
    return typeof parsed?.code === 'string' ? parsed.code : '';
  } catch {
    return '';
  }
}
