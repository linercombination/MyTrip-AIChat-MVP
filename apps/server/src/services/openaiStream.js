const RETRY_OPTIONS = {
  maxAttempts: 4,
  initialDelayMs: 1200,
  maxDelayMs: 8000,
  jitterRatio: 0.35,
};

// 三种响应长度模式的上游请求映射。fast/think 在 messages 末尾追加压缩提示；
// deep 不追加，由接续逻辑兜底完整性。
const MODE_CONFIG = {
  fast: {
    maxTokens: 1024,
    suffix: '请把答案压缩在约 800 token 之内，言简意赅。',
  },
  think: {
    maxTokens: 2048,
    suffix: '请把答案压缩在约 1800 token 之内。',
  },
  deep: {
    maxTokens: 4096,
    suffix: null,
  },
};

const DEFAULT_MODE = 'think';
const MAX_CONTINUATIONS = 3;
const MAX_ACCUMULATED_TOKENS = 8000;
const TOKEN_PER_CHAR = 1 / 1.5; // 字符数 / 1.5 估算 token，避免引入服务端 tokenizer。
const CONTINUATION_PROMPT = '请基于上文继续，不要重复已有内容。';
const CONTINUATION_LIMIT_NOTICE_ROUNDS =
  '\n\n> 输出已达接续上限（接续轮数已用尽），已自动结束。';
const CONTINUATION_LIMIT_NOTICE_TOKENS =
  '\n\n> 输出已达接续上限（累计输出量），已自动结束。';

export async function* createOpenAiStream({
  apiKey,
  model,
  baseUrl,
  messages,
  mode,
  onRetry,
  signal,
}) {
  const resolvedMode = MODE_CONFIG[mode] ? mode : DEFAULT_MODE;
  const config = MODE_CONFIG[resolvedMode];
  const continuationsEnabled = resolvedMode === 'deep';

  const requestUrl = buildChatCompletionsUrl(baseUrl);
  const baseMessages = messages.map((message) => ({
    role: normalizeRole(message.role),
    content: message.content,
  }));

  let continuationCount = 0;
  let yieldedTextSoFar = '';
  console.log('开始从LLM获取数据', { mode: resolvedMode });

  while (true) {
    const roundMessages = buildRoundMessages({
      baseMessages,
      suffix: config.suffix,
      continuationCount,
      yieldedTextSoFar,
    });
    const requestBody = JSON.stringify({
      model,
      messages: roundMessages,
      stream: true,
      temperature: 0.7,
      top_p: 0.9,
      max_tokens: config.maxTokens,
    });

    let attempt = 0;
    let hasYieldedTextThisRound = false;
    let lastFinishReason = null;
    let roundDone = false;

    // 单轮 retry 循环（5xx/429/网络错误内部重试）；与之前行为一致。
    while (!roundDone && attempt <= RETRY_OPTIONS.maxAttempts) {
      try {
        throwIfAborted(signal);

        const response = await fetch(requestUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: requestBody,
          signal,
        });

        if (!response.ok || !response.body) {
          throw await createUpstreamHttpError(response);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          throwIfAborted(signal);
          const { done, value } = await reader.read();
          if (done) {
            buffer = normalizeSseBuffer(buffer + decoder.decode());
            const { deltas, finishReason } = readSseTextDeltas([buffer]);
            if (finishReason) {
              lastFinishReason = finishReason;
            }
            for (const text of deltas) {
              hasYieldedTextThisRound = true;
              yieldedTextSoFar += text;
              yield text;
            }
            roundDone = true;
            break;
          }

          buffer = normalizeSseBuffer(
            buffer + decoder.decode(value, { stream: true }),
          );
          const events = buffer.split('\n\n');
          buffer = events.pop() || '';

          const {
            deltas,
            done: streamDone,
            finishReason,
          } = readSseTextDeltas(events);
          if (finishReason) {
            lastFinishReason = finishReason;
          }
          for (const text of deltas) {
            hasYieldedTextThisRound = true;
            yieldedTextSoFar += text;
            yield text;
          }
          if (streamDone) {
            roundDone = true;
            break;
          }
        }
      } catch (error) {
        if (isAbortError(error) || signal?.aborted) {
          throw toAbortError();
        }

        // 已经有内容 yield 出去就不能重试整轮（会造成内容重复）。
        const canRetry = shouldRetryUpstream(error) && !hasYieldedTextThisRound;
        attempt += 1;

        if (!canRetry || attempt > RETRY_OPTIONS.maxAttempts) {
          throw mapOpenAiError(error);
        }

        const delay = getRetryDelay({
          attempt,
          initialDelayMs: RETRY_OPTIONS.initialDelayMs,
          maxDelayMs: RETRY_OPTIONS.maxDelayMs,
          jitterRatio: RETRY_OPTIONS.jitterRatio,
          retryAfterMs: error.retryAfterMs,
        });

        onRetry?.({
          scope: 'upstream',
          attempt,
          maxAttempts: RETRY_OPTIONS.maxAttempts,
          delayMs: delay,
          statusCode: error.statusCode || 0,
        });

        await sleep(delay, signal);
      }
    }

    // 单轮（含可能的重试）已结束，根据 finish_reason 决定是否接续。
    if (!continuationsEnabled) {
      console.log('LLM获取的数据输出完毕', { mode: resolvedMode });
      return;
    }
    if (lastFinishReason !== 'length') {
      console.log('LLM获取的数据输出完毕', {
        mode: resolvedMode,
        finishReason: lastFinishReason,
      });
      return;
    }
    if (continuationCount >= MAX_CONTINUATIONS) {
      console.log('深度模式命中接续轮数上限，停止接续', { continuationCount });
      yield CONTINUATION_LIMIT_NOTICE_ROUNDS;
      return;
    }
    if (yieldedTextSoFar.length * TOKEN_PER_CHAR >= MAX_ACCUMULATED_TOKENS) {
      console.log('深度模式命中累计 token 上限，停止接续', {
        yieldedChars: yieldedTextSoFar.length,
      });
      yield CONTINUATION_LIMIT_NOTICE_TOKENS;
      return;
    }

    continuationCount += 1;
    console.log('深度模式触发接续', {
      round: continuationCount,
      yieldedChars: yieldedTextSoFar.length,
    });
  }
}

function buildRoundMessages({
  baseMessages,
  suffix,
  continuationCount,
  yieldedTextSoFar,
}) {
  const messages = [...baseMessages];
  if (suffix) {
    messages.push({ role: 'system', content: suffix });
  }
  if (continuationCount > 0) {
    messages.push({ role: 'assistant', content: yieldedTextSoFar });
    messages.push({ role: 'system', content: CONTINUATION_PROMPT });
  }
  return messages;
}

function buildChatCompletionsUrl(baseUrl) {
  const normalizedBaseUrl = String(baseUrl || '')
    .trim()
    .replace(/\/+$/, '');
  return `${normalizedBaseUrl}/chat/completions`;
}

function normalizeSseBuffer(text) {
  return String(text || '').replace(/\r\n/g, '\n');
}

function readSseTextDeltas(events) {
  const list = Array.isArray(events) ? events : [events];
  const deltas = [];
  let lastFinishReason = null;

  for (const event of list) {
    if (!event) {
      continue;
    }

    const dataLines = event
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.replace(/^data:\s?/, '').trim())
      .filter(Boolean);

    for (const line of dataLines) {
      if (line === '[DONE]') {
        return { deltas, done: true, finishReason: lastFinishReason };
      }

      const payload = JSON.parse(line);
      const text = payload?.choices?.[0]?.delta?.content || '';
      const reason = payload?.choices?.[0]?.finish_reason;

      if (text) {
        deltas.push(text);
      }
      if (reason) {
        lastFinishReason = reason;
      }
    }
  }

  return { deltas, done: false, finishReason: lastFinishReason };
}

function normalizeRole(role) {
  if (role === 'system' || role === 'assistant') {
    return role;
  }

  return 'user';
}

function shouldRetryUpstream(error) {
  if (error?.name === 'TypeError') {
    return true;
  }

  return error?.statusCode === 429 || error?.statusCode >= 500;
}

async function createUpstreamHttpError(response) {
  const responseText = await safeReadResponseText(response);
  const error = new Error(
    readUpstreamMessage(responseText) ||
      `LLM request failed with status ${response.status}`,
  );

  error.name = 'OpenAiHttpError';
  error.statusCode = response.status;
  error.retryAfterMs = parseRetryAfter(response.headers.get('Retry-After'));
  return error;
}

function mapOpenAiError(error) {
  if (error?.statusCode >= 500) {
    error.message = `LLM upstream failed with status ${error.statusCode}`;
  }

  return error;
}

async function safeReadResponseText(response) {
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

function getRetryDelay({
  attempt,
  initialDelayMs,
  maxDelayMs,
  jitterRatio,
  retryAfterMs,
}) {
  if (Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return retryAfterMs;
  }

  const exponentialDelay = Math.min(
    maxDelayMs,
    initialDelayMs * 2 ** (attempt - 1),
  );
  const jitterWindow = exponentialDelay * jitterRatio;
  const jitter = (Math.random() * 2 - 1) * jitterWindow;
  return Math.max(300, Math.round(exponentialDelay + jitter));
}

function parseRetryAfter(value) {
  if (!value) {
    return null;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }

  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return null;
  }

  return Math.max(0, timestamp - Date.now());
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const abortListener = () => {
      cleanup();
      reject(toAbortError());
    };

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abortListener);
    };

    signal?.addEventListener('abort', abortListener);
  });
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw toAbortError();
  }
}

function isAbortError(error) {
  return error?.name === 'AbortError';
}

function toAbortError() {
  return new DOMException('The request was aborted.', 'AbortError');
}
