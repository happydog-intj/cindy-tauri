# Cindy Tauri

把 [Cindy](https://github.com/makecindy/cindy)（一个 AI 编码助手桌面应用）从 Electron 迁到 Tauri，并配一个自用的最小后端，可以脱离官方服务运行。

- **桌面端**：Tauri 2（Rust）。渲染层直接复用上游 React 代码，原来由 Electron 主进程和 Node sidecar 做的事用 Rust 重写。
- **会话引擎**：`pi-rs/`，Rust 写的 Pi 协议实现，随应用打包。
- **自建后端**：`server/`，axum + SQLite，提供邮箱验证码登录和设备互联中继，部署说明见 [`server/README.md`](server/README.md)。
- **Android**：`frontend/apps/mobile/`，Expo / React Native，构建时写死自建服务端地址，通过设备互联控制桌面端。

## 目录

| 目录 | 内容 |
| --- | --- |
| `src-tauri/` | 桌面端 Rust 代码（IPC、本地数据库、设备互联、登录、浏览器面板等） |
| `pi-rs/` | 会话引擎 |
| `server/` | 自用后端，含 e2e 测试 |
| `frontend/` | 上游渲染层和共享包（来自上游提交 `628f3217`，本地改动见 [`docs/UPSTREAM.md`](docs/UPSTREAM.md)） |
| `scripts/` | 构建、同步、冒烟和发布脚本 |
| `docs/` | 上游同步记录、pi-rs 能力差距清单 |

## 快速开始

```sh
# 桌面端（需要 Rust、Node、pnpm）
npm install
node scripts/build-pi-rs.mjs
npx tauri build --bundles app --config '{"bundle":{"createUpdaterArtifacts":false}}'

# 连自建服务端启动
open -n "src-tauri/target/release/bundle/macos/Cindy Tauri.app" --env CINDY_SERVER_URL=https://your.host

# 后端
cargo test --manifest-path server/Cargo.toml
```

Android 打包、APK 分发、Telegram 验证码推送见 [`server/README.md`](server/README.md)。重新构建 pi-rs 后需要重启应用。

## 优点

- **体积小，启动快**：沿用系统 WebView，不带 Chromium。macOS 安装包约 48MB。
- **可以自托管**：登录和设备互联走你自己的服务器。后端只有约 44KB 源码，能通读。验证码走 Telegram 推送，不需要邮件服务。
- **渲染层与上游同源**：界面和交互基本一致，本地改动都记在 [`docs/UPSTREAM.md`](docs/UPSTREAM.md)，同步脚本能带回。
- **有行为对照测试**：本地数据库、设置、设备互联协议等用上游 JS 实现生成黄金数据，Rust 侧逐项比对，减少迁移时悄悄改了行为的风险。
- **手机能控制桌面端**：Android 端经设备互联查看桌面会话、收发消息。
- **后端有端到端测试**：覆盖登录、令牌轮换、验证码规则、中继路由和账号隔离。

## 缺点和限制

- **维护成本高**：主进程用 Rust 重写，上游每次改 IPC 通道或本地数据库结构，都要手动跟着改。上游代码同步时，本地改动会被覆盖，要手动带回。
- **功能不全**：未实现的通道会返回 `NOT_IMPLEMENTED`，截图、录屏、远程桌面不移植，Git 上下文、机器人群、语音输入、共享任务等也缺。日志里大量出现这类提示。
- **模型支持有限**：pi-rs 只实现了 Anthropic 和 OpenAI 兼容协议，`openai-responses`、`google-generative-ai` 会报 `Unsupported api`。后端不含模型网关，模型接入要自己配。
- **后端是最小实现**：只有邮箱登录和设备列表、WebSocket 中继。没有会话云同步，没有 `/api/device-link/relay/*`，所以手机端不能通过 Cindy 传文件，也装不了 APK。未使用的验证码重启即丢，每个邮箱只存最新一个。
- **后端自己不做 TLS**：必须放在 Caddy 或 nginx 后面，客户端只接受 https 地址。
- **Android 包仅供自用**：用调试签名和占位许可证文件，服务端地址写死在包里，换服务器要重新打包。约 55MB，其中 onnxruntime（说话人过滤）约 12MB，内嵌的文档预览引擎约 14MB（压缩前）。
- **没有自动更新**：发布时本机没有更新器私钥，签不了 `.sig` 和 `latest.json`，已安装的版本要手动下载新版。macOS 包未签名，首次打开要到"系统设置 → 隐私与安全性"点"仍要打开"。
- **主要在 macOS 上验证**：Windows 和 Linux 的构建配置存在，但没有实际跑过。

## 安全提示

- Telegram bot token、下载密码这类机密只放在服务器的环境文件和 Caddy 配置里，不进仓库、不写日志。
- 登录白名单（`CINDY_SERVER_ALLOWED_EMAILS`）是后端唯一的准入控制，必须设置。
- Android 下载页用 HTTP Basic 保护。密码简单就只防随手访问，别当成严格的访问控制。

## 上游

渲染层来自 <https://github.com/makecindy/cindy>。基线提交、本地改动和同步步骤见 [`docs/UPSTREAM.md`](docs/UPSTREAM.md)，待办见 [`TODO.md`](TODO.md)。
