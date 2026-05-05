import { Tiktoken } from 'js-tiktoken/lite';
import o200kBase from 'js-tiktoken/ranks/o200k_base';

const encoder = new Tiktoken(o200kBase);
const decoder = new TextDecoder();

self.addEventListener('message', (event) => {
  const { type, taskId, payload } = event.data || {};

  if (type === 'build-context-window') {
    try {
      const result = buildContextWindow(payload.messages, payload.config);
      self.postMessage({ taskId, result });
    } catch (error) {
      self.postMessage({
        taskId,
        error: error instanceof Error ? error.message : 'Unknown worker error',
      });
    }
    return;
  }

  if (type === 'estimate-messages-tokens') {
    try {
      const totalTokens = (payload?.messages || []).reduce(
        (sum, message) => sum + countMessageTokens(message?.content || ''),
        0,
      );
      self.postMessage({ taskId, result: { totalTokens } });
    } catch (error) {
      self.postMessage({
        taskId,
        error: error instanceof Error ? error.message : 'Unknown worker error',
      });
    }
  }
});

/**
 * worker 线程内完成三件事：
 * 1. 估算每条消息 token 数
 * 2. 对超长单条消息做截断
 * 3. 在固定预算内从近到远回收上下文
 */
function buildContextWindow(messages, config) {
  const { maxContextTokens, reservedReplyTokens, maxSingleMessageTokens } =
    config;
  const availableBudget = Math.max(0, maxContextTokens - reservedReplyTokens);
  const normalized = messages.map((message) => ({
    role: message.role,
    content: trimMessageToBudget(message.content, maxSingleMessageTokens),
  }));

  const selected = [];
  let usedTokens = 0;

  for (let index = normalized.length - 1; index >= 0; index -= 1) {
    const message = normalized[index];
    const tokenCount = countMessageTokens(message.content);

    if (!selected.length) {
      selected.unshift(message);
      usedTokens += tokenCount;
      continue;
    }

    if (usedTokens + tokenCount > availableBudget) {
      break;
    }

    selected.unshift(message);
    usedTokens += tokenCount;
  }

  return {
    messages: selected,
    usedTokens,
    availableBudget,
  };
}

function countMessageTokens(text) {
  if (!text) {
    return 0;
  }

  return encoder.encode(text).length;
}

function trimMessageToBudget(content, maxTokens) {
  if (!content) {
    return '';
  }

  const tokens = encoder.encode(content);
  if (tokens.length <= maxTokens) {
    return content;
  }

  return decoder.decode(
    encoder.decode(tokens.slice(tokens.length - maxTokens)),
  );
}
