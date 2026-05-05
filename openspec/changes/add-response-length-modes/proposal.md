## Why

当前 `apps/server/src/services/openaiStream.js:26` 写死了 `max_tokens: 2048`，对所有对话使用同一个输出预算：闲聊式问题被引导写得太长、首字节延迟偏高，行程规划这类问题又经常正好不够、回答被截在半句、UI 状态卡 streaming。前端用户没有任何调节入口。引入「快速 / 思考 / 深度思考」三种用户可选的响应模式，前两种用 prompt 端硬约束 + max_tokens 双重压缩，深度思考通过服务端自动接续解除单轮限制，让用户根据问题预期长度做显式选择。

## What Changes

- 客户端在主界面（输入框附近）新增「响应模式」选择控件，三档：快速 / 思考 / 深度思考；默认「思考」，与现状输出长度近似一致。
- 服务端 `/api/chat` 请求体新增可选字段 `mode: 'fast' | 'think' | 'deep'`；缺省视为 `think`。
- 服务端按 `mode` 映射上游请求：
  - `fast`：`max_tokens=1024`，在最后一条 system 消息上追加「请把答案压缩在约 800 token 之内」。
  - `think`：`max_tokens=2048`，追加「请把答案压缩在约 1800 token 之内」。
  - `deep`：单轮 `max_tokens=4096`，**不**追加压缩提示；启用接续逻辑。
- `createOpenAiStream` 增加对每条 delta 的 `finish_reason` 解析。原有「看到 `[DONE]` 才结束」语义保留；新增：当当前轮 `finish_reason === 'length'` 且当前是深度模式且未达到接续保护上限时，**不**让生成器结束，而是用「已生成内容 + 一条「请基于上文继续」的 system 提示」发起下一轮上游请求，把后续输出无缝 yield 给 `/api/chat` 路由。
- 接续保护上限：默认最多 3 轮接续 / 累计输出 token ≤ 8000。命中时显式追加「输出已达接续上限，已自动结束」提示，再正常 `[DONE]`。
- 浏览器侧零改动协议：仍然只看到一条连续 SSE 流。

## Capabilities

### New Capabilities

- `chat-response-modes`: 用户可选的响应长度模式（fast / think / deep），含 UI 入口、`/api/chat` mode 字段、按模式映射 max_tokens 与压缩提示、深度模式的服务端自动接续与保护上限。

### Modified Capabilities

- 无。`chat-runtime-config` 保持四字段不变；模式控件独立存在于聊天主界面，不进配置面板。

## Impact

- 受影响代码：
  - `apps/server/src/services/openaiStream.js`：新增 `mode`、`continuation` 参数；解析 `finish_reason`；实现接续循环。
  - `apps/server/src/index.js` `/api/chat` 路由：从请求体读 `mode`，校验、传给 `createOpenAiStream`。
  - `apps/web/src/store/useAppStore.js`：新增 `responseMode` 字段（持久化到 localStorage）与对应 setter。
  - `apps/web/src/hooks/useChatController.js`：发请求时携带 `mode`。
  - `apps/web/src/components/`：新增模式选择控件，挂在 `ChatComposer` 内或紧邻位置。
- 受影响接口：`POST /api/chat` 请求体扩展可选字段 `mode`；现有调用方不传 `mode` 时行为等价于「思考」模式（与改造前一致）。
- 依赖：无新增第三方依赖。
- 兼容性：未传 `mode` 的旧客户端按 `think` 处理，输出长度与 `max_tokens: 2048` 旧行为基本一致；`add-rolling-summary-context` 的上下文摘要逻辑不受影响。
