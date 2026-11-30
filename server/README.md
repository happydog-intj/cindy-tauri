# cindy-server

自用的最小 Cindy 后端：邮箱验证码登录加设备互联中继，SQLite 存储。不含模型网关，也不做会话历史云同步。

## 运行

```sh
cargo build --release --manifest-path server/Cargo.toml
CINDY_SERVER_ALLOWED_EMAILS=you@example.com \
CINDY_SERVER_ADDR=127.0.0.1:8787 \
CINDY_SERVER_DB=./cindy-server.db \
  server/target/release/cindy-server
```

| 环境变量 | 说明 |
| --- | --- |
| `CINDY_SERVER_ALLOWED_EMAILS` | **必填**。逗号分隔的允许登录邮箱，不在名单里的邮箱拿不到验证码。 |
| `CINDY_SERVER_ADDR` | 监听地址，默认 `127.0.0.1:8787`。 |
| `CINDY_SERVER_DB` | SQLite 文件，默认 `./cindy-server.db`。 |
| `CINDY_SERVER_TELEGRAM_TOKEN` | 可选。Telegram bot 的 token，用来推送登录验证码。 |
| `CINDY_SERVER_TELEGRAM_CHAT_ID` | 可选。接收验证码的 Telegram 聊天 ID。与上一项必须同时设置才启用。 |

## 登录与验证码

服务端不发邮件。客户端请求验证码后，服务端生成 6 位验证码（10 分钟有效，同一邮箱 30 秒内只能请求一次，错 5 次作废，每个邮箱只保留最新一个码，重启服务会丢失未使用的码），再按下面两种方式之一交给你。

- 配置了 Telegram：验证码只推送到你的 Telegram，不写日志。
- 未配置，或推送失败：验证码打印在服务端 stderr（`[cindy-server] 登录验证码 <邮箱>: <验证码>`），用 `journalctl -u cindy-server` 查看。推送失败不会让登录卡住。

登录接口接受 `clientType` 为 `desktop` 和 `mobile`，不接受 `web`。

## 配置 Telegram 推送

1. 在 Telegram 里找 `@BotFather`，发 `/newbot`，按提示建 bot，拿到 token（形如 `123456789:AAH...`）。
2. 打开你的 bot，点 Start 并发一条任意消息。bot 不能先给你发消息。
3. 访问 `https://api.telegram.org/bot<token>/getUpdates`，在返回的 JSON 里找 `"chat":{"id":数字}`，这个数字就是 chat id。
4. 把两个值写进环境变量并重启服务。

token 等同于 bot 的密码，不要写进代码、仓库或日志，只放在权限为 600 的环境文件里。token 泄露后在 BotFather 里发 `/revoke` 换新的，再更新环境文件并重启服务。

服务端启动时会检查这两个值的格式，token 只允许字母、数字和 `:`、`_`、`-`，chat id 只允许数字（群组为负数），格式不对就当作未配置。发送用 Rust 内置的 HTTPS 客户端，错误信息里不带 token。

## 部署示例（systemd + Caddy）

假设二进制在 `/usr/local/bin/cindy-server`。先建环境文件，权限只给 root：

```sh
sudo install -m 600 -o root -g root /dev/null /etc/cindy-server.env
sudo tee /etc/cindy-server.env >/dev/null <<'ENV'
CINDY_SERVER_ALLOWED_EMAILS=you@example.com
CINDY_SERVER_ADDR=127.0.0.1:8787
CINDY_SERVER_DB=/var/lib/cindy-server/cindy-server.db
CINDY_SERVER_TELEGRAM_TOKEN=<bot token>
CINDY_SERVER_TELEGRAM_CHAT_ID=<chat id>
ENV
```

systemd 在启动服务前以 root 身份读取 `EnvironmentFile`，所以服务用户不需要读权限。单元文件示例（服务用户 `cindy`，数据库目录 `/var/lib/cindy-server` 需提前建好并归该用户所有）：

```ini
[Unit]
Description=cindy-server
After=network.target

[Service]
User=cindy
EnvironmentFile=/etc/cindy-server.env
ExecStart=/usr/local/bin/cindy-server
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/cindy-server
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

改完环境文件或单元后执行 `sudo systemctl daemon-reload && sudo systemctl restart cindy-server`。重启会丢失尚未使用的验证码。

Caddy 反代（自动签发 HTTPS 证书，WebSocket 无需额外配置）：

```
your.host {
    reverse_proxy 127.0.0.1:8787
}
```

没有域名时可以用 `<IP 中划线形式>.sslip.io`，例如 IP 为 `1.2.3.4` 时写 `1-2-3-4.sslip.io`。

## 公网使用

服务端只讲 HTTP/WebSocket，**不做 TLS**。客户端只接受 `https://` 地址，或回环地址的 `http://`。要让手机或另一台电脑访问，放在 Caddy、nginx 等反向代理后面，由它提供 HTTPS，并转发 WebSocket（`/api/device-link/ws`）。

## 客户端配置

任选其一，环境变量优先：

- 环境变量 `CINDY_SERVER_URL=https://your.host`
- 数据目录下 `server.json`：`{"url": "https://your.host"}`（macOS 数据目录是 `~/Library/Application Support/com.cindy.tauri/`）

配置后登录和设备互联都走这个地址；模型网关仍指向官方地址（本服务不提供）。地址不合法时客户端只记日志并回到官方地址。改完需要重启应用。

移动端（Android）把地址写死在构建里，用构建期变量 `EXPO_PUBLIC_CINDY_SERVER_URL`（只接受 https）：

```sh
cd frontend/apps/mobile/android
EXPO_PUBLIC_CINDY_AUTH_REGION=global EXPO_PUBLIC_CINDY_SERVER_URL=https://your.host \
  ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a \
  -Pexpo.useLegacyPackaging=true -Pandroid.enableBundleCompression=true
```

后两个参数让原生库和 JS bundle 在 APK 里压缩存放，APK 从约 122MB 降到约 55MB。模拟器上冷启动时间没有可测出的差别（约 1.3 秒），代价是安装后占用的存储略多。“识别我的声音”用的 onnxruntime 约占 12MB（压缩后），文档预览和公式引擎以字符串形式内嵌在 bundle 里约占 14MB（压缩前），要再缩小只能砍这两块功能。

对上游移动端源码的改动记在 `docs/UPSTREAM.md`。

### APK 分发

打包后用 `scripts/publish-apk.sh` 把 APK 传到 VM，手机打开 `https://your.host/app/` 即可下载。这个路径由 Caddy 用 HTTP Basic 保护，用户名 `cindy`，其余路径仍转给服务端。首次配置需要在 VM 上建 `/var/www/cindy-app/` 并加 Caddy 片段（密码用 `caddy hash-password` 生成哈希，明文不要写进仓库）：

```
your.host {
    handle_path /app/* {
        basic_auth {
            cindy <caddy hash-password 生成的哈希>
        }
        root * /var/www/cindy-app
        file_server
    }
    handle {
        reverse_proxy 127.0.0.1:8787
    }
}
```

APK 里写死了服务端地址，不含账号信息，但密码仍要保管好。

## 接口

- `GET /api/auth/providers`、`POST /api/auth/discovery`、`POST /api/auth/sso/discovery`
- `POST /api/auth/email/request-code`、`POST /api/auth/email/verify-code`
- `POST /api/auth/refresh`（刷新令牌一次性，轮换后旧的失效）、`POST /api/auth/logout`
- `GET /api/me`（当前登录用户和会员信息，移动端依赖）
- `GET /api/device-link/devices`、`GET /api/device-link/ws`（WebSocket 中继）

## 测试

```sh
cargo test --manifest-path server/Cargo.toml          # 登录、轮换、验证码规则、中继路由、账号隔离
node scripts/server-e2e.mjs                           # 用上游 DeviceLinkClient 走真实进程
# 客户端完整 device-link e2e（建链、可靠传输、撤销）对着本服务跑：
CINDY_SERVER_BIN=$PWD/server/target/debug/cindy-server cargo test --release --offline device_link::e2e   # 在 src-tauri 下
```
