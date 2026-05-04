import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { env } from 'node:process';
import { createMockStream } from './services/mockStream.js';
import { createOpenAiStream } from './services/openaiStream.js';
import { loadEnvFile } from './utils/loadEnvFile.js';
import { readJsonBody, sendJson } from './utils/http.js';

loadEnvFile(new URL('../.env', import.meta.url));

const port = Number(env.PORT || 3001);
const allowedOrigin = env.ALLOWED_ORIGIN || 'http://localhost:5173';
const maxBodySizeBytes = Number(env.MAX_BODY_SIZE_BYTES || 1024 * 1024);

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
      version: '1.0.0',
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

      const apiKey = runtimeConfig.apiKey || env.LLM_API_KEY;
      const model = runtimeConfig.model || env.LLM_MODEL_ID;
      const baseUrl = runtimeConfig.baseUrl || env.LLM_BASE_URL;

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      res.write(formatSseEvent('session', JSON.stringify({ sessionId })));

      const stream =
        apiKey && model && baseUrl
          ? createOpenAiStream({
              apiKey,
              model,
              baseUrl,
              messages,
              onRetry: (meta) => {
                res.write(formatSseEvent('retry', JSON.stringify(meta)));
              },
              signal: streamAbortController.signal,
            })
          : createMockStream({
              prompt,
              signal: streamAbortController.signal,
            });

      for await (const chunk of stream) {
        res.write(formatSseEvent('message', chunk));
      }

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

  applyCors(res, requestOrigin);
  sendJson(res, 404, { message: 'Not found' });
});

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
