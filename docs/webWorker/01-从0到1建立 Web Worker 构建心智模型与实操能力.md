# 从 0 到 1 建立 Web Worker 构建心智模型与实操能力

这份文档面向两个目标：

1. 让第一次接触 Web Worker 的同学建立稳定的心智模型。
2. 让你能基于当前项目，自己设计、实现、调试一套可维护的 Worker 方案。

如果你读完只记住一句话，请记住这句：

**Web Worker 的本质，不是“多写一个 JS 文件”，而是把一段不该卡住 UI 的计算，搬到浏览器的后台线程里，并通过消息协议和主线程协作。**

---

## 0. 先补一块前置认知

在理解 Worker 之前，你只需要先接受 3 个前提：

1. 浏览器页面不是“只有一个 JS 在跑”，而是有主线程、渲染线程、网络、Worker 等协作单元。
2. 你平时写的 React、DOM 事件、输入框响应、页面重绘，核心都依赖主线程保持空闲。
3. 只要某段 JavaScript 在主线程里连续跑太久，页面就会卡。

所以 Worker 解决的不是“异步请求”本身，而是：

**把重 CPU、重遍历、重解析、重编码、重裁剪这类计算，从主线程挪走。**

---

## 1. 什么是 Web Worker

一句话定义：

**Web Worker 是浏览器提供的后台线程执行环境。**

它允许你把一段 JavaScript 放到另一个线程里运行，这样主线程可以继续负责：

- 响应点击
- 输入内容
- 渲染 DOM
- 执行动画
- 驱动 React 更新

而 Worker 线程更适合负责：

- 大文本切分
- token 计算
- 大数组统计
- 图片/音频预处理
- JSON 解析和清洗
- 历史消息裁剪

但是 Worker 不是“第二个浏览器页面”，它有明确边界：

- 不能直接操作 DOM
- 不能直接拿到 React state
- 不能直接访问 `window.document`
- 不能随便共享主线程里的变量

它和主线程之间，靠的是 `postMessage()` 通信。

---

## 2. 先建立正确心智模型

### 2.1 用一个比喻理解

你可以把页面想成一家餐厅：

- 主线程是前台
- Worker 是后厨
- `postMessage()` 是传菜口
- 消息协议是菜单格式

前台负责接待客人，后厨负责加工食材。

如果你让前台一边接待客人，一边现场剁骨头、熬高汤、切上百份配菜，前台一定会乱。

同样地：

- 主线程适合做“快响应”
- Worker 适合做“重计算”

### 2.2 Worker 不是万能的

很多人第一次学 Worker，会出现两个误区。

误区 1：只要放到 Worker 里，就一定更快。

不一定。因为：

- 创建 Worker 有成本
- 主线程和 Worker 传消息有成本
- 数据拷贝也有成本

如果你的计算只有几毫秒，反而可能得不偿失。

误区 2：只要是异步逻辑，就应该进 Worker。

也不对。网络请求本身已经是异步的，真正会卡住 UI 的，通常不是 `fetch`，而是：

- 收到大响应后的解析
- 连续大量字符串拼接
- 大量 markdown/token/语法高亮处理
- 大规模过滤、排序、裁剪

所以判断是否要上 Worker，标准不是“是不是异步”，而是：

**这段逻辑是不是会长期占用主线程 CPU。**

---

## 3. 你需要区分的 3 种 Worker

### 3.1 Dedicated Worker

最常见，也是这份文档重点讲的。

特点：

- 由某个页面脚本创建
- 通常只服务当前页面上下文
- 适合做单页应用里的后台计算

你现在项目里用的就是这一种。

### 3.2 Shared Worker

特点：

- 多个脚本上下文可以共享
- 适合多个标签页或多个入口共用一个后台计算单元

它更复杂，通常不是新手第一步。

### 3.3 Service Worker

它名字里也有 worker，但它**不是这次讨论的重点**。

Service Worker 更偏：

- 网络代理
- 离线缓存
- 推送
- 请求拦截

如果你想解决的是“主线程计算太重导致卡顿”，优先看的是 Web Worker，不是 Service Worker。

---

## 4. 什么时候该用 Web Worker，什么时候不该用

### 4.1 适合用 Worker 的场景

- 文本很大，切词、分片、token 估算很重
- 消息历史很长，需要反复裁剪上下文
- 大列表需要复杂排序、过滤、聚合
- 图片、音频、二进制数据需要预处理
- 一段计算会频繁触发，并且肉眼可见影响输入/滚动/动画

### 4.2 不适合用 Worker 的场景

- 逻辑很轻，只是普通表单判断
- 任务只执行一次，且耗时极短
- 这段逻辑强依赖 DOM
- 这段逻辑强依赖 React 组件闭包状态
- 你传入和传出的数据量巨大，通信成本已经接近计算本身

一个很好记的判断方式：

**如果用户会直接感受到“卡”，你就该先怀疑这段逻辑是否应该搬进 Worker。**

---

## 5. Worker 到底怎么和主线程协作

先看最小通信模型：

```js
// main.js
const worker = new Worker(new URL('./sum.worker.js', import.meta.url), {
  type: 'module', // 告诉浏览器这是 ESM worker，可以直接写 import
});

worker.addEventListener('message', (event) => {
  console.log('主线程收到结果：', event.data);
});

worker.postMessage({
  numbers: [1, 2, 3, 4],
});
```

```js
// sum.worker.js
self.addEventListener('message', (event) => {
  const { numbers } = event.data; // event.data 就是主线程发来的消息体
  const sum = numbers.reduce((total, item) => total + item, 0);

  self.postMessage({
    sum,
  });
});
```

预期结果：

```txt
主线程收到结果： { sum: 10 }
```

这里你先只看懂 4 个点：

1. `new Worker(...)` 会创建后台线程实例。
2. 主线程通过 `worker.postMessage(...)` 发任务。
3. Worker 通过 `self.addEventListener('message', ...)` 收任务。
4. Worker 再通过 `self.postMessage(...)` 把结果发回主线程。

这就是 Web Worker 最核心的交互闭环。

---

## 6. 数据为什么能在线程之间传

这里要补一个关键术语：**结构化克隆**（structured clone）。

主线程和 Worker 之间传数据，不是共享同一个普通对象引用，而是浏览器用结构化克隆算法复制可序列化的数据。

这意味着：

- 普通对象可以传
- 数组可以传
- 字符串可以传
- `Map`、`Set`、`ArrayBuffer` 等很多内建对象也可以传

但下面这些常见东西不要传：

- 函数
- DOM 节点
- React 组件实例
- 带复杂原型/方法依赖的对象

如果你传了不支持克隆的数据，常见结果就是 `DataCloneError`。

### 6.1 什么时候要关心 Transferable

如果你在线程之间传的是大块二进制内存，比如：

- `ArrayBuffer`
- `OffscreenCanvas`
- `MessagePort`

那么你还要了解 **Transferable objects**。

它们和普通“复制一份”不同，很多时候是“把所有权转移过去”，这样更省性能。

但当前项目处理的是消息数组和字符串，重点不是 transfer，而是：

**把大计算放进 Worker，把通信协议设计干净。**

---

## 7. 从构建角度理解 Worker：浏览器、Vite、源码分别在干什么

这是很多人最容易模糊的一段。

你不能只会写 `new Worker()`，你还要知道构建工具是怎么识别它的。

当前项目是 `Vite + React`，对应依赖见：

- [apps/web/package.json](../../apps/web/package.json)

项目里真正创建 Worker 的代码在：

- [apps/web/src/services/contextWindow.js](../../apps/web/src/services/contextWindow.js)

核心语句是：

```js
workerInstance = new Worker(
  new URL('./contextWindow.worker.js', import.meta.url),
  { type: 'module' },
);
```

这行代码背后有 4 个角色：

### 7.1 `new URL('./contextWindow.worker.js', import.meta.url)` 在做什么

一句话：

**它在告诉运行时和构建工具，“我要引用一个相对于当前模块的 Worker 文件”。**

这里的两个关键点：

- `'./contextWindow.worker.js'`：Worker 源文件路径
- `import.meta.url`：当前模块自己的 URL，作为相对解析基准

### 7.2 `{ type: 'module' }` 在做什么

一句话：

**它告诉浏览器，这是一个模块化 Worker。**

效果是：

- Worker 里可以直接写 `import`
- 按 ESM 规则加载依赖
- 更适合现代前端工程

### 7.3 Vite 在构建时做什么

Vite 官方推荐直接使用这种构造方式来创建 Worker。它会识别：

```js
new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
```

然后帮你完成这些事：

1. 把 Worker 文件视为独立入口。
2. 分析 Worker 里自己的依赖。
3. 在开发环境下按模块方式提供它。
4. 在生产构建时把它打成独立 chunk。

所以你写的是一行代码，但构建系统做的是：

**主线程入口和 Worker 入口的双入口打包。**

### 7.4 这段配置可以用“Reader / Timing / Effect / Failure mode”来记

#### `new URL('./contextWindow.worker.js', import.meta.url)`

- `Reader`：Vite 和浏览器运行时
- `Timing`：开发启动时解析；构建时收集依赖；运行时创建 URL
- `Effect`：正确定位 Worker 文件，并把它纳入构建图
- `Failure mode`：路径错了，或者没有直接写在 `new Worker(...)` 里，Vite 可能无法正确识别

#### `{ type: 'module' }`

- `Reader`：浏览器 Worker 构造器
- `Timing`：运行时创建 Worker 时
- `Effect`：允许 Worker 使用 ESM 语法和模块依赖
- `Failure mode`：如果代码按模块写，却没按模块 Worker 创建，依赖加载会出问题

---

## 8. 回到当前项目：它为什么把上下文裁剪放进 Worker

当前项目的 Worker 逻辑在：

- [apps/web/src/services/contextWindow.worker.js](../../apps/web/src/services/contextWindow.worker.js)

主线程包装层在：

- [apps/web/src/services/contextWindow.js](../../apps/web/src/services/contextWindow.js)

业务编排入口在：

- [apps/web/src/hooks/useChatController.js](../../apps/web/src/hooks/useChatController.js)

### 8.1 先看业务目标

在一次聊天请求发出前，前端要先做三件事：

1. 估算历史消息 token 数
2. 对过长单条消息做截断
3. 在预算范围内，从近到远回收上下文

这三件事有一个共同特点：

**它们都是纯计算，不需要 DOM，但可能比较吃 CPU。**

所以它非常适合放到 Worker。

### 8.2 为什么不是直接在 `useChatController` 里算

因为 `useChatController` 在主线程里，直接服务页面交互。

如果把下面这些都放在主线程里：

- tokenizer 初始化
- 大量文本编码
- token 统计
- 历史消息遍历
- 裁剪和回收

那么当消息很多、文本很长时，就可能影响：

- 输入框响应
- 页面滚动
- React 渲染节奏

所以当前项目的分工很合理：

- `useChatController` 负责编排一次请求流程
- `contextWindow.js` 负责主线程到 Worker 的桥接
- `contextWindow.worker.js` 负责纯计算

---

## 9. 当前项目的完整调用链路

这是你最应该真正看懂的一段。

### 9.1 从业务入口开始

在 [useChatController.js](../../apps/web/src/hooks/useChatController.js) 里，`sendMessage()` 会先收集完整历史消息，然后执行：

```js
const contextWindow = await buildContextWindow([...fullHistory, userMessage]);
```

这句话的意义是：

**正式发起 SSE 请求前，先在 Worker 里准备好本轮要带上的上下文。**

### 9.2 主线程包装层做了什么

在 [contextWindow.js](../../apps/web/src/services/contextWindow.js) 里：

```js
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
```

这里至少有 5 个值得你建立概念的点。

#### 点 1：主线程没有直接算

它只是把：

- `messages`
- `config`
- `taskId`

打包后发给 Worker。

#### 点 2：这里用了“请求-响应匹配”

因为一个 Worker 可以连续处理多个任务，所以主线程必须知道：

**哪一个返回结果，对应哪一次请求。**

所以这里用了 `taskId`。

#### 点 3：这里用了 `pendingTasks`

`pendingTasks` 是一个 `Map`，把：

- `taskId`
- `resolve/reject`

关联起来。

这样 Worker 回消息时，主线程就能把正确的 Promise 结算掉。

#### 点 4：这里复用了单例 Worker

`workerInstance` 只创建一次，不是每次调用都新建。

这样做的好处：

- 避免重复启动 Worker
- 避免重复初始化 tokenizer
- 适合频繁执行的同类任务

#### 点 5：这里已经考虑了错误回流

如果 Worker 报错，主线程会统一 reject 掉还在等待的任务，并把 `workerInstance` 置空，等待下次重建。

这就是一个合格的工程实现，而不只是“能跑”。

---

## 10. Worker 线程内部到底干了什么

看 [contextWindow.worker.js](../../apps/web/src/services/contextWindow.worker.js)。

### 10.1 模块顶层先初始化 tokenizer

```js
import { Tiktoken } from 'js-tiktoken/lite';
import o200kBase from 'js-tiktoken/ranks/o200k_base';

const encoder = new Tiktoken(o200kBase);
const decoder = new TextDecoder();
```

这里的设计很重要。

它没有在每次消息进来时重新创建 `Tiktoken`，而是在 Worker 模块加载时初始化一次。

这样做的目的：

- 降低重复创建成本
- 让后续任务复用编码器

这就是“Worker 适合承载可复用重计算上下文”的一个典型例子。

### 10.2 Worker 只关心协议，不关心页面

```js
self.addEventListener('message', (event) => {
  const { type, taskId, payload } = event.data || {};

  if (type !== 'build-context-window') {
    return;
  }

  try {
    const result = buildContextWindow(payload.messages, payload.config);
    self.postMessage({ taskId, result });
  } catch (error) {
    self.postMessage({
      taskId,
      error: error instanceof Error ? error.message : 'Unknown worker error',
    });
  }
});
```

你要注意这里的设计思想：

- Worker 不知道 React
- Worker 不知道 store
- Worker 不知道 SSE
- Worker 只知道消息协议和纯计算

这是非常好的分层。

### 10.3 纯计算核心是什么

当前 Worker 的核心函数做了三件事：

1. 按 `maxSingleMessageTokens` 截断单条超长消息
2. 根据 `maxContextTokens - reservedReplyTokens` 计算可用预算
3. 从最近消息往前回收，直到预算不够为止

也就是说，这个 Worker 的本质不是“一个神秘线程”，而是：

**一个纯函数计算服务，被放到了后台线程执行。**

---

## 11. 这 3 个配置项应该怎么理解

主线程默认配置在 [contextWindow.js](../../apps/web/src/services/contextWindow.js)：

```js
const DEFAULT_CONTEXT_WINDOW = {
  maxContextTokens: 2400,
  reservedReplyTokens: 600,
  maxSingleMessageTokens: 1200,
};
```

### 11.1 `maxContextTokens`

- `Reader`：Worker 里的 `buildContextWindow`
- `Timing`：每次构建上下文时读取
- `Effect`：定义总上下文预算上限
- `Failure mode`：配太小，上下文会丢太多；配太大，请求可能超模型限制

### 11.2 `reservedReplyTokens`

- `Reader`：Worker 里的预算计算逻辑
- `Timing`：每次构建上下文时读取
- `Effect`：给模型回复预留空间，避免“上下文塞满后无回复空间”
- `Failure mode`：配太小，可能导致回答空间不足；配太大，会过早裁掉历史消息

### 11.3 `maxSingleMessageTokens`

- `Reader`：Worker 里的单条消息裁剪逻辑
- `Timing`：每条消息进入预算计算前读取
- `Effect`：防止一条超长消息独占整个窗口
- `Failure mode`：配太小会损失关键信息；配太大则失去单条限流意义

把这 3 个参数看懂，你对“上下文滑窗”就不是背概念，而是真能调参了。

---

## 12. 从 0 到 1 自己设计一套 Worker，应该按什么步骤走

下面这套流程，建议你以后重复使用。

### 第 1 步：先确认任务是否真的值得进 Worker

先问自己 3 个问题：

1. 这段逻辑是不是纯计算？
2. 它会不会明显占用主线程 CPU？
3. 它是否可以只依赖可序列化输入？

如果这 3 个问题都答“是”，就很适合。

### 第 2 步：先定义消息协议，再写代码

不要一上来就写业务逻辑。

先定义：

- 主线程发什么
- Worker 回什么
- 错误怎么回
- 多任务如何区分

比如当前项目协议就是：

```js
// main -> worker
{
  type: 'build-context-window',
  taskId,
  payload: {
    messages,
    config,
  },
}

// worker -> main
{
  taskId,
  result,
}

// worker -> main error
{
  taskId,
  error,
}
```

### 第 3 步：让 Worker 保持“纯”

好的 Worker 通常只做：

- 收输入
- 做计算
- 回结果

不要在里面掺杂：

- 页面 UI 状态
- DOM 操作
- 组件副作用
- 与业务层强耦合的上下文

### 第 4 步：主线程做包装器

不要在业务层直接裸调 Worker。

像当前项目这样单独做一层 `contextWindow.js` 很重要，因为它能统一处理：

- 单例复用
- taskId 分配
- Promise 封装
- 错误转译
- 监听器注册

这层是“工程化 Worker”的关键。

### 第 5 步：把 Worker 放在业务链中最合适的位置

这个位置通常是：

- 发请求之前
- 渲染之前
- 大数据入库之前
- 大数据展示之前

当前项目选择的是：

**发起 SSE 之前，先构建上下文窗口。**

这个落点非常合理。

---

## 13. 最小实操实验：自己写一个可运行的 Worker Demo

这一节是给小白真正练手的。

### Lab goal

用 Vite 风格创建一个 Worker，把一组数字求和放到后台线程执行。

### Setup

假设你有两个文件：

- `main.js`
- `sum.worker.js`

### Steps

1. 在主线程创建 Worker。
2. 监听 Worker 返回结果。
3. 发一组数字过去。
4. 在 Worker 中计算求和并回传。

### Code

```js
// main.js
const worker = new Worker(new URL('./sum.worker.js', import.meta.url), {
  type: 'module',
});

worker.addEventListener('message', (event) => {
  console.log('sum result:', event.data.sum);
});

worker.postMessage({
  numbers: [10, 20, 30],
});
```

```js
// sum.worker.js
self.addEventListener('message', (event) => {
  const { numbers } = event.data;
  const sum = numbers.reduce((total, current) => total + current, 0);

  self.postMessage({
    sum,
  });
});
```

### Result display

浏览器控制台应输出：

```txt
sum result: 60
```

### Self-check

如果你把数组改成 `[100, 200]`，输出是否变成 `300`？

参考答案：应该变成 `300`，说明主线程发消息、Worker 收消息、Worker 回消息这条链已经打通。

### Common failure fixes

- 如果报找不到 Worker 文件，先检查路径是否相对当前模块正确。
- 如果 Worker 里用了 `import`，要确认创建时带了 `{ type: 'module' }`。
- 如果数据拿不到，先 `console.log(event.data)`，确认主线程消息体结构。

---

## 14. 项目实操实验：给当前 Worker 增加“每条消息 token 统计”

这个实验最适合你真正进入当前仓库。

### Lab goal

让 Worker 在返回上下文窗口时，额外返回每条消息的 token 数，帮助你观察裁剪策略。

### Setup

你需要修改两个位置：

- `apps/web/src/services/contextWindow.worker.js`
- `apps/web/src/services/contextWindow.js`

### Steps

1. 在 Worker 中为每条消息计算 `tokenCount`。
2. 把 `selected` 改成包含更多调试信息的结构。
3. 主线程接收结果后打印或展示调试信息。

### Code

可以按这个思路改：

```js
const normalized = messages.map((message) => {
  const content = trimMessageToBudget(message.content, maxSingleMessageTokens);

  return {
    role: message.role,
    content,
    tokenCount: countMessageTokens(content),
  };
});
```

然后在回收阶段直接复用 `message.tokenCount`，而不是重复计算。

### Result display

当你发起一次聊天请求时，应该能在主线程里看到类似结果：

```txt
usedTokens: 1380
availableBudget: 1800
messages:
- user: 120
- assistant: 420
- user: 280
- user: 560
```

### Self-check

如果某一条消息非常长，被截断后，它的 `tokenCount` 是否明显低于原始文本长度预估？

参考答案：应该会下降，因为当前 Worker 会先按单条预算裁剪，再参与上下文窗口计算。

### Common failure fixes

- 如果返回结构变了，主线程消费代码也要同步调整。
- 如果重复统计导致性能没变好，记得复用已经算过的 `tokenCount`。
- 如果你想把调试信息展示到 UI，先确认这是不是临时调试还是正式产品能力。

---

## 15. 新手最常踩的坑

### 15.1 在 Worker 里访问 DOM

这是最常见错误。

Worker 里没有页面 DOM 环境，不要写：

```js
document.querySelector(...)
```

### 15.2 传函数、类实例、DOM 节点

线程间通信不是“把引用传过去”，而是结构化克隆。

所以协议尽量使用：

- 纯对象
- 数组
- 字符串
- 数字
- 布尔值

### 15.3 把过多小消息频繁来回发

消息通信不是免费的。

如果你每算出 1 个字符就 `postMessage()` 一次，可能还没主线程直接算高效。

所以 Worker 更适合：

- 一次收任务
- 集中计算
- 分批或一次回结果

### 15.4 每次调用都新建 Worker

如果任务高频且同类，单例复用通常更合理。

当前项目就是这样做的：

- `workerInstance` 复用
- tokenizer 复用

### 15.5 只写 happy path，不处理错误

工程里必须考虑：

- Worker 内抛错怎么办
- 主线程监听器报错怎么办
- 某个任务永远不回怎么办
- 页面销毁时是否需要终止 Worker

当前项目至少已经处理了：

- 任务 reject
- pending 清理
- Worker 出错后重建

这就是“构建思路”里必须有的稳定性设计。

### 15.6 把“适合网络层”的事情错误塞给 Worker

当前项目的 SSE 请求仍然在主线程里，由 `useChatController` 编排。

原因不是 Worker 不能发请求，而是这个项目真正的痛点是：

**上下文窗口计算，而不是网络 API 调用本身。**

这是一种非常成熟的判断方式：只把最重、最纯、最稳定的计算挪出去。

---

## 16. 你可以直接套用的 Worker 设计模板

以后你做类似需求，可以按这个模板想：

### 输入层

- 输入必须是可序列化数据
- 输入字段尽量稳定、扁平、可调试

### 协议层

- 定义 `type`
- 定义 `taskId`
- 定义 `payload`
- 定义 `result/error`

### 主线程包装层

- 单例 Worker
- `Map<taskId, resolver>`
- Promise 化
- 错误清理

### Worker 计算层

- 初始化重依赖
- 保持纯函数
- 只做计算与回传

### 业务接入层

- 在最合适的链路节点调用
- 只消费返回结果
- 不让业务层直接知道 Worker 细节

如果你脑子里能稳定出现这 5 层，说明你的 Worker 心智模型已经成型了。

---

## 17. 这份项目实现还可以继续优化什么

这里给你几个进阶方向，后续可以自己练。

### 17.1 增加预热机制

第一次创建 Worker 时，`Tiktoken` 初始化可能有冷启动成本。

可以考虑页面启动后空闲时预热一次 Worker。

### 17.2 增加超时控制

如果某次任务迟迟不返回，可以在主线程包装层为任务增加超时 reject。

### 17.3 增加调试模式

可以让 Worker 返回：

- 单条消息 token 数
- 被截断标记
- 被丢弃消息数量

这样更容易调上下文窗口策略。

### 17.4 针对大二进制任务研究 Transferable

如果以后处理图片、音频、视频帧、超大 `ArrayBuffer`，就该继续研究 transfer list，而不只是普通对象克隆。

---

## 18. 最后做一个总结

你现在应该把 Web Worker 理解成下面这套关系，而不是一堆 API 名字：

1. 浏览器主线程要保 UI 响应。
2. 重计算不该长期占用主线程。
3. Worker 是后台线程执行容器。
4. 主线程和 Worker 靠消息协议协作。
5. 工程里最关键的不是“会创建 Worker”，而是会设计：
   输入、协议、包装层、错误处理、业务接入点。

当前项目给了你一个很好的真实样板：

- 主线程编排：`useChatController.js`
- Worker 桥接：`contextWindow.js`
- Worker 纯计算：`contextWindow.worker.js`

这套拆法的价值在于：

**把“对用户敏感的 UI 线程”与“对 CPU 敏感的计算任务”彻底分层。**

这就是 Web Worker 最核心的工程思路。

---

## 19. 官方资料

- MDN, Using Web Workers: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
- MDN, Worker() constructor: https://developer.mozilla.org/en-US/docs/Web/API/Worker/Worker
- MDN, Structured clone algorithm: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm
- MDN, Transferable objects: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
- Vite, Web Workers: https://vite.dev/guide/features.html#web-workers

---

## 20. 读完后的 3 个自测问题

1. 为什么 `fetch` 本身异步，但某些请求场景仍然值得引入 Worker？
2. 为什么当前项目不直接在 `useChatController` 里做 token 统计和上下文裁剪？
3. 为什么 `contextWindow.js` 这一层不能省？

如果这 3 个问题你都能用自己的话回答出来，说明你已经不只是“会用 Worker”，而是开始具备“设计 Worker 方案”的能力了。
