## 1. 服务端：摘要端点骨架

- [x] 1.1 新增 `apps/server/src/services/summarize.js`：导出 `createSummary({ messages, model, previousSummary })`，OpenAI 兼容协议、非流式调用，8 秒超时、上游错误归一化为 `{ ok: false, status, error }`。
- [x] 1.2 在 `summarize.js` 内固定 system 提示：要求模型保留实体/决定/约束/用户偏好，中文输出，限定 ≤ 400 字。
- [x] 1.3 解析 `model` 优先级：请求体 > `LLM_SUMMARY_MODEL_ID` > `LLM_MODEL_ID`；缺失全部三者时返回结构化错误。
- [x] 1.4 在 `apps/server/src/index.js` 注册 `POST /api/summarize` 路由，校验请求体（`messages` 为非空数组、`role`/`content` 字段存在），调用服务并把结果序列化为 JSON 响应。

## 2. 服务端：摘要缓存

- [x] 2.1 新增 `apps/server/src/services/summaryCache.js`：实现简单 LRU（容量 200），暴露 `get(key)` / `set(key, value)`。
- [x] 2.2 在 `/api/summarize` 路由内：根据 `sha256(JSON.stringify({messages, previousSummary}) + ':' + resolvedModelId)` 计算缓存键；命中返回 `{ summary, cached: true }`；未命中则调用 `createSummary` 并写缓存，返回 `{ summary, cached: false }`。
- [x] 2.3 缓存命中场景下不向上游模型发起请求（命中分支在写入响应前直接 return，未触达 `createSummary`，便于手测验证）。

## 3. 服务端：`/api/chat` 接受请求体 `model`

- [x] 3.1 `apps/server/src/services/openaiStream.js` 已具备 `model` 参数（既有实现，无需改动）。
- [x] 3.2 `apps/server/src/index.js` 中 `/api/chat` 已通过 `normalizeRuntimeConfig` 读取请求体 `model` 并以 `runtimeConfig.model || env.LLM_MODEL_ID` 透传给 `createOpenAiStream`（既有实现）。

## 4. 客户端：扩展 `runtimeSettings`

- [x] 4.1 在 `apps/web/src/store/useAppStore.js` 中扩展 `runtimeSettings` 默认结构（`summaryModel: '', contextBudget: 2400, keepRecentN: 6`），并通过 `merge` 把旧 localStorage 数据补齐到默认值，沿用既有 partialize 持久化白名单。沿用既有 `model` 字段作为「主模型」。
- [x] 4.2 添加 `updateRuntimeSettings(partial)` action，并通过 `normalizeRuntimeSettings` 强制 `contextBudget`/`keepRecentN` 为正整数（非法值落回默认）。
- [x] 4.3 在 `useAppStore.js` 暴露 `getActiveContextConfig(state)`，返回 `{ contextBudget, keepRecentN }`。

## 5. 客户端：摘要触发与注入编排

- [x] 5.1 在 `apps/web/src/services/contextWindow.worker.js` 中新增 `estimate-messages-tokens` 任务类型；在 `contextWindow.js` 暴露 `estimateMessagesTokens(messages)` 给主线程。
- [x] 5.2 新增 `apps/web/src/services/contextOrchestrator.js`，导出 `prepareChatMessages({ history, userMessage, runtimeSettings, previousSummary, summarizedCount })`：估算总 token，未超预算走滑窗，超预算切分并 POST `/api/summarize`（10s 超时），成功返回 `[systemSummary, ...recentN, userInput]`，失败回退滑窗并带 `fallbackReason: 'summary-failed'`。
- [x] 5.3 `apps/web/src/hooks/useChatController.js` 改为调用 `prepareChatMessages`；`/api/chat` 请求体仍透传 `model`（即「主模型」），summary 上下文标记落入 `contextMeta`。
- [x] 5.4 store 新增 `currentSummary` 与 `summarizedCount`（仅内存，未列入 partialize），由 `setCurrentSummary` 在编排器返回时更新；下一次触发摘要时由编排器读取。

## 6. 客户端：失败回退提示

- [x] 6.1 在 `App.jsx` 渲染轻量 toast 组件「摘要失败，已使用截断模式」，4 秒后自动隐藏；样式见 `styles.css` 的 `.app-toast`。
- [x] 6.2 store 新增 `summaryFallbackToastShown` 标志，由 `useChatController` 在首次失败时通过 `markSummaryFallbackToastShown` 置位；该字段未持久化，刷新页面（即新会话）自动重置。

## 7. 客户端：配置面板 UI

- [x] 7.1 由于既有 `SettingsDialog` 已是 `runtimeSettings` 的统一入口，扩展该组件而非新增 `RuntimeConfigPanel.jsx`，避免双面板重复。新增「主模型 ID / 摘要模型 ID / 上下文 token 预算 / 保留近 N 条原文」四个字段并接入 `saveRuntimeSettings`。
- [x] 7.2 `contextBudget` 与 `keepRecentN` 校验为正整数，错误时行内显示并阻止保存；模型 ID 字段为空显示占位符「使用服务端默认」。
- [x] 7.3 复用既有 `ChatHeader` 「设置」入口按钮（位于 API key 配置同区域）打开面板。
- [x] 7.4 面板打开时通过 `useEffect` 回显 `runtimeSettings`；保存成功后调用 `onClose` 立即关闭。

## 8. 文档与手测验证

- [x] 8.1 更新 `README.md`：新增「上下文摘要 + 运行时配置」一节，说明 `LLM_SUMMARY_MODEL_ID` 环境变量、面板字段、默认值与已知限制。
- [ ] 8.2 跑通 3 组手测对照（待用户在浏览器中验证）：
  - 长对话超出预算 → 摘要分支生效，模型能回答早期事实。
  - 同一摘要请求连续两次 → 第二次响应 `cached=true` 且明显更快。
  - 配置非法摘要模型 ID → 主对话仍可发送，UI 出现一次失败 toast。
- [ ] 8.3 在 `openspec/changes/add-rolling-summary-context/` 内追加手测结果（可选；MVP 不强制）。
