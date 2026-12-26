---
name: install-local
description: 升级当前软件版本号并执行 npm run install:local 进行本地全局安装。使用方式：/install-local [可选的版本号]
allowed-tools: Bash(npm *), Bash(teamai *)
---

请按以下步骤升级版本号并执行本地安装：

### 1. 升级版本号

1. 读取 `package.json` 中的当前 `version`（必要时同时检查 `package-lock.json` 的版本字段）。
2. 升级版本号，并同步更新 `package.json` 与 `package-lock.json`，不要创建 git commit 或 tag：
   - 如果 `$ARGUMENTS` 提供了明确的版本号（例如 `/install-local 0.25.0-beta.20261226`），执行：
     ```bash
     npm version "$ARGUMENTS" --no-git-tag-version
     ```
   - 如果未提供版本号，执行：
     ```bash
     npm version prerelease --no-git-tag-version
     ```
     该命令会按 semver 自动递增 prerelease 版本，例如 `0.24.0-beta.20261226` → `0.24.0-beta.20261227`。
3. 确认 `package.json` 与 `package-lock.json` 中的版本字段均已更新，并向用户报告升级前后的版本号。

### 2. 执行本地安装

1. 在项目根目录执行：
   ```bash
   npm run install:local
   ```
   该命令会卸载全局 `teamai-cli`、执行构建与打包，然后全局安装本地生成的 tarball。
2. 等待命令执行完成。如果失败，报告完整错误信息并停止，不要继续后续步骤。
3. 验证安装结果：
   ```bash
   npm ls -g teamai-cli --depth=0
   teamai --version
   ```
   向用户报告实际安装的版本号（`scripts/install-local.mjs` 会用 `<base>-beta.yyyyMMddHH` 时间戳生成安装版本，可能与 `package.json` 升级后的版本号略有不同）。

### 3. 总结

向用户总结：

- 版本号升级结果（升级前 → 升级后）
- `npm run install:local` 的执行结果
- 全局安装的 `teamai-cli` 版本
