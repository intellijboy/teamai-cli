# Proposal

## Why

新成员通常直接运行裸 `teamai init`，当前实现会停下来要求输入团队仓库地址；在没有终端（CI、agent 沙箱）时则直接报错退出。团队希望把 onboarding 收敛为零参数：默认指向本团队的 Gitee 仓库，并默认初始化 `claude` 与 `opencode` 两个 AI 工具。

## What Changes

- **BREAKING**：当 `teamai init` 既没有位置参数也没有 `--repo` 时，默认使用 `https://gitee.com/ijboy/dry-martine-harness`，不再弹出仓库输入提示，也不再因缺少仓库而报错。
- 当没有提供 `--agent` 时，默认初始化 `claude` 与 `opencode` 两个工具，并跳过交互式工具选择。
- 显式提供的 repo 或 `--agent` 覆盖对应默认值；只显式提供其中一项时，另一项仍取默认。
- 默认值在非 TTY 环境同样生效，使 `teamai init` 可以非交互完成。
- `--http` 的仓库语义不变；`--self` 或位置参数 `.` 仍指定当前仓库，只有 agent 缺省时取默认工具。
- 同步更新 `teamai init --help` 文案、guide（中英）与 skill-data 中的 onboarding 指引。

## Capabilities

### New Capabilities

- `init-defaults`: 定义 `teamai init` 在缺少 repo 与 agent 参数时的默认选择、显式参数覆盖规则，以及非交互环境下的行为。

### Modified Capabilities

无。现有 spec 未覆盖 `teamai init` 的参数缺省行为。

## Impact

- `src/init.ts`：repo 与 agent 缺省解析、交互分支、self 模式与 HTTP 路径的默认值边界。
- `src/index.ts`：`teamai init` 的 `[repo]`、`--repo`、`--agent` 帮助文本。
- 测试：默认解析的单元测试，以及一次真实 CLI 的端到端验证记录。
- 文档：`docs/guide/` 中英文安装/初始化说明，`skill-data/setup/` 与 `skill-data/core/references/commands.md`。
