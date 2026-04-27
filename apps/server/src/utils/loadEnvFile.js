import { existsSync, readFileSync } from 'node:fs';

/**
 * 手动加载 .env 文件。
 * 这里不用 dotenv，是为了保持 server 依赖尽量轻；只支持当前项目需要的基础 key=value 形式。
 */
export function loadEnvFile(fileUrl) {
  if (!existsSync(fileUrl)) {
    return;
  }

  const content = readFileSync(fileUrl, 'utf8');
  const lines = content.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();

    // 空行和注释行直接跳过。
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();

    // 如果系统环境里已经有值，优先保留外部注入值，不被本地 .env 覆盖。
    if (!key || process.env[key]) {
      continue;
    }

    process.env[key] = rawValue.replace(/^['"]|['"]$/g, '');
  }
}
