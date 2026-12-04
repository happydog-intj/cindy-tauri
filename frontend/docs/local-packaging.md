# 本地打包桌面端（macOS arm64）与常见问题

本文记录从 fork / 浅克隆的仓库里本地打出可运行 `.app` 的步骤，以及实际踩过的坑。
目标是自用或联调验证，不是发布。发布流程以 `apps/desktop/scripts/package-desktop.mjs`
文件头注释为准。

环境：macOS arm64、Node 22.x、pnpm 10.33.2、约 16 GB 内存、剩余磁盘 ≥ 10 GB。

## 最短路径

```bash
# 0. 必须先装 git-lfs，再 clone；否则 checkout 阶段会失败（见问题 1）
brew install git-lfs && git lfs install
git clone https://github.com/<owner>/cindy-tauri.git && cd cindy-tauri/frontend

# 1. 依赖。用 corepack 固定 package.json 里 packageManager 声明的版本（见问题 2）
corepack pnpm@10.33.2 install --frozen-lockfile

# 2. 类型检查（可选，但改了代码建议跑；见问题 3）
corepack pnpm@10.33.2 --filter desktop run typecheck

# 3. 只做 Forge 打包（不签名、不发布）
cd apps/desktop
corepack pnpm@10.33.2 run package -- --platform=darwin --arch=arm64
# 产物：apps/desktop/out/Cindy-darwin-arm64/Cindy.app
```

首次 `install` 约 2 分钟（含 agent 二进制下载），打包约 4 到 5 分钟。

## 启动打包产物

打包产物的 bundle id 是 `com.xd.cindy`，与已安装的正式版相同，
默认会共用用户数据目录。验证时用独立目录，避免读写真实会话数据：

```bash
xattr -cr out/Cindy-darwin-arm64/Cindy.app      # 去掉隔离属性，产物是 ad-hoc 签名
open -n out/Cindy-darwin-arm64/Cindy.app --args --user-data-dir=/tmp/cindy-test-profile
```

独立目录是全新环境，需要重新登录。版本号是占位的 `0.0.0`，不参与热更新。

## 问题与处理

### 1. 浅克隆时 `git-lfs: command not found`，工作区一片 `D`

现象：`git clone --depth 1` 报 `git-lfs filter-process: git-lfs: command not found`，
`git status` 里 `sqlite-vec/*/vec0.*` 显示已删除，其余文件也可能没检出。

处理：先安装 git-lfs 再 clone。已经 clone 的仓库可以跳过 LFS 过滤器补检出：

```bash
git -c filter.lfs.smudge= -c filter.lfs.process= -c filter.lfs.required=false checkout -- .
```

### 2. `pnpm` 报 `Cannot find module .../corepack/.../pnpm/12.x/bin/pnpm.cjs`

原因：全局 corepack 解析到了不存在或不兼容的 pnpm 版本。项目要求 pnpm 10.x（`>=10.7 <11`），
`package.json` 的 `packageManager` 固定为 10.33.2。

处理：显式指定版本，`corepack pnpm@10.33.2 <命令>`。Homebrew 安装的 Node 默认不在
非交互 shell 的 PATH 里，必要时先 `export PATH=/opt/homebrew/bin:$PATH`。

### 3. `tsc --noEmit` 以 SIGABRT 退出（堆内存不足）

原因：直接运行 `tsc` 用的是 Node 默认堆上限。

处理：使用 `pnpm run typecheck`，脚本带 `--max-old-space-size=12288`。机器内存少于 16 GB
时可能仍然不够。全量检查耗时约 4 分钟，建议后台运行并把输出写到文件。

### 4. `sqlite-vec` 的 `vec0.dylib` 是 LFS 指针文件

现象：`git lfs pull` 报 `Object does not exist on the server: [404]`（fork 通常没有推送
LFS 对象），`native/sqlite-vec/*/vec0.*` 只有几行 `version https://git-lfs...` 文本。
打包时 `afterCopy` 会把指针文件当成二进制拷进去，运行时向量检索不可用。

处理：从上游仓库的 LFS 或已安装的正式版取同架构二进制覆盖：

```bash
cp /Applications/Cindy.app/Contents/Resources/app.asar.unpacked/native/sqlite-vec/darwin-arm64/vec0.dylib \
   apps/desktop/native/sqlite-vec/darwin-arm64/vec0.dylib
```

这个文件是二进制，不要提交，除非你的 fork 已启用 LFS 存储。

### 5. `postPackage` 报 `third-party notice missing: docs/legal/notices/desktop-macos.txt`

原因：桌面端的第三方许可声明是生成物，不在仓库里；postPackage 钩子要求
`desktop-macos.txt` 和 `desktop-macos-restricted.txt` 存在。

`pnpm licenses:generate` 目前在本仓库里也跑不通，因为根 `package.json` 的
`pnpm.supportedArchitectures` 写的是 `["current"]`，而生成脚本明确拒绝 `current`
（要求显式列出平台，避免产物依赖生成机器）。

本地验证用的处理：放占位文件让钩子通过。

```bash
printf 'Local build placeholder.\n' | tee docs/legal/notices/desktop-macos.txt \
  > docs/legal/notices/desktop-macos-restricted.txt
```

占位文件不是真实的许可声明，**不要提交，也不要用于对外分发的包**。对外分发前要把
`supportedArchitectures` 改成显式列表后运行 `pnpm licenses:generate`。

### 6. 完整流水线 `package-desktop.mjs` 在 `db:validate` 失败

现象：`fatal: Needed a single revision`，报 `git rev-parse --verify <sha>^{commit} failed`。

原因：迁移冻结校验读取 `apps/desktop/drizzle/migration-baseline.json` 里的
`sourceCommit`，需要该提交存在于本地仓库。浅克隆没有它；即使 `git fetch --unshallow`，
fork 的历史里也可能不含这个提交（它来自上游仓库）。

处理：

- 从上游完整克隆，或在 fork 里把上游加为 remote 后 `git fetch upstream`，保证该提交可达。
- 只做本地验证时，用上面的 `pnpm run package`（Forge 打包）。它不经过
  `package-desktop.mjs`，因此**也不会执行** `db:validate`、packaged smoke test、
  DMG 制作和签名。需要这些时必须用 `node scripts/package-desktop.mjs`，并先解决本问题。

## 其他注意

- 不要在正在使用的 Cindy 应用内重启或覆盖它自己的 `.app`。打包产物在 `out/` 下，与
  `/Applications` 里的应用互不影响。
- `out/`、`release/` 是构建产物，不要提交。
- 改动 `forge.config.ts` 或打包脚本后，先删除 `out/Cindy-darwin-arm64` 再重新打包，
  避免旧产物残留。
