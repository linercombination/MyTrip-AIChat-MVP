export async function streamPostSse({
  url,
  body,
  signal,
  onOpen,
  onSession,
  onToken,
  onServerRetry,
  onServerError,
  onComplete,
  onRetry,
  retry,
  transport = fetch,
}) {
  const {
    maxAttempts = 4,
    initialDelayMs = 1000,
    maxDelayMs = 8000,
    jitterRatio = 0.2,
  } = retry || {};

  let attempt = 0;
  let hasReceivedToken = false;

  while (attempt <= maxAttempts) {
    try {
      // EventSource 不支持 POST，这里手动用 fetch 建立流式连接。
      const response = await transport(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(body),
        signal,
      });

      if (!response.ok || !response.body) {
        throw await createHttpError(response);
      }

      onOpen?.();
      // 浏览器侧按 SSE 协议增量解析，并根据 event 类型分发元数据和消息文本。
      await consumeSseStream(response.body, {
        signal,
        onSession: (session) => {
          if (session?.sessionId && body && !body.sessionId) {
            body.sessionId = session.sessionId;
          }

          onSession?.(session);
        },
        onToken: (token) => {
          hasReceivedToken = true;
          onToken?.(token);
        },
        onServerRetry,
        onServerError,
      });
      // onComplete 里可能会等待打字机把缓冲区全部刷完，这里必须 await，
      // 否则外层会提前进入 finally，造成“流结束了但最后一截还没打完”的竞态。
      console.log('后端数据返回完毕', Date.now());
      await onComplete?.();
      return;
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError') {
        throw error;
      }

      const canRetry = shouldRetryRequest(error) && !hasReceivedToken;
      attempt += 1;

      if (!canRetry || attempt > maxAttempts) {
        throw error;
      }

      const delay = getRetryDelay({
        attempt,
        initialDelayMs,
        maxDelayMs,
        jitterRatio,
        retryAfterMs: error.retryAfterMs,
      });
      onRetry?.({ attempt, maxAttempts, delayMs: delay });

      await sleep(delay, signal);
    }
  }
}

async function consumeSseStream(
  stream,
  { signal, onSession, onToken, onServerRetry, onServerError },
) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    if (signal?.aborted) {
      throw new DOMException('The user aborted a request.', 'AbortError');
    }

    const { done, value } = await reader.read();
    // console.log(done,value)
    if (done) {
      console.log('后端->前端[done]');
      // flush decoder 内部可能残留的半个 UTF-8 字符，并处理未以空行结尾的尾包事件。
      buffer = normalizeSseBuffer(
        buffer + decoder.decode(value, { stream: true }),
      );
      await dispatchSseEvents(buffer, {
        onSession,
        onToken,
        onServerRetry,
        onServerError,
      });
      console.log('末尾数据处理[done]');
      break;
    }

    // 保留未结束片段，避免 chunk 恰好切在事件中间时丢数据。
    buffer = normalizeSseBuffer(
      buffer + decoder.decode(value, { stream: true }),
    );
    const events = buffer.split('\n\n');
    buffer = events.pop() || '';

    const { done: streamDone } = await dispatchSseEvents(events, {
      onSession,
      onToken,
      onServerRetry,
      onServerError,
    });
    if (streamDone) {
      break;
    }
  }
}

function normalizeSseBuffer(text) {
  return String(text || '').replace(/\r\n/g, '\n');
}

async function dispatchSseEvents(
  events,
  { onSession, onToken, onServerRetry, onServerError },
) {
  const list = Array.isArray(events) ? events : [events];

  for (const event of list) {
    if (!event) {
      continue;
    }

    const eventName =
      event
        .split('\n')
        .find((line) => line.startsWith('event:'))
        ?.replace(/^event:\s?/, '') || 'message';

    const dataLines = event
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.replace(/^data:\s?/, ''));

    if (!dataLines.length) {
      continue;
    }

    const payload = dataLines.join('\n');
    console.log(payload);
    if (payload === '[DONE]') {
      return { done: true };
    }

    if (eventName === 'session') {
      onSession?.(JSON.parse(payload));
      continue;
    }

    if (eventName === 'retry') {
      onServerRetry?.(JSON.parse(payload));
      continue;
    }

    if (eventName === 'error') {
      const errorMeta = JSON.parse(payload);
      onServerError?.(errorMeta);
      throw createSseEventError(errorMeta);
    }

    onToken?.(payload);
  }

  return { done: false };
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

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const abortListener = () => {
      cleanup();
      reject(new DOMException('The user aborted a request.', 'AbortError'));
    };

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abortListener);
    };

    signal?.addEventListener('abort', abortListener);
  });
}

function shouldRetryRequest(error) {
  if (error?.name === 'SseEventError') {
    return false;
  }

  if (isNetworkError(error)) {
    return true;
  }

  return error.statusCode === 429 || error.statusCode >= 500;
}

function isNetworkError(error) {
  return error?.name === 'TypeError';
}

async function createHttpError(response) {
  const responseText = await safeReadResponseText(response);
  const responseMessage = readErrorMessage(responseText);
  const error = new Error(
    responseMessage || `Unexpected response status: ${response.status}`,
  );

  error.name = 'HttpResponseError';
  error.statusCode = response.status;
  error.retryAfterMs = parseRetryAfter(response.headers.get('Retry-After'));
  return error;
}

async function safeReadResponseText(response) {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

function readErrorMessage(text) {
  if (!text) {
    return '';
  }

  try {
    const parsed = JSON.parse(text);
    return typeof parsed?.message === 'string' ? parsed.message : text;
  } catch {
    return text;
  }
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

function createSseEventError(meta) {
  const error = new Error(meta?.message || 'Streaming response failed');
  error.name = 'SseEventError';
  error.statusCode = meta?.statusCode;
  error.scope = meta?.scope || 'server';
  return error;
}
