/**
 * 读取并解析 HTTP 请求体。
 * 这里统一做两件事：
 * 1. 限制请求体大小，避免大包直接打爆内存。
 * 2. 统一把非法 JSON 转成 400 错误，调用方不用重复处理。
 */
export async function readJsonBody(req, { maxBytes = 1024 * 1024 } = {}) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;

    if (totalBytes > maxBytes) {
      const error = new Error('Request body too large');
      error.statusCode = 413;
      throw error;
    }

    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8');

  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    const error = new Error('Invalid JSON body');
    error.statusCode = 400;
    throw error;
  }
}

/**
 * 返回 JSON 响应。
 * 服务端所有非流式响应都走这里，避免每个路由手写响应头。
 */
export function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  res.end(JSON.stringify(payload));
}
