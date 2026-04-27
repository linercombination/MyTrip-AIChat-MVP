# MyTrip v1.0.0

`pnpm` monorepo，当前先落地聊天核心能力：

- `apps/web`：Gemini 风格聊天界面，支持浅色/深色主题
- `apps/server`：Node SSE 服务，负责接收 `POST` 上下文并转发流式响应

## 已实现

- `POST + fetch + ReadableStream + TextDecoder` 的流式消费方案
- 前端指数退避 + 随机抖动重试
- 手动中断与打字机输出
- `react-markdown + remark-gfm + rehype-raw + rehype-sanitize + rehype-highlight`
- 列表与代码块复制按钮
- `react-virtuoso` 虚拟列表与不定高消息渲染

## 启动

1. 安装依赖

```bash
pnpm install
```

2. 启动前后端

```bash
pnpm dev
```

前端默认地址：`http://localhost:5173`  
后端默认地址：`http://localhost:3001`

## Gemini 接入

项目内已提供 [apps/server/.env](E:/openSourceProject/vlist/apps/server/.env) 作为本地默认配置，也保留了 `apps/server/.env.example` 作为模板。默认值如下：

```bash
PORT=3001
GEMINI_API_KEY=your_api_key
GEMINI_MODEL=gemini-2.5-flash
```

未配置 `GEMINI_API_KEY` 时，后端会自动返回 mock 流式响应，便于前端独立联调。

前端右上角新增了“模型设置”按钮：

- 不填写时：后端使用 `apps/server/.env`
- 填写后：浏览器本地保存，并在请求时覆盖默认 `API Key` 和 `model`

## 当前安全约束

- `GEMINI_API_KEY` 和 `GEMINI_MODEL` 仅保存在 `apps/server/.env`
- 服务端默认只允许 `ALLOWED_ORIGIN` 访问
- 请求体默认限制为 `1MB`
- 服务端不会向客户端直接暴露内部报错细节
