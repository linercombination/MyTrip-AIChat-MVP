## ADDED Requirements

### Requirement: 配置面板入口与字段

客户端 SHALL 提供一个统一的「运行时配置面板」UI 组件，从应用主界面可访问。该面板 SHALL 包含且仅包含以下可编辑字段：

- `mainModel`：主对话模型 ID，字符串，可空。
- `summaryModel`：摘要模型 ID，字符串，可空。
- `contextBudget`：上下文 token 预算，整数，单位 tokens。
- `keepRecentN`：超预算时保留的最近原文条数，正整数。

字段为空字符串时表示「使用服务端默认」（即由服务端环境变量决定）。

#### Scenario: 打开面板

- **WHEN** 用户点击主界面上的「设置」入口
- **THEN** 面板展开并显示当前生效的四个字段值，未配置字段显示对应默认值的占位符

#### Scenario: 字段范围之外的输入被拒绝

- **WHEN** 用户在 `contextBudget` 输入非正整数，或在 `keepRecentN` 输入 0 / 负数
- **THEN** 面板阻止保存，并在该字段下展示错误提示

### Requirement: 默认值

当用户未在面板中显式设置某字段时，系统 SHALL 使用以下默认值：

- `mainModel`：空字符串（请求 `/api/chat` 时不带 `model`，服务端使用 `LLM_MODEL_ID`）。
- `summaryModel`：空字符串（请求 `/api/summarize` 时不带 `model`，服务端按优先级回退）。
- `contextBudget`：2400。
- `keepRecentN`：6。

#### Scenario: 普通用户首次启动

- **WHEN** 用户首次启动应用且 localStorage 中无 `runtimeSettings`
- **THEN** 配置面板显示上述默认值，发送对话时使用默认行为

### Requirement: 持久化与即时生效

保存后的配置 SHALL 写入 localStorage（沿用现有 `runtimeSettings` 通路），并在保存后的下一次发送对话请求时立即生效，无需刷新页面。

#### Scenario: 修改主模型立即生效

- **WHEN** 用户在面板中把 `mainModel` 改为 `gpt-4o`，保存，然后发送下一条消息
- **THEN** 浏览器对 `/api/chat` 的请求体中 `model` 字段为 `gpt-4o`

#### Scenario: 刷新页面后配置仍在

- **WHEN** 用户保存配置后刷新页面
- **THEN** 面板再次打开时显示用户保存的值，对话请求继续使用该配置

### Requirement: 配置作为对话与摘要的输入

客户端在构造对话与摘要请求时 SHALL 使用 `runtimeSettings` 的当前值：

- `/api/chat` 请求体：当 `mainModel` 非空时携带 `model: mainModel`，否则不携带该字段。
- `/api/summarize` 请求体：当 `summaryModel` 非空时携带 `model: summaryModel`，否则不携带该字段。
- 上下文构造：使用 `contextBudget` 作为 token 预算阈值与触发阈值，使用 `keepRecentN` 作为超预算时保留的最近原文条数。

#### Scenario: 摘要模型字段为空

- **WHEN** `summaryModel` 为空字符串且触发摘要
- **THEN** `/api/summarize` 请求体不包含 `model` 字段，服务端按 `LLM_SUMMARY_MODEL_ID` → `LLM_MODEL_ID` 优先级解析
