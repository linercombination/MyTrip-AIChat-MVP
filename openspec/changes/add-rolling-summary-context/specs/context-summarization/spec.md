## ADDED Requirements

### Requirement: 服务端摘要端点

系统 SHALL 在服务端提供 `POST /api/summarize` 端点，用于对一段消息历史生成中文摘要。该端点：

- 接受 JSON 请求体：`{ messages: Array<{role, content}>, model?: string, previousSummary?: string }`。
- 通过 OpenAI 兼容协议调用模型；`model` 优先级为「请求体 > 环境变量 `LLM_SUMMARY_MODEL_ID` > 环境变量 `LLM_MODEL_ID`」；缺失全部三者时返回 400。
- 以非流式方式返回 `{ summary: string, cached: boolean }`。
- 上游调用超时上限 8 秒；超时或上游非 2xx 返回 502，并在响应体附带 `error` 字符串。
- system 提示 MUST 指示模型保留实体、决定、约束与用户偏好，并以中文输出，限定字数不超过 400 字。

#### Scenario: 正常生成摘要

- **WHEN** 客户端 POST 一段非空 `messages`，请求体提供合法 `model`，且上游模型在 8 秒内返回成功
- **THEN** 端点返回 200，响应体 `summary` 为非空字符串，`cached` 为 `false`

#### Scenario: 缺少模型配置

- **WHEN** 请求体未提供 `model`，且环境变量 `LLM_SUMMARY_MODEL_ID` 与 `LLM_MODEL_ID` 均未设置
- **THEN** 端点返回 400，响应体 `error` 说明「missing summary model」

#### Scenario: 上游超时

- **WHEN** 上游模型在 8 秒内未返回任何响应
- **THEN** 端点返回 502，响应体 `error` 说明「summary upstream timeout」

### Requirement: 摘要缓存

系统 SHALL 在服务端对摘要请求做 in-memory 缓存：

- 缓存键 = `sha256(JSON.stringify({messages, previousSummary}) + ':' + resolvedModelId)`。
- 缓存为 LRU，容量 200；进程重启即清空。
- 命中缓存时直接返回缓存值，响应体 `cached` 字段为 `true`。

#### Scenario: 命中缓存

- **WHEN** 同一请求体（`messages`、`previousSummary`、解析后的 `model` 完全相同）被连续两次调用
- **THEN** 第二次响应的 `summary` 与第一次相同，`cached` 为 `true`，且不向上游模型发起请求

#### Scenario: 模型不同导致 miss

- **WHEN** 两次请求的 `messages` 相同但 `model` 不同
- **THEN** 第二次响应 `cached` 为 `false`，且向上游模型发起新请求

### Requirement: 客户端触发摘要

客户端 SHALL 在向 `/api/chat` 发送主对话请求之前，按以下规则决定是否调用 `/api/summarize`：

- 若「全部历史 + 当前用户输入」估算 token 数 ≤ `contextBudget`，不调用摘要端点，直接走原有滑窗截断逻辑。
- 若超出 `contextBudget`，则保留最近 `keepRecentN` 条原文 + 当前用户输入；其余更早的消息（连同上一份摘要，如有）作为 `messages` 调用 `/api/summarize`。

#### Scenario: 历史在预算内

- **WHEN** 全部历史与当前输入合计 token ≤ `contextBudget`
- **THEN** 客户端不调用 `/api/summarize`，发送 `/api/chat` 时使用现有滑窗截断结果

#### Scenario: 历史超预算触发摘要

- **WHEN** 全部历史与当前输入合计 token > `contextBudget`，且 `keepRecentN` 条之外仍有未摘要消息
- **THEN** 客户端先 POST `/api/summarize`，得到摘要后构造最终 `messages`，结构为 `[system 摘要, ...近 N 条原文, 当前用户输入]`

### Requirement: 摘要注入与滚动

客户端构造发送给 `/api/chat` 的 `messages` 时 SHALL：

- 把摘要作为单条 `role: "system"` 消息放在数组首位。
- 在内存中维护「当前会话的最新摘要」，下一次触发摘要时作为 `previousSummary` 传给端点，使新摘要在旧摘要基础上增量更新。
- 摘要消息不进入持久化历史，仅在每次发送时按需注入。

#### Scenario: 摘要随对话推进而更新

- **WHEN** 在一次会话中两次触发摘要，且第二次触发前发生了新的用户/助手消息
- **THEN** 第二次摘要请求的 `previousSummary` 为第一次返回的 `summary`，且第二次返回的 `summary` 内容反映最新对话进展

### Requirement: 摘要失败的客户端回退

当 `/api/summarize` 返回非 2xx、网络错误或超时（客户端侧 10 秒），客户端 SHALL：

- 立即回退到现有滑窗截断逻辑构造 `messages`，继续发送 `/api/chat`，主对话流不被打断。
- 在 UI 上以非阻塞 toast 提示「摘要失败，已使用截断模式」，同一会话中此提示最多展示一次。

#### Scenario: 摘要失败回退

- **WHEN** 客户端调用 `/api/summarize` 返回 502
- **THEN** 客户端不抛错，转而使用滑窗截断结果发送 `/api/chat`，并展示一次 toast 提示
