export function createTypewriterSink({ delayMs = 16, onFlush }) {
  let queue = [];
  let timerId = null;
  let resolveDrain = null;

  const tick = () => {
    if (!queue.length) {
      // console.log('缓存池已空，且不再添加')
      timerId = null;
      resolveDrain?.();
      resolveDrain = null;
      return;
    }

    // 逐 token 刷新，而不是整段落屏，用来模拟打字机效果。
    const next = queue.shift();
    onFlush?.(next);
    timerId = window.setTimeout(tick, delayMs);
  };

  return {
    push(token) {
      if (!token) {
        return;
      }

      queue.push(token);
      if (!timerId) {
        tick();
      }
    },
    drain() {
      return new Promise((resolve) => {
        if (!queue.length && !timerId) {
          resolve();
          return;
        }

        // 在流结束时等待剩余 token 全部刷完，避免最后一截丢失。
        resolveDrain = resolve;
      });
    },
    clear() {
      queue = [];
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      resolveDrain?.();
      resolveDrain = null;
    },
  };
}
