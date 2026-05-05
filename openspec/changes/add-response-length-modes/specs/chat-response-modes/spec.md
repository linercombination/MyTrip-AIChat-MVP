## ADDED Requirements

### Requirement: 响应模式选项与默认值

系统 SHALL 提供三种响应长度模式：`fast`、`think`、`deep`。每个对话请求 MUST 关联其中一种模式：

- 客户端默认值为 `think`，并持久化用户最近一次选择。
- 服务端在请求体未提供 `mode` 字段时 SHALL 视为 `think`。
- 服务端 SHALL 拒绝识别值不在 `{ fast, think, deep }` 范围内的 `mode`，并使用 `think` 作为兜底（不返回错误）。

#### Scenario: 用户首次启动

- **WHEN** 用户首次启动应用，未做过模式选择
- **THEN** 客户端在主界面显示模式控件当前值为「思考」，发送 `/api/chat` 时 `mode='think'`

#### Scenario: 模式选择被持久化

- **WHEN** 用户把模式切到「快速」并发送一条消息后刷新页面
- **THEN** 模式控件再次显示为「快速」，下一条消息请求体 `mode='fast'`

#### Scenario: 旧客户端兼容

- **WHEN** 客户端发送 `/api/chat` 请求体未携带 `mode` 字段
- **THEN** 服务端按 `think` 模式处理，行为与 `mode='think'` 完全一致

### Requirement: 模式控件 UI

客户端 SHALL 在主界面（`ChatComposer` 内或紧邻其上方/下方）提供一个 segmented 风格的模式选择控件：

- 三档：「快速」「思考」「深度」。
- 当前选中模式有可视化突出。
- 控件不放在 `SettingsDialog`（运行时配置面板）里。

#### Scenario: 切换模式

- **WHEN** 用户点击控件中的「深度」选项
- **THEN** 控件 UI 切换到「深度」选中态，下一条 `/api/chat` 请求体 `mode='deep'`

### Requirement: 模式到上游请求的映射

服务端在调用上游 OpenAI 兼容接口时 SHALL 按 `mode` 应用以下映射：

| 模式    | 上游 `max_tokens` | 追加 system 提示                                | 启用接续 |
| ------- | ----------------- | ----------------------------------------------- | -------- |
| `fast`  | 1024              | 「请把答案压缩在约 800 token 之内，言简意赅。」 | 否       |
| `think` | 2048              | 「请把答案压缩在约 1800 token 之内。」          | 否       |
| `deep`  | 4096（每轮）      | 不追加                                          | 是       |

追加的 system 提示 MUST 添加在客户端发来的 `messages` 数组**末尾**，不修改原 messages 内的任何条目。

#### Scenario: fast 模式映射

- **WHEN** 服务端收到 `mode='fast'` 的 `/api/chat` 请求
- **THEN** 上游请求体 `max_tokens=1024`，且 messages 数组末尾包含一条 `role='system'` 内容含「800 token」字样的消息

#### Scenario: deep 模式映射

- **WHEN** 服务端收到 `mode='deep'` 的 `/api/chat` 请求
- **THEN** 首轮上游请求体 `max_tokens=4096`，messages 数组末尾**不**含「压缩在约 N token 之内」类提示

### Requirement: 深度模式的服务端自动接续

当 `mode === 'deep'` 时，服务端 SHALL：

- 解析每轮上游响应中带 `finish_reason` 的最终 delta；
- 当 `finish_reason === 'length'` 且接续保护上限未命中时，自动发起下一轮上游请求；
- 接续请求的 messages 由「本轮请求的 messages + 一条 `role: 'assistant'` 的历史（内容为本轮已 yield 的全文） + 一条 `role: 'system'`「请基于上文继续，不要重复已有内容」」组成；
- 后续轮的输出无缝继续 yield 给同一条 `/api/chat` SSE 流，浏览器协议层面看到的仍是一条连续流（不感知接续）。

#### Scenario: 命中 length 自动接续

- **WHEN** 深度模式首轮上游返回的最终 delta `finish_reason='length'`，且接续轮数未达上限、累计输出未超上限
- **THEN** 服务端不立即写 `data: [DONE]\n\n`，而是发起轮 2 上游请求；浏览器视角是 SSE 流持续接收新的 `event: message`

#### Scenario: 自然结束不接续

- **WHEN** 深度模式某一轮上游返回的最终 delta `finish_reason='stop'`
- **THEN** 服务端结束 `for await`，正常写出 `data: [DONE]\n\n` 并 `res.end()`

#### Scenario: 非深度模式不接续

- **WHEN** `mode='fast'` 或 `mode='think'`，且某一轮上游返回 `finish_reason='length'`
- **THEN** 服务端**不**触发接续，直接写出 `data: [DONE]\n\n` 收尾，UI 上看到的是被 max_tokens 截断的输出

### Requirement: 接续保护上限

深度模式下，服务端 SHALL 设置以下接续保护上限：

- 最多 3 轮接续（即上游请求总轮数 ≤ 4：首轮 + 3 次接续）。
- 累计输出 token 估算 ≤ 8000（用「已 yield 字符数 / 1.5」做粗估代理）。

命中任一上限后，服务端 SHALL：

- 不再发起下一轮上游请求；
- 在 SSE 流中追加一条 `role='message'` 提示帧，内容含「输出已达接续上限，已自动结束」字样；
- 正常写出 `data: [DONE]\n\n` 并 `res.end()`。

#### Scenario: 命中轮数上限

- **WHEN** 深度模式连续 3 次接续后的第 4 轮（首轮 + 3 接续）仍然 `finish_reason='length'`
- **THEN** 服务端不发起第 5 轮，写出尾标提示后 `[DONE]`

#### Scenario: 命中累计 token 上限

- **WHEN** 深度模式接续过程中，累计已 yield 字符数 / 1.5 ≥ 8000
- **THEN** 服务端在当前轮结束后不再接续，写出尾标提示后 `[DONE]`

### Requirement: 接续期间的错误处理

当接续过程中的某一轮上游请求失败（网络错误、非 2xx、超时），服务端 SHALL：

- 沿用现有 `createOpenAiStream` 的重试逻辑做单轮重试；
- 重试用尽仍失败时，把错误以 SSE `event: error` 帧发给浏览器（与既有错误路径一致），客户端按 `status='error'` 处理；
- 不把已 yield 的内容回滚——浏览器已经显示的字符保留在屏幕上。

#### Scenario: 接续轮上游 5xx

- **WHEN** 深度模式轮 2 上游持续 5xx 直到重试用尽
- **THEN** 服务端发出 `event: error` SSE 帧，浏览器把当前 assistant 消息状态置为 `'error'`，已渲染内容保留
