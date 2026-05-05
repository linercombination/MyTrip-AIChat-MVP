const RETRY_OPTIONS = {
  maxAttempts: 4,
  initialDelayMs: 1200,
  maxDelayMs: 8000,
  jitterRatio: 0.35,
};

export async function* createOpenAiStream({
  apiKey,
  model,
  baseUrl,
  messages,
  onRetry,
  signal,
}) {
  const requestUrl = buildChatCompletionsUrl(baseUrl);
  const requestBody = JSON.stringify({
    model,
    messages: messages.map((message) => ({
      role: normalizeRole(message.role),
      content: message.content,
    })),
    stream: true,
    temperature: 0.7,
    top_p: 0.9,
    max_tokens: 2048,
  });

  let attempt = 0;
  let hasYieldedText = false;

  while (attempt <= RETRY_OPTIONS.maxAttempts) {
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
      console.log('开始从LLM获取数据');
      while (true) {
        throwIfAborted(signal);
        const { done, value } = await reader.read();
        if (done) {
          console.log('停止从LLM获取数据');
          // flush decoder 的尾字节，并处理未以空行结束的最后一个 SSE 事件。
          buffer = normalizeSseBuffer(buffer + decoder.decode());
          const { deltas } = readSseTextDeltas([buffer]);
          for (const text of deltas) {
            hasYieldedText = true;
            yield text;
          }
          console.log('LLM获取的数据输出完毕');
          return;
        }

        buffer = normalizeSseBuffer(
          buffer + decoder.decode(value, { stream: true }),
        );
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        const { deltas, done: streamDone } = readSseTextDeltas(events);
        for (const text of deltas) {
          hasYieldedText = true;
          yield text;
        }
        if (streamDone) {
          return;
        }
      }
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) {
        throw toAbortError();
      }

      const canRetry = shouldRetryUpstream(error) && !hasYieldedText;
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
        return { deltas, done: true };
      }

      const payload = JSON.parse(line);
      const text = payload?.choices?.[0]?.delta?.content || '';

      if (text) {
        deltas.push(text);
      }
    }
  }

  return { deltas, done: false };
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
