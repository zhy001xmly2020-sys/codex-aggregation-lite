# Codex Aggregation Lite

一个本地、自托管、供应商无关的模型聚合网关。它不依赖 RelayTruth、中心 API、用户账户或计费系统；用户只需要提供自己的第三方模型资源和 API key。

[![CI](https://github.com/zhy001xmly2020-sys/codex-aggregation-lite/actions/workflows/ci.yml/badge.svg)](https://github.com/zhy001xmly2020-sys/codex-aggregation-lite/actions/workflows/ci.yml)

当前版本：`v0.1.0`。项目许可证：MIT，详见 [LICENSE](./LICENSE)。

![本地管理界面](./docs/management-ui.png)

## 当前能力

- OpenAI-compatible `/v1/chat/completions`
- OpenAI-compatible `/v1/responses`
- `openai-chat`、`openai-responses`、`anthropic` 三种适配模式
- `provider/model` 模型命名空间，避免同名模型冲突
- 本地 `providers.json` 原子持久化
- API key 只从环境变量读取
- 可选的网关和管理界面鉴权
- 上游超时、错误脱敏和本地 JSONL 请求日志
- 极简 Web 管理界面：添加资源、模型映射、查看状态和删除资源

## 开发

```powershell
cd D:\Codex-Aggregation-Lite
npm install
$env:DEMO_API_KEY='your-provider-key'
npm run dev
```

打开 `http://127.0.0.1:8787`。在界面中添加资源时，将 API key 环境变量填写为 `DEMO_API_KEY`。

逐字段配置说明见 [使用说明.md](./使用说明.md)。

资源配置示例：

```text
资源 ID: demo
协议: OpenAI Chat Completions
Base URL: https://provider.example/v1
API Key 环境变量: DEMO_API_KEY
模型映射:
gpt-5.5 = demo/gpt-5.5
```

聚合后的客户端地址为：

```text
http://127.0.0.1:8787/v1
```

模型名使用 `demo/gpt-5.5`。

## 生产化边界

当前版本是可运行的本地 MVP。正式对外部署前，还需要增加密钥管理器、反向代理 TLS、用户认证、审计保留策略、供应商健康检查、熔断、流式协议逐事件转换、工具调用和图片协议的独立适配测试。

项目不会实现第三方账号自动化、验证码绕过、ChatGPT 登录旁路或凭据收集。供应商必须由使用者自行授权并通过环境变量提供 API key。

贡献代码请参阅 [CONTRIBUTING.md](./CONTRIBUTING.md)，版本变更见 [CHANGELOG.md](./CHANGELOG.md)。
