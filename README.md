# MyTrip-AIChat-MVP

一个面向旅行规划场景的 AI 聊天 MVP，作为MyTrip中的ai对话弹窗MVP展示。项目支持流式回复、Markdown 渲染、重试机制、小模型上下文压缩，三种思考模式选择，可配置 LLM 接入，以及前端本地覆盖运行时配置，适合验证“对话式行程规划”的核心体验。

![77797140442](assets/1777971404420.png)

## 项目结构

- `apps/web`：主聊天前端
- `apps/server`：SSE 流式后端

## 主要能力

- 流式聊天输出
- Markdown、代码块、列表渲染
- 前后端双层重试
- 手动中断生成
- 虚拟列表与不定高消息渲染
- 本地保存运行时模型配置
- 长对话上下文摘要（基于小模型 + 服务端缓存 + 失败回退到滑窗截断）

## 上下文摘要 + 运行时配置

当对话超过设定的 token 预算时，前端会先调用服务端的 `POST /api/summarize` 端点，把更早的历史压缩为一条中文 system 摘要，再拼接「最近 N 条原文 + 当前用户输入」一起发往主对话端点。摘要请求失败或超时时会自动回退到原有的滑窗截断逻辑，主对话流不被打断。

服务端环境变量（`apps/server/.env`）：

- `LLM_API_KEY`、`LLM_BASE_URL`、`LLM_MODEL_ID`：主模型与摘要模型共用同一接入凭证（OpenAI 兼容协议）。
- `LLM_SUMMARY_MODEL_ID`：可选。专用于摘要的小模型 ID；缺省时回落到 `LLM_MODEL_ID`。

前端「运行时配置」面板（右上角设置按钮）仅包含以下四个字段：

- 主模型 ID（`mainModel`）：留空则使用服务端 `LLM_MODEL_ID`。
- 摘要模型 ID（`summaryModel`）：留空则按 `LLM_SUMMARY_MODEL_ID → LLM_MODEL_ID` 优先级回退。
- 上下文 token 预算（`contextBudget`）：默认 2400；超过此预算时触发摘要。必须为正整数。
- 保留近 N 条原文（`keepRecentN`）：默认 6；超预算时这 N 条原文与当前输入一起发送。必须为正整数。

LLM API Key 与 Base URL 不在面板中暴露，统一由服务端 `.env` 提供。

已知限制：

- 摘要缓存仅 in-memory（容量 200，进程重启即清空）。
- 摘要默认以中文输出，英文对话场景可能不够自然。
- 单会话内、相同消息序列与摘要模型 ID 才能命中缓存。

## 响应长度模式

聊天输入框上方提供「快速 / 思考 / 深度」三档切换：

- **快速**：单轮 `max_tokens=1024`，并在请求 messages 末尾追加 system 提示要求模型把答案压缩在约 800 token 之内。适合闲聊、简短问答。
- **思考**（默认）：`max_tokens=2048`，追加「压缩在约 1800 token 之内」提示。日常多步规划用这一档。
- **深度**：单轮 `max_tokens=4096`，**不**追加压缩提示；当上游返回的最终 delta 带 `finish_reason='length'` 时，服务端自动用「已生成内容 + 一条「请基于上文继续」的 system 提示」发起下一轮上游请求，把后续输出无缝拼回同一条 SSE 流。浏览器视角是一条连续回复，不感知接续。

深度模式的接续保护上限：

- 最多 3 轮接续（首轮 + 3 接续，总轮数 ≤ 4）。
- 累计输出 token 估算 ≤ 8000（用「已 yield 字符数 / 1.5」做粗估代理）。

命中任一上限后，服务端会在 SSE 流末尾追加一条「输出已达接续上限，已自动结束」提示，再正常 `[DONE]`。

`POST /api/chat` 请求体新增可选字段 `mode: 'fast' | 'think' | 'deep'`；缺省或非法值统一回退到 `'think'`，与改造前 `max_tokens: 2048` 行为一致，旧客户端零回归。

模式选择不放在「运行时配置」面板里，而是聊天主界面输入框附近的 segmented 控件，跟「这一条问题想要多长」的语义贴合，且模式切换被持久化（刷新页面后保留上次选择）。

## 启动方式

```bash
pnpm install
pnpm dev
```

默认地址：

- 前端：`http://localhost:5173`
- 后端：`http://localhost:3001`

## 提交规范

项目已接入基础工程化提交流程：

- `husky`：管理 Git hooks
- `commitlint`：校验提交信息是否符合 Conventional Commits
- `commitizen + cz-git`：交互式生成提交信息
- `lint-staged`：只检查暂存文件
- `eslint + prettier`：统一代码风格与基础静态检查
- `GitHub Actions`：PR / push 自动校验

常用命令：

```bash
pnpm commit
pnpm lint
pnpm lint:fix
pnpm format
pnpm format:check
```

本地 Hook 说明：

- `pre-commit`：执行 `pnpm lint-staged` 和 `pnpm check:quick`
- `commit-msg`：执行 `commitlint` 校验提交信息

推荐提交示例：

```bash
feat(web): 新增模型设置弹窗
fix(server): 修复流式响应中断问题
docs(readme): 完善项目说明
```

## 环境变量

后端读取 `apps/server/.env`，示例如下：

```bash
PORT=3001
LLM_RUNTIME_MODE=test
LLM_API_KEY=your_api_key
LLM_MODEL_ID=coding-glm-4.7-free
LLM_BASE_URL=https://aihubmix.com/v1
SERPAPI_API_KEY=your_serpapi_key
ALLOWED_ORIGIN=http://localhost:5173
MAX_BODY_SIZE_BYTES=1048576
```

说明：

- `LLM_RUNTIME_MODE` 用于切换运行模式：
  - `develop`：只走本地 mock，不调用真实聊天模型；`POST /api/summarize` 会主动跳过，前端静默回退到滑动窗裁剪
  - `test`：使用开发者在 `apps/server/.env` 中配置的 `LLM_API_KEY`、`LLM_MODEL_ID`、`LLM_BASE_URL`
  - `product`：优先使用用户在前端运行时配置里传入的 `apiKey`、`model`、`baseUrl`；如果用户未填写，则回退到服务端 `.env` 中的开发者配置
- `LLM_API_KEY`、`LLM_MODEL_ID`、`LLM_BASE_URL` 用于接入底层模型
- `LLM_SUMMARY_MODEL_ID` 可选，专用于摘要的小模型 ID；缺省时回落到 `LLM_MODEL_ID`
- `SERPAPI_API_KEY` 预留给后续搜索能力
- 前端右上角的「运行时配置」面板可在浏览器侧覆盖 `mainModel / summaryModel / contextBudget / keepRecentN`；API Key 与 Base URL 不在面板中暴露，统一由服务端 `.env` 提供

## 适用场景

- 旅行规划对话原型
- LLM 流式聊天 Demo
- 前后端联调与重试机制验证
- 虚拟列表和长消息渲染测试

## 安全约束

- 密钥仅保存在 `apps/server/.env`
- 默认只允许 `ALLOWED_ORIGIN` 访问
- 请求体默认限制为 `1MB`
- 后端不会直接暴露内部错误细节

## 后续方向

- 接入搜索与行程工具
- 增强上下文记忆
- 增加更完整的行程生成模板
- 提升消息管理和会话管理能力
