import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { env } from 'node:process';
import { createMockStream } from './services/mockStream.js';
import { createOpenAiStream } from './services/openaiStream.js';
import { createSummary, resolveSummaryModel } from './services/summarize.js';
import { summaryCache } from './services/summaryCache.js';
import { loadEnvFile } from './utils/loadEnvFile.js';
import { readJsonBody, sendJson } from './utils/http.js';

loadEnvFile(new URL('../.env', import.meta.url));

const port = Number(env.PORT || 3001);
const allowedOrigin = env.ALLOWED_ORIGIN || 'http://localhost:5173';
const maxBodySizeBytes = Number(env.MAX_BODY_SIZE_BYTES || 1024 * 1024);
const llmRuntimeMode = normalizeRuntimeMode(env.LLM_RUNTIME_MODE);

const server = createServer(async (req, res) => {
  const { method, url } = req;
  const requestOrigin = req.headers.origin;

  if (!isOriginAllowed(requestOrigin)) {
    sendJson(res, 403, { message: 'Forbidden origin' });
    return;
  }

  if (method === 'OPTIONS') {
    applyCors(res, requestOrigin);
    res.writeHead(204);
    res.end();
    return;
  }

  if (method === 'GET' && url === '/health') {
    applyCors(res, requestOrigin);
    sendJson(res, 200, {
      ok: true,
      version: '1.1.0',
    });
    return;
  }

  if (method === 'POST' && url === '/api/chat') {
    applyCors(res, requestOrigin);
    const streamAbortController = new AbortController();
    let responseCompleted = false;
    const closeHandler = () => {
      if (!responseCompleted) {
        streamAbortController.abort();
      }
    };
    res.on('close', closeHandler);

    try {
      const payload = await readJsonBody(req, { maxBytes: maxBodySizeBytes });
      const messages = normalizeMessages(payload);
      const prompt = payload?.prompt || messages.at(-1)?.content || '';
      const runtimeConfig = normalizeRuntimeConfig(payload);
      const sessionId = normalizeSessionId(payload?.sessionId) || randomUUID();

      const llmConfig = resolveLlmConfig({
        mode: llmRuntimeMode,
        runtimeConfig,
        env,
      });
      const responseMode = normalizeResponseMode(payload?.mode);

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      res.write(formatSseEvent('session', JSON.stringify({ sessionId })));

      const stream = shouldUseMockStream({
        mode: llmRuntimeMode,
      })
        ? createMockStream({
            prompt,
            signal: streamAbortController.signal,
          })
        : createOpenAiStream({
            apiKey: llmConfig.apiKey,
            model: llmConfig.model,
            baseUrl: llmConfig.baseUrl,
            messages,
            mode: responseMode,
            onRetry: (meta) => {
              res.write(formatSseEvent('retry', JSON.stringify(meta)));
            },
            signal: streamAbortController.signal,
          });

      for await (const chunk of stream) {
        res.write(formatSseEvent('message', chunk));
      }
      console.log('已将所有chunk传到前端', Date.now());
      responseCompleted = true;
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (error) {
      if (
        streamAbortController.signal.aborted ||
        error?.name === 'AbortError'
      ) {
        return;
      }

      if (!res.headersSent) {
        const statusCode = error.statusCode || 500;
        sendJson(res, statusCode, {
          message: statusCode >= 500 ? 'Internal server error' : error.message,
        });
        return;
      }

      res.write(
        formatSseEvent(
          'error',
          JSON.stringify({
            scope: 'server',
            statusCode: error.statusCode || 500,
            message:
              error.statusCode >= 500
                ? 'Upstream streaming failed'
                : error.message,
          }),
        ),
      );
      responseCompleted = true;
      res.write('data: [DONE]\n\n');
      res.end();
    } finally {
      res.off('close', closeHandler);
    }

    return;
  }

  if (method === 'POST' && url === '/api/summarize') {
    applyCors(res, requestOrigin);

    try {
      if (llmRuntimeMode === 'develop') {
        sendJson(res, 409, {
          error: 'summary skipped in develop mode',
          code: 'SUMMARY_DISABLED_IN_DEVELOP',
        });
        return;
      }

      const payload = await readJsonBody(req, { maxBytes: maxBodySizeBytes });
      const validation = validateSummarizeMessages(payload?.messages);
      if (!validation.ok) {
        sendJson(res, 400, { error: validation.error });
        return;
      }
      const messages = validation.messages;
      const previousSummary =
        typeof payload?.previousSummary === 'string'
          ? payload.previousSummary
          : '';
      const runtimeConfig = normalizeRuntimeConfig(payload);

      const llmConfig = resolveLlmConfig({
        mode: llmRuntimeMode,
        runtimeConfig,
        env,
      });
      const resolvedModel = resolveSummaryModel({
        requestModel: llmConfig.model,
        env,
      });

      if (!llmConfig.apiKey || !llmConfig.baseUrl) {
        sendJson(res, 400, { error: 'missing api key or base url' });
        return;
      }
      if (!resolvedModel) {
        sendJson(res, 400, { error: 'missing summary model' });
        return;
      }

      const cacheKey = buildSummaryCacheKey({
        messages,
        previousSummary,
        model: resolvedModel,
      });
      const cached = summaryCache.get(cacheKey);
      if (cached) {
        sendJson(res, 200, { summary: cached, cached: true });
        return;
      }

      const result = await createSummary({
        apiKey: llmConfig.apiKey,
        baseUrl: llmConfig.baseUrl,
        model: resolvedModel,
        messages,
        previousSummary,
      });

      if (!result.ok) {
        sendJson(res, result.status || 502, { error: result.error });
        return;
      }

      summaryCache.set(cacheKey, result.summary);
      sendJson(res, 200, { summary: result.summary, cached: false });
    } catch (error) {
      const statusCode = error.statusCode || 500;
      if (!res.headersSent) {
        sendJson(res, statusCode, {
          error: statusCode >= 500 ? 'Internal server error' : error.message,
        });
      }
    }

    return;
  }

  applyCors(res, requestOrigin);
  sendJson(res, 404, { message: 'Not found' });
});

function validateSummarizeMessages(rawMessages) {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    return { ok: false, error: 'messages must be a non-empty array' };
  }

  const allowedRoles = new Set(['user', 'assistant', 'system']);
  const messages = [];
  for (let index = 0; index < rawMessages.length; index += 1) {
    const item = rawMessages[index];
    if (!item || typeof item !== 'object') {
      return {
        ok: false,
        error: `messages[${index}] must be an object with role and content`,
      };
    }
    if (typeof item.role !== 'string' || !allowedRoles.has(item.role)) {
      return {
        ok: false,
        error: `messages[${index}].role must be one of user|assistant|system`,
      };
    }
    if (typeof item.content !== 'string' || item.content.length === 0) {
      return {
        ok: false,
        error: `messages[${index}].content must be a non-empty string`,
      };
    }
    messages.push({ role: item.role, content: item.content });
  }

  return { ok: true, messages };
}

function buildSummaryCacheKey({ messages, previousSummary, model }) {
  const stable = JSON.stringify({
    messages: messages.map((message) => ({
      role: message.role,
      content: message.content,
    })),
    previousSummary,
  });
  return createHash('sha256').update(`${stable}:${model}`).digest('hex');
}

server.listen(port, () => {
  console.log(`MyTrip server listening on http://localhost:${port}`);
});

function applyCors(res, origin) {
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }

  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Vary', 'Origin');
}

function normalizeMessages(payload) {
  if (!Array.isArray(payload?.messages)) {
    return [];
  }

  return payload.messages
    .map((message) => ({
      role: message?.role || 'user',
      content: typeof message?.content === 'string' ? message.content : '',
    }))
    .filter((message) => message.content.trim());
}

function normalizeRuntimeConfig(payload) {
  return {
    apiKey: typeof payload?.apiKey === 'string' ? payload.apiKey.trim() : '',
    model: typeof payload?.model === 'string' ? payload.model.trim() : '',
    baseUrl: typeof payload?.baseUrl === 'string' ? payload.baseUrl.trim() : '',
  };
}

function normalizeResponseMode(value) {
  // 非法值或缺省统一回退到 'think'，与 spec 「兜底不报错」一致。
  if (value === 'fast' || value === 'think' || value === 'deep') {
    return value;
  }
  return 'think';
}

function normalizeRuntimeMode(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();

  if (normalized === 'test') {
    return 'test';
  }

  if (normalized === 'product' || normalized === 'production') {
    return 'product';
  }

  return 'develop';
}

function shouldUseMockStream({ mode }) {
  return mode === 'develop';
}

function resolveLlmConfig({ mode, runtimeConfig, env }) {
  const developerConfig = {
    apiKey: typeof env.LLM_API_KEY === 'string' ? env.LLM_API_KEY.trim() : '',
    model: typeof env.LLM_MODEL_ID === 'string' ? env.LLM_MODEL_ID.trim() : '',
    baseUrl:
      typeof env.LLM_BASE_URL === 'string' ? env.LLM_BASE_URL.trim() : '',
  };

  if (mode === 'test') {
    assertCompleteLlmConfig(
      developerConfig,
      'LLM_RUNTIME_MODE=test requires LLM_API_KEY, LLM_MODEL_ID, and LLM_BASE_URL in apps/server/.env.',
    );
    return developerConfig;
  }

  if (mode === 'product') {
    const mergedConfig = {
      apiKey: runtimeConfig.apiKey || developerConfig.apiKey,
      model: runtimeConfig.model || developerConfig.model,
      baseUrl: runtimeConfig.baseUrl || developerConfig.baseUrl,
    };
    assertCompleteLlmConfig(
      mergedConfig,
      'LLM_RUNTIME_MODE=product requires user runtime settings or server .env to provide LLM_API_KEY, LLM_MODEL_ID, and LLM_BASE_URL.',
    );
    return mergedConfig;
  }

  return developerConfig;
}

function assertCompleteLlmConfig(config, message) {
  if (config.apiKey && config.model && config.baseUrl) {
    return;
  }

  const error = new Error(message);
  error.statusCode = 500;
  throw error;
}

function normalizeSessionId(value) {
  if (typeof value !== 'string') {
    return '';
  }

  const normalized = value.trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    normalized,
  )
    ? normalized
    : '';
}

function formatSseEvent(eventName, text) {
  const data = String(text)
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => `data: ${line}`)
    .join('\n');

  return `event: ${eventName}\n${data}\n\n`;
}

function isOriginAllowed(origin) {
  if (!origin) {
    return true;
  }

  return origin === allowedOrigin;
}
