## 1. 服务端：模式参数与基础映射

- [x] 1.1 在 `apps/server/src/services/openaiStream.js` 中把 `max_tokens` 与 system 提示后缀外置：定义常量表 `MODE_CONFIG = { fast: { maxTokens: 1024, suffix: '...' }, think: { maxTokens: 2048, suffix: '...' }, deep: { maxTokens: 4096, suffix: null } }`。
- [x] 1.2 修改 `createOpenAiStream` 函数签名，新增 `mode = 'think'` 参数；按 `MODE_CONFIG[mode]` 决定 `max_tokens`；当 `suffix` 非空时把 `{ role: 'system', content: suffix }` 追加到上游请求 body 的 messages 末尾（不改入参 `messages`）。
- [x] 1.3 修改 `apps/server/src/index.js` 的 `/api/chat` 路由：从 `payload?.mode` 读模式，校验值是否在 `{fast, think, deep}` 内；非法值或缺省统一回退到 `'think'`，把 `mode` 透传给 `createOpenAiStream`。新增 `normalizeResponseMode` 工具函数。

## 2. 服务端：finish_reason 解析

- [x] 2.1 `readSseTextDeltas` 在每条 delta 里读 `payload?.choices?.[0]?.finish_reason`，把它一并随 `{ deltas, done, finishReason }` 返回。
- [x] 2.2 主循环里收到 `finishReason` 时记录到 `lastFinishReason` 闭包变量，与原有 `streamDone`（`[DONE]` 显式信号）共存。
- [x] 2.3 当 `lastFinishReason !== 'length'` 时（含 `'stop'`、`'content_filter'`、`'tool_calls'` 等其他值），在「单轮结束 → 是否接续」判断里按「不接续」处理，等价于自然结束。

## 3. 服务端：深度模式接续循环

- [x] 3.1 在 `createOpenAiStream` 内部把现有 retry 循环外包一层「接续循环」（`while (true)` + `roundDone` 标志），状态：`continuationCount`、`yieldedTextSoFar`。
- [x] 3.2 单轮 yield 字符时同步累加 `yieldedTextSoFar`，用其 length 做累计 token 估算的输入。
- [x] 3.3 单轮结束（无错误）时根据 `lastFinishReason` 决定是否进入下一轮：非 `length` 直接 return；`length` 但非 `deep` 模式 return；命中接续轮数或累计 token 上限 yield 尾标提示后 return；否则 `continuationCount += 1` 进入下一轮。
- [x] 3.4 接续轮的请求 messages 通过 `buildRoundMessages` 构造：`[...baseMessages, suffixSystem?, { role: 'assistant', content: yieldedTextSoFar }, { role: 'system', content: '请基于上文继续，不要重复已有内容。' }]`。`suffixSystem` 仅在初始 `mode` 有 suffix 时存在（深度模式无）。
- [x] 3.5 单轮内 yield 文本时把它累加进 `yieldedTextSoFar`，下一轮 `buildRoundMessages` 直接读用。

## 4. 服务端：接续中错误处理

- [x] 4.1 接续轮内复用既有 retry 路径：单轮 5xx/429/网络错误仍按 `RETRY_OPTIONS.maxAttempts` 内部重试。
- [x] 4.2 单轮重试用尽仍失败时，错误向上抛出由 `/api/chat` 路由的现有 catch 处理，写出 SSE `event: error` 帧；`yieldedTextSoFar` 不回滚。
- [x] 4.3 abort 信号在每一轮 `reader.read()` 之前与之间通过 `throwIfAborted` 检查，`fetch` 与 `sleep` 也透传 signal，接续中 abort 同样立即生效。

## 5. 客户端：模式状态与持久化

- [x] 5.1 `apps/web/src/store/useAppStore.js` 在 `DEFAULT_RUNTIME_SETTINGS` 加 `responseMode: 'think'`，`normalizeRuntimeSettings` 用 `RESPONSE_MODE_SET` 校验，非法值回落到默认。
- [x] 5.2 沿用既有 `partialize` 把 `runtimeSettings.responseMode` 持久化到 localStorage；`merge` 通过 `normalizeRuntimeSettings` 兜住旧持久化数据。
- [x] 5.3 暴露 `setResponseMode(mode)` action，内部走 `normalizeRuntimeSettings`。

## 6. 客户端：模式控件 UI

- [x] 6.1 新增 `apps/web/src/components/ResponseModeSwitch.jsx`：segmented 风格三按钮（`fast` / `think` / `deep`），通过 `value` / `onChange` / `disabled` 控制。
- [x] 6.2 在 `ChatComposer` 顶部渲染 `ResponseModeSwitch`，从父级接 `responseMode` 与 `onResponseModeChange`。
- [x] 6.3 控件按钮文案「快速 / 思考 / 深度」，`title` 属性给出 hover 提示（深度档标注「成本较高」）；样式见 `styles.css` 的 `.response-mode` / `.response-mode-button`。
- [x] 6.4 流式中（`isStreaming=true`）按钮 `disabled`，避免中途切档导致状态不一致。

## 7. 客户端：发请求时携带 mode

- [x] 7.1 `useChatController.js` 发起 `streamPostSse` 时在 body 加 `mode: useAppStore.getState().runtimeSettings.responseMode`。
- [x] 7.2 `prepareChatMessages` / typewriter / drain / 状态机均不动；mode 不影响前端编排，只影响服务端如何调上游。

## 8. 文档与手测验证

- [x] 8.1 `README.md` 新增「响应长度模式」一节，说明三档行为、深度模式接续上限、`mode` 字段透传、与运行时配置面板的关系。
- [ ] 8.2 跑通 4 组手测对照（待用户在浏览器中验证）：
  - 快速模式下问开放问题，回答明显比思考模式短，且 DevTools 看到请求体 `mode='fast'`。
  - 思考模式（默认）问 3 天行程，回答完整不被截断；与改造前行为基本一致。
  - 深度模式下问长篇内容（如「请生成 3000 字游记」），DevTools / 服务端日志能看到 ≥ 1 轮接续；UI 看到一条连续输出，状态正常翻 `done`。
  - 深度模式下问会无限续写的 prompt（如「请生成 100 万字小说」），服务端在第 4 轮（首轮 + 3 接续）后主动停止并附尾标提示，UI 不卡。
- [ ] 8.3 在 `openspec/changes/add-response-length-modes/` 内追加手测结果（可选）。
