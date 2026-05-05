const DEFAULT_CONTEXT_WINDOW = {
  maxContextTokens: 2400,
  reservedReplyTokens: 600,
  maxSingleMessageTokens: 1200,
};

let workerInstance = null;
let requestId = 0;
const pendingTasks = new Map();

/**
 * 主线程只负责把消息和预算配置交给 worker。
 * 真正的 tokenizer 初始化、token 计算和滑窗裁剪都放在 worker 内完成，避免阻塞 UI。
 */
export function buildContextWindow(messages, config = DEFAULT_CONTEXT_WINDOW) {
  const worker = getContextWindowWorker();
  const taskId = ++requestId;

  return new Promise((resolve, reject) => {
    pendingTasks.set(taskId, { resolve, reject });
    worker.postMessage({
      type: 'build-context-window',
      taskId,
      payload: {
        messages,
        config,
      },
    });
  });
}

export function estimateMessagesTokens(messages) {
  const worker = getContextWindowWorker();
  const taskId = ++requestId;

  return new Promise((resolve, reject) => {
    pendingTasks.set(taskId, { resolve, reject });
    worker.postMessage({
      type: 'estimate-messages-tokens',
      taskId,
      payload: { messages },
    });
  });
}

function getContextWindowWorker() {
  if (workerInstance) {
    return workerInstance;
  }

  workerInstance = new Worker(
    new URL('./contextWindow.worker.js', import.meta.url),
    { type: 'module' },
  );

  workerInstance.addEventListener('message', (event) => {
    const { taskId, result, error } = event.data || {};
    const task = pendingTasks.get(taskId);

    if (!task) {
      return;
    }

    pendingTasks.delete(taskId);

    if (error) {
      task.reject(new Error(error));
      return;
    }

    task.resolve(result);
  });

  workerInstance.addEventListener('error', (event) => {
    const message = event.message || 'Context window worker failed';

    for (const task of pendingTasks.values()) {
      task.reject(new Error(message));
    }

    pendingTasks.clear();
    workerInstance = null;
  });

  return workerInstance;
}
