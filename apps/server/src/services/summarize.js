const SUMMARY_TIMEOUT_MS = 8000;

const SYSTEM_PROMPT = `你是对话上下文的压缩器。用中文总结接下来的对话历史，目标是保留：
1. 实体（人物、地点、时间、产品名等）；
2. 已经做出的决定与约束；
3. 用户偏好与禁忌；
4. 尚未解决的问题与下一步动作。

要求：
- 全文使用中文；
- 长度不超过 400 字；
- 用项目符号或短段落，避免空话；
- 不要复述与上述要点无关的客套或寒暄；
- 如果提供了「上一份摘要」，在它的基础上增量更新而不是从头重写。`;

export async function createSummary({
  apiKey,
  baseUrl,
  model,
  messages,
  previousSummary,
  signal,
}) {
  if (!apiKey || !baseUrl || !model) {
    return {
      ok: false,
      status: 400,
      error: 'missing summary model or credentials',
    };
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: false, status: 400, error: 'messages must be non-empty' };
  }

  const requestUrl = buildChatCompletionsUrl(baseUrl);
  const userInstruction = buildUserInstruction(messages, previousSummary);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUMMARY_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  signal?.addEventListener('abort', onParentAbort);

  try {
    const response = await fetch(requestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: false,
        temperature: 0.2,
        max_tokens: 600,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userInstruction },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await safeReadText(response);
      return {
        ok: false,
        status: 502,
        error:
          readUpstreamMessage(text) ||
          `summary upstream failed with status ${response.status}`,
      };
    }

    const payload = await response.json().catch(() => null);
    const summary = payload?.choices?.[0]?.message?.content?.trim() || '';

    if (!summary) {
      return {
        ok: false,
        status: 502,
        error: 'summary upstream returned empty content',
      };
    }

    return { ok: true, summary };
  } catch (error) {
    if (error?.name === 'AbortError') {
      if (signal?.aborted) {
        return { ok: false, status: 499, error: 'request aborted by client' };
      }
      return { ok: false, status: 502, error: 'summary upstream timeout' };
    }
    return {
      ok: false,
      status: 502,
      error: error?.message || 'summary upstream failed',
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

export function resolveSummaryModel({ requestModel, env }) {
  const candidates = [
    typeof requestModel === 'string' ? requestModel.trim() : '',
    typeof env.LLM_SUMMARY_MODEL_ID === 'string'
      ? env.LLM_SUMMARY_MODEL_ID.trim()
      : '',
    typeof env.LLM_MODEL_ID === 'string' ? env.LLM_MODEL_ID.trim() : '',
  ];
  return candidates.find((value) => value.length > 0) || '';
}

function buildUserInstruction(messages, previousSummary) {
  const transcript = messages
    .map(
      (message, index) =>
        `[${index + 1}] ${normalizeRoleLabel(message.role)}: ${
          message.content || ''
        }`,
    )
    .join('\n');

  if (previousSummary) {
    return `已有摘要：\n${previousSummary}\n\n新增对话：\n${transcript}\n\n请基于已有摘要做增量更新。`;
  }
  return `请总结以下对话：\n${transcript}`;
}

function normalizeRoleLabel(role) {
  if (role === 'assistant') {
    return '助手';
  }
  if (role === 'system') {
    return '系统';
  }
  return '用户';
}

function buildChatCompletionsUrl(baseUrl) {
  const normalizedBaseUrl = String(baseUrl || '')
    .trim()
    .replace(/\/+$/, '');
  return `${normalizedBaseUrl}/chat/completions`;
}

async function safeReadText(response) {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

function readUpstreamMessage(text) {
  if (!text) {
    return '';
  }
  try {
    const parsed = JSON.parse(text);
    return parsed?.error?.message || parsed?.message || '';
  } catch {
    return text;
  }
}
