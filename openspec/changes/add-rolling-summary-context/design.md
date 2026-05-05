## Context

- 项目是 monorepo（pnpm workspace）：前端 `apps/web`（Vite + React + Zustand），服务端 `apps/server`（原生 `http` + 原生 `fetch`，无 SDK）。当前已通过 OpenAI 兼容协议接入流式聊天（`apps/server/src/services/openaiStream.js`）。
- 现有上下文管理位于 `apps/web/src/services/contextWindow.worker.js`：在 Web Worker 内用 `js-tiktoken` 的 `o200k_base` encoder 做 token 计数，从最近一条向前滑窗，超出预算（默认 2400 tokens、回复预留 600）的早期消息直接丢弃。
- 会话历史完全保存在前端 Zustand store（`apps/web/src/store/useAppStore.js`），仅 `theme / runtimeSettings / sessionId` 持久化到 localStorage。无数据库、无服务端会话存储。
- 项目内目前没有任何测试，CI 只跑 ESLint / Prettier 与 `node --check`。
- 利益相关方：单一开发者 / MVP 用户。优先级是「跑通 + 可手动验证 + 不退化」，而非「严谨评测」。

## Goals / Non-Goals

**Goals:**

- 在不破坏现有截断兜底的前提下，让长对话保留早期关键事实。
- 服务端摘要端点对前端语义清晰、可独立测试、可缓存。
- 前端引入「触发 → 调用 → 注入 → 失败回退」的最小编排，不阻塞主流式对话。
- 用户可通过统一面板配置主模型 / 摘要模型 / 上下文 token 预算 / 保留近 N 条原文；普通用户不打开面板也能正常使用。

**Non-Goals:**

- 不做服务端持久化（缓存仅 in-memory）。
- 不做摘要质量自评、二次校验、A/B 平台、自动评测集。
- 不做向量检索、RAG、跨会话长期记忆。
- 不做多用户 / 多租户 / 鉴权改造。
- 不引入第三方状态管理或 UI 组件库。

## Decisions

### D1：摘要执行位置 —— 服务端新增独立端点

- **选择**：`POST /api/summarize`（非流式 JSON 响应）。
- **理由**：复用服务端已持有的 `LLM_API_KEY` 与 base URL，避免 key 暴露到浏览器；为后续切换 provider / 引入服务端缓存留出空间。
- **拒绝的替代**：
  - 客户端直接调摘要模型 —— key 泄露、无法做共享缓存。
  - `/api/chat` 内联自动判断 —— 端点职责模糊、不利于测试与缓存命中。

### D2：摘要策略 —— 滚动摘要 + 近 N 条原文

- **选择**：维护一条 system 摘要消息（始终位于消息数组首位）+ 最近 N 条原文 + 当前用户输入。当 token 预算超阈值时，把「目前最早一批未摘要的原文」连同上一份摘要一起送入摘要模型，得到新摘要替换旧摘要。
- **理由**：实现简单、token 成本可控、对话连贯性收益明显。
- **拒绝的替代**：
  - 分块多 system 提示 —— 占位多、提示工程复杂。
  - 整段压缩 —— 每轮都重摘，浪费 token 且丢失渐进结构。

### D3：触发条件 —— token 预算阈值

- **选择**：在主线程编排层（`contextWindow.js`）调用 worker 估算「全部历史 + 当前输入」总 token，若超过 `contextBudget`，则按「保留近 N 条 + 当前输入 + 1 条 system 摘要」反推需要摘要的消息片段。
- **理由**：阈值是用户可配置量，触发器与现有 token 预算口径一致。
- **拒绝的替代**：固定消息条数触发 —— 不感知消息长短，容易过早或过晚触发。

### D4：摘要缓存 —— in-memory + 内容哈希

- **选择**：服务端用 `Map<cacheKey, summary>`，`cacheKey = sha256(JSON.stringify(messagesPayload) + summaryModelId)`，LRU 容量 200，进程重启即清空。
- **理由**：单进程 MVP 场景下足够；命中即跳过模型调用，刷新页面后只要消息片段相同即可命中。
- **拒绝的替代**：Redis / 文件缓存 —— 引入外部依赖，与「不做持久化」非目标矛盾。

### D5：失败回退 —— 客户端单层 try/catch + 退化到滑窗截断

- **选择**：摘要请求超时（默认 8s）或返回非 2xx 时，前端立即走原有 `buildContextWindow` 滑窗逻辑，并在 UI 上以非阻塞 toast 提示一次「摘要失败，已使用截断模式」。
- **理由**：保持主对话可用是硬约束；摘要是增强而非依赖。
- **拒绝的替代**：服务端兜底重试 —— 拖慢首字节，偏离 MVP 范围。

### D6：配置面板存储 —— 复用 `runtimeSettings` + localStorage

- **选择**：扩展现有 `useAppStore.runtimeSettings`，新增 `mainModel / summaryModel / contextBudget / keepRecentN` 四个字段，沿用 store 现有的 localStorage 持久化通路。
- **理由**：与现状对齐，不引入新存储层；用户已有「API key 配置按钮」基础设施可类比。
- **默认值**：
  - `mainModel`：空字符串，表示请求体不带 `model`，服务端用 `LLM_MODEL_ID` 默认值。
  - `summaryModel`：空字符串，同上（服务端摘要端点也读环境变量）。
  - `contextBudget`：2400 tokens（与现状一致）。
  - `keepRecentN`：6 条。

### D7：服务端 `/api/chat` 接受 `model` 字段

- **选择**：在 `openaiStream.js` 中允许从请求体读取 `model`，覆盖环境变量 `LLM_MODEL_ID`；缺省回落到环境变量。
- **理由**：让前端配置面板的「主模型」生效，且不破坏未配置面板的既有用户。

## Risks / Trade-offs

- **摘要漏掉关键事实** → 在系统提示中明确「保留实体、决定、约束、用户偏好」；MVP 不做自动评测，依赖手动验证 3 组对照样例。
- **摘要模型不可用导致用户感知劣化** → 失败 → 截断回退 + 一次性 toast，不影响主流；并把 toast 节流为同会话最多一次。
- **首次摘要请求阻塞用户输入响应** → 摘要在主对话请求发出之前完成，可能引入额外延迟；MVP 接受，但端点设置 8s 超时上限避免长尾。
- **缓存命中率低（消息序列轻微变动即 miss）** → 缓存 key 直接基于 messages payload，不做语义指纹；MVP 接受，文档化为已知限制。
- **配置面板字段误填（如把 `keepRecentN` 设为 0）** → 前端 schema 校验 + 失败值回落默认；保存时给出错误提示。
- **环境变量与请求体 `model` 优先级混淆** → 在服务端代码与文档中固定优先级：「请求体 model > 环境变量 > 报错」。

## Migration Plan

- 全部为新增功能，对未配置用户保持现状，无需数据迁移。
- 部署顺序：先发服务端（新增 `/api/summarize`，`/api/chat` 兼容 `model` 字段），再发前端（默认值与现状一致）。
- 回滚：单次 PR 实现，回滚即整体回退；服务端旧版本不识别 `model` 字段时仍按环境变量工作，不破坏前端旧版本。

## Open Questions

- 摘要的语言：默认中文 system 摘要是否影响英文对话用户？MVP 暂定中文，文档化为已知限制。
- 是否在面板中暴露「触发阈值」与「上下文预算」两个独立旋钮，还是合并为一个？当前合并：`contextBudget` 同时担任预算与触发阈值，简化心智模型。
- 缓存 LRU 容量 200 是否合理？MVP 阶段够用，先固定不暴露给用户。
