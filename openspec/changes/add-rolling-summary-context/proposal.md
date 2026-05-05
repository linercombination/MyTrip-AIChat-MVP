## Why

当前上下文管理仅做 token 滑窗截断（`apps/web/src/services/contextWindow.worker.js`，预算 2400 tokens），长对话中早期消息会被直接丢弃，导致模型「失忆」、回答偏题。同时所有模型与预算参数都写死在前端常量与服务端环境变量里，用户既无法切换主/摘要模型，也无法调整上下文长度。引入小模型滚动摘要 + 统一配置面板，可以在不放弃截断兜底的前提下显著改善长对话连贯性。

## What Changes

- 服务端新增 `POST /api/summarize` 端点：OpenAI 兼容、非流式调用一个独立的「摘要模型 ID」，对传入的消息片段产出中文摘要。
- 服务端为摘要端点加 in-memory 缓存：`key = hash(messages) + summaryModelId`，进程内有效。
- 客户端在 token 预算超阈值时，先调用 `/api/summarize`，把返回摘要作为 system 消息注入到上下文首位，再保留近 N 条原文，最后拼接当前用户消息。
- 客户端摘要调用失败时自动回退到现有滑窗截断逻辑，主对话不受影响。
- 新增统一配置面板（前端 UI + localStorage 持久化）：可配置「主模型 ID」「摘要模型 ID」「上下文 token 预算」「保留近 N 条原文」；不打开面板的普通用户使用合理默认值。
- 服务端 `/api/chat` 接受请求体中显式传入的 `model` 字段，覆盖环境变量默认值；`/api/summarize` 同样接受 `model` 字段。

## Capabilities

### New Capabilities

- `context-summarization`: 基于小模型的滚动摘要式上下文管理 —— 服务端摘要端点（含缓存）、客户端触发/注入/失败回退。
- `chat-runtime-config`: 客户端统一配置面板 —— 主模型 / 摘要模型 / 上下文 token 预算 / 保留近 N 条原文，含默认值与持久化。

### Modified Capabilities

- 无（项目此前未建立 spec）。

## Impact

- 受影响代码：
  - `apps/server/src/index.js`（路由注册）、新增 `apps/server/src/services/summarize.js` 与 `apps/server/src/services/summaryCache.js`。
  - `apps/server/src/services/openaiStream.js`：允许从请求体读取 `model` 覆盖环境变量。
  - `apps/web/src/services/contextWindow.js` 与 `contextWindow.worker.js`：在主线程侧加入「触发摘要 → 注入 system 消息 → 失败回退」的编排逻辑。
  - `apps/web/src/store/useAppStore.js`：扩展 `runtimeSettings` 字段（mainModel / summaryModel / contextBudget / keepRecentN），并写入 localStorage。
  - `apps/web/src/components/`：新增配置面板组件与入口按钮。
- 受影响接口：新增 `POST /api/summarize`；`POST /api/chat` 请求体新增可选字段 `model`。
- 依赖：无新增第三方依赖；复用现有 `js-tiktoken`、原生 `fetch` 与 Web Worker。
- 兼容性：默认值与现状等价（默认主模型 = `LLM_MODEL_ID`、默认摘要模型 = 主模型、预算 = 2400、N = 6），未配置面板的用户行为不退化。
