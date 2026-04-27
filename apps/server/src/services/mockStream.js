const demoResponse = `
## 杭州 3 天 2 晚轻松旅行计划

### Day 1
- 抵达后先入住西湖周边酒店
- 下午沿北山街步行到断桥
- 晚上前往城隍阁或钱江新城看夜景

### Day 2
- 上午灵隐寺和法喜寺
- 下午去天目里、万象城一带喝咖啡
- 晚上逛湖滨步行街

### Day 3
1. 早晨去小河直街城市漫步
2. 返回酒店取行李
3. 预留充足时间前往车站或机场

\`\`\`ts
const tips = ['穿舒适步行鞋', '周末景区提前预约', '西湖周边优先打车 + 步行'];
console.log(tips.join(' / '));
\`\`\`
`;

/**
 * 在没有配置真实 Gemini Key 时，后端用这个 mock 流兜底。
 * 目标不是模拟完整模型行为，而是稳定演示前端的流式渲染、Markdown 和重试逻辑。
 */
export async function* createMockStream({ prompt, signal }) {
  const content = prompt
    ? `${demoResponse}\n\n> 当前为 mock 响应，收到的问题是：${prompt}`
    : demoResponse;

  // 用空白字符切分，能得到更像 token 的逐段输出效果。
  const tokens = content.split(/(\s+)/).filter(Boolean);
  let chunkCount = 0;

  for (const token of tokens) {
    throwIfAborted(signal);
    chunkCount += 1;

    // 每输出几段就刻意停顿一下，让界面更接近真实模型的节奏变化。
    if (chunkCount === 8) {
      chunkCount = 0;
      await sleep(220, signal);
    } else {
      await sleep(40, signal);
    }

    yield token;
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const abortListener = () => {
      cleanup();
      reject(new DOMException('The request was aborted.', 'AbortError'));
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
    throw new DOMException('The request was aborted.', 'AbortError');
  }
}
