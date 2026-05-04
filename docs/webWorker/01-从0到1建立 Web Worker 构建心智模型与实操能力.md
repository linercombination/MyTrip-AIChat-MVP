# 从 0 到 1 建立 Web Worker 构建心智模型与实操能力

这份文档面向两类读者：

- 第一次接触 Web Worker，想把概念真正学明白的人
- 已经知道 `new Worker(...)` 怎么写，但一进项目就不会拆层的人

文档的目标不是让你背 API，而是让你形成一套稳定的判断框架：

- 什么时候该用 Worker
- 为什么有些逻辑必须放主线程
- 为什么包装层不是样板代码
- 为什么后台纯计算层必须刻意保持纯
- 在当前项目里，这套设计到底是怎么落地的

如果你读完只记住一句话，请记住这句：

**Web Worker 的本质不是“多写一个 JS 文件”，而是把不该卡住 UI 的重计算，搬到后台线程执行，并用一层清晰的通信包装，把它重新组织成业务层可消费的能力。**

---

## 先看两张图

先看整体图，再进入正文，理解会快很多。

![Web Worker 源码走读图](./assets/source-walkthrough.svg)

这张图回答的是：

- 当前项目里是谁发起业务
- 谁负责包装线程通信
- 谁负责后台纯计算

再看这一张：

![包装层运行时流转图](./assets/wrapper-runtime-flow.svg)

这张图回答的是：

- `await buildContextWindow(...)` 背后到底发生了什么
- 为什么 `taskId` 和 `pendingTasks` 是必须的
- 为什么 Worker 的事件错误必须被翻译成 Promise 错误

如果你想结合源码同步看，主要文件在这里：

- [apps/web/src/hooks/useChatController.js](../../apps/web/src/hooks/useChatController.js)
- [apps/web/src/services/contextWindow.js](../../apps/web/src/services/contextWindow.js)
- [apps/web/src/services/contextWindow.worker.js](../../apps/web/src/services/contextWindow.worker.js)

---

## 先回答一个根问题：为什么会需要 Web Worker

浏览器页面最宝贵的资源，不是网络，不是内存，而是：

**主线程的可响应时间。**

因为主线程同时要承担这些事情：

- 响应点击和输入
- 驱动 React 渲染
- 更新 DOM
- 执行动画
- 处理各种同步 JavaScript

只要有一段 JavaScript 在主线程里连续跑太久，用户就会直接感受到：

- 输入框变钝
- 滚动发卡
- 页面迟迟不刷新
- 点击无响应

所以 Web Worker 解决的问题，从来都不是“写法更酷”，而是：

**把高 CPU、长时间占用主线程的计算从 UI 线程挪走。**

在当前项目里，这类计算正好就是：

- token 统计
- 超长消息裁剪
- 上下文窗口回收

这些逻辑都不需要 DOM，但可能比较吃 CPU，所以非常适合放进 Worker。

---

## 异步不等于不会阻塞

这是最容易搞混的一件事。

很多人第一次学 Worker 时会自然地想：

- `fetch` 是异步
- `Promise` 是异步
- 那异步逻辑应该天然不会卡主线程

这句话是错的。

你要把下面两件事拆开看。

### 等待结果

比如：

- 发请求
- 等服务器返回
- 等定时器触发

这些过程通常不是主线程持续做重 CPU 计算，所以往往不是卡顿根源。

### 拿到结果之后的处理

比如：

- 大 JSON 解析
- 大文本 token 统计
- Markdown 预处理
- 大数组过滤、排序、聚合
- 长字符串反复拼接

这些逻辑虽然发生在“异步回调之后”，但依然可能回到主线程执行，于是照样会卡 UI。

所以判断是否需要 Worker，不是看“这是不是异步”，而是看：

**这段逻辑是不是重 CPU，并且是不是最终落在主线程上执行。**

一句话记住：

**Worker 不是用来替代异步请求的，而是用来承接异步请求前后那些重计算的。**

---

## Web Worker 是什么，不是什么

一句话定义：

**Web Worker 是浏览器提供的后台线程执行环境。**

它适合做：

- 文本切分
- token 计算
- 大数组统计
- 图片或音频预处理
- 历史消息裁剪
- 规则计算和批处理

但它不是“第二个页面线程”，也不是“第二个 React 组件树”。

它不能直接做这些事：

- 直接操作 DOM
- 直接访问 `window.document`
- 直接拿 React state
- 直接拿组件闭包变量
- 直接共享主线程里的普通对象引用

所以你必须建立一个很清晰的边界意识：

- 主线程负责 UI 和业务编排
- Worker 负责后台计算
- 两边只通过消息协议交换数据

---

## 为什么 Worker 里不能直接拿 DOM 和 React state

这不是“官方规定你不许这么写”这么简单。

真正的原因是：

- DOM 属于页面渲染环境
- React 组件运行时属于主线程执行上下文
- Worker 是另一个线程里的另一个执行上下文

这两个线程之间：

- 不共享组件闭包
- 不共享普通对象引用
- 不共享函数运行时状态

所以你不能在 Worker 里直接写：

```js
document.querySelector(...)
setState(...)
```

不是因为这两个 API“语法上不兼容”，而是因为：

**Worker 本来就不在持有这些运行时对象的那个线程里。**

线程之间真正能传的，是可序列化数据。也就是：

- 对象
- 数组
- 字符串
- 数字
- 布尔值
- 某些可结构化克隆的数据结构

所以正确姿势一定是：

1. 主线程先把原始数据准备好
2. `postMessage()` 发给 Worker
3. Worker 算完后再把结果发回主线程
4. 主线程决定是否更新状态或 UI

一句话记住：

**Worker 负责算，主线程负责展示和调度。**

---

## 线程之间为什么能传数据

这里要知道一个术语：**结构化克隆**。

主线程和 Worker 之间通信，不是把同一个对象引用直接共享过去，而是浏览器用结构化克隆算法复制可传输的数据。

这意味着：

- 普通对象能传
- 数组能传
- 字符串能传
- `Map`、`Set`、`ArrayBuffer` 等很多内建对象也能传

但不要传这些东西：

- 函数
- DOM 节点
- React 组件实例
- 强依赖原型方法的复杂对象

如果你传了不支持克隆的内容，常见结果就是 `DataCloneError`。

对于当前项目来说，最重要的不是 Transferable，而是：

**把输入输出协议设计得稳定、清晰、可预测。**

---

## 当前项目到底想用 Worker 解决什么

当前项目在发起一次聊天请求前，要先完成一段上下文准备工作：

- 估算历史消息 token 数
- 裁掉过长单条消息
- 在预算范围内，从近到远回收上下文

这段逻辑有几个明显特征：

- 完全不依赖 DOM
- 完全不依赖 React 渲染
- 输入输出都很明确
- 可能随着消息变多而越来越重

这类逻辑天然适合放进 Worker。

所以当前项目不是“为了上 Worker 而上 Worker”，而是先遇到了真实问题：

**上下文窗口计算是一段很像后台批处理的逻辑，不应该污染主线程。**

---

## 用当前项目理解三层分工

这份实现最值得学的，不是某个 API，而是职责切分。

当前项目把责任拆成了三层：

- `useChatController`
- `contextWindow.js`
- `contextWindow.worker.js`

这三层分别解决的是完全不同的问题。

### 业务编排层

`useChatController` 的责任是：

- 读取输入和历史消息
- 决定什么时候构建上下文
- 决定什么时候发起 SSE
- 决定什么时候更新 UI 状态

它关心的是：

- 业务流程是否顺
- 页面状态是否对
- 用户交互是否自然

它不该关心的是：

- Worker 怎么创建
- 消息监听怎么复用
- `taskId` 怎么分配
- 错误事件怎么处理

### 主线程包装层

`contextWindow.js` 的责任是：

- 创建或复用 Worker
- 给任务分配 `taskId`
- 把 Worker 的事件式 API 包装成 Promise 式调用
- 匹配返回结果
- 回流错误并做清理

它关心的是：

- 通信协议是否稳定
- 生命周期是否可控
- 并发调用是否能正确匹配

### 后台纯计算层

`contextWindow.worker.js` 的责任是：

- 初始化 tokenizer
- 统计 token
- 裁剪单条消息
- 回收上下文窗口
- 返回结果

它只关心一件事：

**给我输入，我返回计算结果。**

它不关心：

- 页面怎么渲染
- 状态怎么 patch
- 请求什么时候发出
- 错误文案给用户显示什么

---

## 为什么包装层不是样板代码

很多人第一次看到 `contextWindow.js`，会觉得它只是“顺手包一层”。

这是误判。

包装层的价值非常高，因为它在替业务层挡住真实复杂度。

### 包装层在挡什么

它至少挡住了这几类复杂度：

- Worker 生命周期复杂度
- 任务编号复杂度
- Promise 化复杂度
- 并发结果匹配复杂度
- 错误回流复杂度
- 协议边界复杂度

如果没有这层，业务层就得自己处理：

- 什么时候创建 Worker
- 是否复用 Worker
- 如何监听 `message`
- 如何监听 `error`
- 每次调用怎么分配编号
- 返回结果怎么对应到正确请求
- 失败时怎么 reject
- 线程出错后怎么恢复

这样一来，`useChatController` 就不再是业务层，而会退化成：

**一边做聊天逻辑，一边兼职做 Worker 通信中间件。**

这就是为什么包装层不能省。

### 包装层做的不是“多写几行”

它真正做的是“范式翻译”。

业务层想写的是：

```js
const result = await buildContextWindow(messages);
```

但 Worker 原生提供的是：

- `postMessage`
- `message` 事件
- `error` 事件

也就是说：

- 业务层想用 Promise 模型
- Worker 原生是事件模型

包装层的工作，就是把后者翻译成前者。

只要这一层翻译做得好，业务层就可以像调用普通异步函数一样使用 Worker 能力。

---

## 用源码看包装层到底做了什么

当前项目的包装层核心代码在：

- [apps/web/src/services/contextWindow.js](../../apps/web/src/services/contextWindow.js)

先看几个关键变量：

```js
let workerInstance = null;
let requestId = 0;
const pendingTasks = new Map();
```

这三个变量分别代表：

- `workerInstance`：当前是否已经有可复用的 Worker
- `requestId`：任务编号生成器
- `pendingTasks`：任务编号到 `resolve/reject` 的映射表

再看核心调用：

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

这段代码至少做了四件大事：

- 获取 Worker 实例
- 分配唯一任务编号
- 创建 Promise
- 把 `taskId -> resolve/reject` 暂存起来

为什么要暂存？

因为 Worker 的结果不是通过函数返回的，而是未来某个时刻通过事件回来。

所以当前这次调用的 `resolve/reject` 必须先存起来，等结果回来后再结算。

这就是 `pendingTasks` 的真正意义。

---

## 为什么一定要按 taskId 匹配结果

一个 Worker 在应用生命周期里会被多次调用。

你不能假设：

- 第一个发出的任务一定第一个回来
- 第二个任务一定天然对应第二个结果

一旦没有 `taskId`，你就会遇到这些问题：

- A 请求的结果错配给 B
- 某次 Promise 永远不 resolve
- 错误回不到真正的调用方

所以包装层必须建立下面这套关系：

- 发任务时分配 `taskId`
- 建立 `taskId -> resolve/reject`
- 回消息时根据 `taskId` 找回对应 Promise

这不是优化，而是正确性前提。

---

## 为什么要把 Worker 错误翻译成 Promise 错误

这是包装层里最容易被忽视、但最重要的思想之一。

业务层调用的是：

```js
const result = await buildContextWindow(messages);
```

这意味着业务层期待的是一种标准 Promise 体验：

- 成功时拿到返回值
- 失败时进入 `catch`

但 Worker 原生不是 Promise 模型，而是事件模型：

- 成功靠 `message`
- 失败靠 `error`

如果你不把底层错误翻译成 Promise 的 `reject`，就会出现一种非常糟糕的状态：

- 没有结果
- 没有抛错
- `await` 一直挂起
- 调用方不知道这次任务到底结束没有

所以包装层必须做这件事：

**接住 Worker 的错误信号，再把它翻译成当前 Promise 的 reject。**

这样业务层才能自然写成：

```js
try {
  const result = await buildContextWindow(messages);
} catch (error) {
  // 像处理普通异步函数失败一样处理
}
```

一句话记住：

**如果业务层看到的是一个返回 Promise 的函数，那底层 Worker 的错误也必须被包装成 Promise 错误，否则这层抽象就是假的。**

---

## 两种错误要分开理解

当前实现里，至少有两种不同层级的错误。

### 任务级错误

也就是 Worker 正常回消息了，但消息体里带的是：

```js
{ taskId, error }
```

这说明：

- Worker 线程还活着
- 通信协议也没坏
- 只是这次任务内部计算失败了

这时包装层应该做的是：

```js
task.reject(new Error(error));
```

### Worker 级错误

也就是 Worker 线程本身触发了 `error` 事件。

这说明问题更重一些：

- 不是某次任务简单失败
- 而是整个 Worker 运行环境这次出了问题

这时包装层需要做的不只是 reject 当前任务，而是：

- reject 所有尚未完成任务
- 清空 `pendingTasks`
- 把 `workerInstance` 置空

这样下一次调用时，系统还能尝试重建 Worker。

所以你要明白：

**“错误翻译成 Promise 错误”只是表层结果，内部其实还要区分错误级别和清理策略。**

---

## 为什么后台纯计算层必须刻意保持纯

很多项目一开始 Worker 很干净，后来越写越脏，原因通常是：

- 顺手塞了 UI 判断
- 顺手塞了业务文案
- 顺手塞了状态 patch
- 顺手塞了网络请求

这样一来，Worker 就不再是计算层，而是变成一个“远离主线程的业务杂物间”。

当前实现最值得学的一点，是它守住了这条边界：

**Worker 只回答一个问题：给我 messages 和 config，我返回上下文窗口结果。**

它不回答这些问题：

- 什么时候创建 assistant 占位消息
- 什么时候开始 SSE
- 用户点击停止时要不要中断
- 出错时页面显示什么文案
- store 该怎么更新

这些都应该留在主线程业务层。

### 保持纯有什么收益

至少有四个直接收益：

- 更容易复用
- 更容易测试
- 更容易迁移
- 更容易判断性能收益

如果 Worker 只依赖输入输出协议，那它就更像一个纯计算服务，而不是耦合在某个页面里的隐式副作用集合。

### 当前这个 Worker 纯在什么地方

结合源码看，它的“纯”体现在：

- 输入清晰：`messages` 和 `config`
- 输出清晰：`messages / usedTokens / availableBudget`
- 不碰 DOM
- 不碰 React / Zustand
- 不做网络请求
- 不决定 UI 文案

它唯一保留的“状态感”是：

- 顶层初始化的 `encoder`
- 顶层初始化的 `decoder`

这属于性能复用状态，不属于业务耦合状态。

这两类状态要分开理解：

- 前者是在减少重复初始化成本
- 后者是在污染职责边界

当前实现属于前者，这是合理的。

---

## Vite 是怎么把 Worker 构建起来的

当前项目是 `Vite + React`，创建 Worker 的关键写法是：

```js
new Worker(new URL('./contextWindow.worker.js', import.meta.url), {
  type: 'module',
});
```

这段写法背后有三层含义。

### `new URL('./contextWindow.worker.js', import.meta.url)` 在做什么

它不是普通字符串路径，而是在告诉浏览器和构建工具：

**我要引用一个相对于当前模块的 Worker 文件。**

这里最关键的是：

- `./contextWindow.worker.js`：Worker 源文件
- `import.meta.url`：当前模块自己的 URL，作为相对解析基准

### `{ type: 'module' }` 在做什么

它告诉浏览器：

**这个 Worker 按 ESM 模块方式加载。**

所以 Worker 里可以直接写 `import`。

### 为什么 Vite 能识别

因为 Vite 支持并推荐这种写法，它会把：

```js
new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
```

识别成一个独立 Worker 入口，然后：

- 分析它自己的依赖
- 在开发环境按模块提供
- 在构建时打成独立产物

一句话总结：

**这不是简单传了个路径，而是在告诉构建工具：这里有一个独立的模块化 Worker 入口。**

---

## 为什么当前项目用单例 Worker

当前实现并不是每次调用都重新 `new Worker()`，而是复用 `workerInstance`。

这背后有很实际的考虑：

- 避免频繁创建线程
- 避免重复初始化 tokenizer
- 适合高频、同类、可复用的计算任务

对于当前场景来说，这是非常合理的。

因为这里的任务有这些特点：

- 都是“构建上下文窗口”这同一类任务
- 会被反复调用
- 可以复用同一批初始化依赖

所以单例 Worker 更合适。

### 多 Worker 什么时候才值得考虑

只有在这些条件成立时，多 Worker 才更可能值得：

- 任务之间真正独立
- 有清晰并行收益
- 通信成本可控
- 数据不需要在线程之间反复搬运

不要把“多 Worker”误认为默认更高级。

很多时候，成熟方案反而是：

**单例 Worker + 稳定协议 + 清晰包装层。**

---

## 从零设计一套 Worker，建议按什么顺序想

以后你自己设计时，建议按这个顺序。

### 先判断这件事值不值得进 Worker

问自己三个问题：

- 它是不是纯计算
- 它会不会明显占用主线程 CPU
- 它能不能只依赖可序列化输入

三个都是“是”，就很适合。

### 先定义协议，再写实现

先想清：

- 主线程发什么
- Worker 回什么
- 错误怎么回
- 多任务怎么区分

别一上来先写算法。

### 把主线程包装层单独抽出来

不要让业务层直接裸调 Worker。

应该有一层专门负责：

- 单例管理
- Promise 化
- `taskId` 分配
- 结果匹配
- 错误回流

### 保持 Worker 纯

只让它做：

- 收输入
- 算结果
- 回输出

不要让它碰：

- UI
- store
- 页面文案
- 网络流程控制

### 把 Worker 放在正确的业务节点

常见位置是：

- 发请求之前
- 大渲染之前
- 大入库之前
- 大展示之前

当前项目选的是：

**发起 SSE 前先构建上下文窗口。**

这是一个很合理的落点。

---

## 最小实操：写一个能跑的 Worker

先写一个最小闭环，只验证通信。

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

预期结果：

```txt
sum result: 60
```

这个 demo 的意义不是“求和”，而是让你打通下面这个最小闭环：

- 创建 Worker
- 主线程发消息
- Worker 收消息
- Worker 回消息
- 主线程收结果

---

## 项目实操：给当前 Worker 加调试信息

最适合你上手当前仓库的练习，是给上下文构建结果补一层可观察性。

比如让 Worker 返回每条消息的 token 数。

思路是：

- 在 Worker 里先算出 `tokenCount`
- 不要重复统计
- 把它作为结果结构的一部分回给主线程

这样你能直观看到：

- 哪条消息最重
- 哪条被裁掉了
- 这次窗口回收用了多少预算

这个练习真正想教你的不是“多回一个字段”，而是：

**只要协议稳定，Worker 返回结构是可以演进的，但主线程包装层和业务消费层必须同步理解这次演进。**

---

## 新手最常见的误区

这些误区你最好主动记住。

### 误区：异步就不会卡

错。

真正会卡的常常是异步之后的大量主线程计算。

### 误区：只要进 Worker 就一定更快

错。

创建 Worker、传消息、克隆数据都有成本。

### 误区：包装层可有可无

错。

没有包装层，业务层迟早会被通信、匹配、错误、生命周期逻辑污染。

### 误区：多 Worker 默认更高级

错。

如果没有明确并行收益，只会带来更多通信和更多竞态。

### 误区：Worker 里顺手放一点业务逻辑没关系

错。

这通常是后台纯计算层失控的开始。

---

## 读完后应该能回答的几个问题

如果下面这些问题你都能用自己的话回答出来，说明这份文档真正起作用了。

- 为什么 `fetch` 异步，但某些场景仍然需要 Worker
- 为什么 Worker 里拿不到 DOM 和 React state
- 为什么当前项目要拆成三层，而不是业务层直接 new Worker
- `taskId + pendingTasks` 到底是在解决什么问题
- 为什么 Worker 错误必须被翻译成 Promise 错误
- 为什么后台纯计算层要保持纯
- 为什么当前项目更适合单例 Worker，而不是每次新建

---

## 官方资料

- MDN, Using Web Workers: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
- MDN, Worker() constructor: https://developer.mozilla.org/en-US/docs/Web/API/Worker/Worker
- MDN, Structured clone algorithm: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm
- MDN, Transferable objects: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
- Vite, Web Workers: https://vite.dev/guide/features.html#web-workers

---

## 最后的落点

你真正要学会的，不是“能把代码放进 Worker 里跑起来”。

你真正要学会的是下面这套工程判断：

- 什么应该放主线程
- 什么应该放后台线程
- 两边的边界怎么划
- 通信怎么抽象成稳定接口
- 错误怎么回到调用方
- 计算层怎么保持纯

当前项目这套设计最值钱的地方，就在于它不是简单地“用了 Worker”，而是把：

- 业务编排
- 通信包装
- 后台纯计算

这三种职责切得足够干净。

这才是 Web Worker 真正值得学的构建思路。
