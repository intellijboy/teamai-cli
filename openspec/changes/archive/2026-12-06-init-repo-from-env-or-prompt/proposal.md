# Proposal

## Why

`teamai init` 在未传仓库参数时硬编码使用 `https://gitee.com/ijboy/dry-martine-harness`。这是某一个团队的仓库，不属于该团队的人裸跑 init 会被静默带到错误的仓库。仓库地址应由运行环境（`TEAMAI_REPO_URL`）或成员本人提供，而不是写死在代码里。

## What Changes

- 未传位置参数 `[repo]` 且未传 `--repo` 时，init 优先读取环境变量 `TEAMAI_REPO_URL` 作为团队仓库。
- `TEAMAI_REPO_URL` 缺失或为空白时：
  - 交互式终端：在控制台提示成员输入配置仓库 URL，并等待输入；输入为空则重新提示。
  - 非交互环境（无 TTY，或设置了 `CI`、`TEAMAI_NONINTERACTIVE`）：**BREAKING** 报错退出，提示成员设置 `TEAMAI_REPO_URL` 或传 `--repo <repo>`，不再静默使用内置仓库。
- 显式提供的仓库（位置参数或 `--repo`）优先于 `TEAMAI_REPO_URL`；三者同时存在时仍按显式值执行。
- 删除内置默认仓库常量 `DEFAULT_INIT_REPO` 及其对应帮助文本，`teamai init --help` 改为说明 `TEAMAI_REPO_URL` 与交互提示。
- 同步更新英文与中文指南、`skill-data/` 中引用该内置默认地址的说明。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `init-defaults`: “缺省团队仓库” requirement 从“硬编码内置仓库、无终端也继续”改为“环境变量优先、缺失时交互提示、非交互报错”；帮助文本与显式参数优先的语义随之更新。

## Impact

- `src/init.ts`：`DEFAULT_INIT_REPO`、`initRepoOrDefault`（改为异步并接入提示）、init 主流程 Step 1。
- `src/index.ts`：`init` 命令的 `[repo]` 与 `--repo` 帮助文本。
- `src/__tests__/init-defaults.test.ts`：默认仓库相关用例改为覆盖环境变量、提示与报错分支。
- `docs/guide/getting-started.md`、`docs/guide/zh-CN/getting-started.md`、`docs/guide/member-guide.md`、`docs/guide/zh-CN/member-guide.md`、`skill-data/setup/SKILL.md`、`skill-data/setup/references/join-member.md`、`skill-data/core/references/commands.md`。
