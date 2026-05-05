## Context

- 仓库结构：服务端 `apps/server` 原生 `http`，OpenAI 兼容协议通过 `createOpenAiStream`（async generator）逐 chunk yield 给 `/api/chat` 路由。`max_tokens: 2048` 当前硬写在 generator 的请求体里。
- 客户端 `apps/web` 已有 zustand store + 持久化（`runtimeSettings`）；`SettingsDialog` 是统一配置面板（按 `add-rolling-summary-context` spec 锁定为四个字段）。聊天输入在 `ChatComposer`，业务编排在 `useChatController.sendMessage`。
- `add-rolling-summary-context` 已经把「上下文构造 → 服务端 chat 流 → typewriter」这条链路的所有关键扩展点开放出来：客户端可以往 `/api/chat` body 加字段、服务端的 `openaiStream` 已经接受 `model` 入参覆盖默认值。
- 利益相关方：单一开发者 / MVP 用户。设计目标是「跑通 + 不破坏既有用户体验 + 接续行为可手动验证」。

## Goals / Non-Goals

**Goals:**

- 让用户用一个轻量控件就能在「短而快」「常规」「彻底不截断」三种长度策略之间切换。
- 深度模式下消除「`finish_reason='length'` 截断」这个长期痛点，但有可控成本上限（最多 3 轮 / 8000 token）。
- 与 `add-rolling-summary-context` 完全正交：上下文摘要、滑窗截断、降级回退都在编排层（前端 `prepareChatMessages`）完成；本次只在「上游请求 / 流响应」这一段做事。
- 默认值（不传 `mode`）行为等价于现状，向后兼容旧客户端。

**Non-Goals:**

- 不做「自动判断模式」「按问题难度路由」。模式由用户显式选择。
- 不做 token 消耗实时显示 / 成本估算 UI。
- 不重写客户端 typewriter / SSE 解析。深度模式接续在服务端透明完成，前端协议无变化。
- 不做「无上限接续」。MVP 必须有保护上限。
- 不把模式选项挪进 `SettingsDialog`：那个面板的 spec 已经写死「包含且仅包含」四字段，加新字段是 spec 修改、要走 modified-capability，复杂度比单独放一个 composer 控件高得多，收益反而低。

## Decisions

### D1：模式控件位置 —— `ChatComposer` 内联，不进设置面板

- **选择**：在 `ChatComposer` 输入框上方或下方加一个 segmented 控件（三个按钮：快速 / 思考 / 深度）。
- **理由**：模式是「这一条问题想要多长」的语义，跟「session-wide 配置」在心智模型上是两个层次；放在输入框附近，用户不用为了改模式翻面板；也避免和 `chat-runtime-config` 现有 spec 冲突。
- **拒绝**：放进 `SettingsDialog` —— spec 锁了「包含且仅包含」四字段，要走修改 spec 流程；且改面板字段反而比加 inline 控件复杂。

### D2：模式与 max_tokens / 压缩提示的映射

| 模式    | max_tokens   | system 提示后缀                                 | 启用接续 |
| ------- | ------------ | ----------------------------------------------- | -------- |
| `fast`  | 1024         | 「请把答案压缩在约 800 token 之内，言简意赅。」 | 否       |
| `think` | 2048         | 「请把答案压缩在约 1800 token 之内。」          | 否       |
| `deep`  | 4096（每轮） | 不追加压缩提示                                  | 是       |

- **理由**：max_tokens 是物理硬上限，prompt 提示是行为引导。两条同时上能让模型更有可能在配额内把话说完，而不是被硬切。压缩值留 ~10% 安全边距（800 < 1024、1800 < 2048）。
- **深度模式不加压缩提示**：与「彻底不截断」的语义对齐——此处宁可让模型多说，再靠接续兜底。

### D3：「压缩提示」如何注入

- **选择**：服务端在拿到客户端发来的 `messages` 后，在数组**末尾**追加一条 `role: 'system'` 消息「请把答案压缩在约 N token 之内」。如果原 messages 已有摘要 system 消息，不影响——OpenAI 兼容协议允许多条 system。
- **理由**：模型对最后几条 system 消息的指令依从度更高；不动客户端发来的原 messages，避免污染 typewriter 显示与上下文摘要逻辑。
- **拒绝**：把提示塞进 user 消息末尾——会污染对话历史。

### D4：深度模式接续 —— 服务端循环，前端透明

- **选择**：在 `createOpenAiStream` 内部把当前的 `while (attempt <= maxAttempts)` retry 循环外包一层「接续循环」，状态机如下：
  - **轮 1**：用客户端发来的 messages + max_tokens 4096 发上游请求，正常 yield 每个 delta。
  - 收到带 `finish_reason: 'stop'` 的最后一帧 → 整个 generator return。
  - 收到带 `finish_reason: 'length'` 的最后一帧 + `mode === 'deep'` + 接续轮数未达上限 + 累积 yield 字符数未超 8000 token → **不** return，构造下一轮 messages：原 messages + `{ role: 'assistant', content: <已 yield 的全文> }` + `{ role: 'system', content: '请基于上文继续，不要重复已有内容。' }`，发起轮 2。
  - 命中保护上限（轮数 ≥ 3 或累计 token ≥ 8000）→ yield 一段尾标提示「输出已达接续上限，已自动结束」，return。
- **理由**：所有逻辑闭环在服务端 generator 内，浏览器收到的还是一条连续 SSE 流，前端 typewriter / status / drain 全部不用动。
- **拒绝的替代**：让前端检测截断后自动重发请求 —— 协议变复杂、消息列表逻辑难以维护、出错路径多。

### D5：累积 token 估算 —— 简化为字符数代理

- **选择**：服务端用 `已 yield 的字符数 / 1.5` 粗估输出 token；超过 8000 token 触发上限。
- **理由**：服务端没有内置 tokenizer；引入 `js-tiktoken` 进服务端构建会增加依赖。中文字符 ≈ 0.6–1 token，英文 ≈ 0.25 token，1.5 是中英混合粗略中位数，用于上限判断够用。
- **风险**：估算误差导致实际花的 token 可能比 8000 多 30%，但量级仍可控。

### D6：`/api/chat` 默认值与兼容性

- **选择**：路由读 `payload?.mode`，仅当值是 `'fast' | 'think' | 'deep'` 之一时使用，否则 fallback 为 `'think'`。未传 `mode` 的旧客户端 = `think` 模式；新代码与旧 `max_tokens: 2048` 行为完全一致。
- **理由**：保证 `add-rolling-summary-context` 的旧客户端 / 中转测试工具直接发 `/api/chat` 不会因为缺字段被拒。

### D7：客户端持久化

- **选择**：扩展 `useAppStore.runtimeSettings`，**不**算入 `chat-runtime-config` spec 的「包含且仅包含」清单——因为 spec 描述的是 SettingsDialog UI 字段，不限制 store 字段。`responseMode` 字段持久化到 localStorage（用户切到深度模式后，刷新页面应该仍然是深度）。
- **替代**：用单独 zustand state 而不进 `runtimeSettings` —— 实现没差，但复用 partialize 通路省事。

## Risks / Trade-offs

- **接续提示导致模型重复内容** → 在 system 提示里强调「不要重复已有内容」，并附「直接从上文中断处继续」。无法 100% 避免；MVP 阶段接受。
- **深度模式 token 成本暴涨** → 保护上限（最多 3 轮 / 8000 token）兜底；UI 上模式控件标签可显式提示「深度（成本较高）」让用户有预期。
- **接续中途上游错误** → 落到现有 retry 路径；如果 retry 失败，generator 抛 → 路由把错误以 SSE error 事件转给浏览器；前端按既有错误处理走（设 `status: 'error'`）。
- **token 估算偏差导致超出预算** → 用字符数 / 1.5 粗估；MVP 接受 ±30% 误差，文档化为已知限制。
- **服务端旧客户端 / 旧浏览器** → `mode` 缺省回退到 `think`；兼容性零回归。
- **`finish_reason` 分布不一致** → 不同 provider 在 `tool_calls`、`content_filter` 等情况下的字段差异不在本次范围内；只针对 `'stop'` 与 `'length'` 做行为分支，其他 finish_reason 一律视同 `'stop'`（不接续）。

## Migration Plan

- 全部为新增功能。
- 部署顺序：先发服务端（接受 `mode`、按映射工作、不传 `mode` = `think`），再发前端（默认即 `think`）。任意阶段单边发布都不破坏既有用户。
- 回滚：单 PR 实现，回滚整体回退；旧服务端不识别 `mode` 字段时仍按硬编码 max_tokens 工作（前提是把 `max_tokens: 2048` 暂时保留为默认值）。

## Open Questions

- **接续轮的 `messages` 是否要含完整的对话历史**？当前决定「原 messages + assistant 历史 + 继续提示」，把 user 最初的问题也一起带。如果上下文过大可能会触发上游 token 上限，但这是已有滑窗 / 摘要逻辑要管的事，不在本次。
- **`finish_reason: 'content_filter'` 是否要特殊处理**？MVP 一律视同 `'stop'`；不接续。
- **是否暴露「接续轮数 / 总 token」给前端**？MVP 不暴露；只在内部日志可见。如果将来要做 UI 提示，再走新 spec。
