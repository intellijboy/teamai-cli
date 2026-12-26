# Proposal

## Why

上一变更移除了 `teamai-*` 默认 workflow 技能后，业务项目工作空间中仍会出现 `teamai` 技能：`teamai pull` / `teamai init` 会把 CLI 内置的 `teamai` 发现技能自动写入工具的 skills 目录（如 `.claude/skills/teamai`、`.opencode/skills/teamai`），团队仓库中的 `skills/common/teamai` 也会与之冲突或被交付。成员希望项目工作空间不再默认出现任何 `teamai` 命名的技能，并清理已有的 `teamai` 技能副本。

## What Changes

- **BREAKING**：`teamai pull`（全量路径与仓库未变化快速路径）、`teamai init`、`teamai recall enable` 等自动部署路径 MUST NOT 再向任何工具安装内置 `teamai` 技能；该规则适用于 workspace 与 user 作用域，以及 `git`、`http`、`self` 模式。
- `teamai` 作为 CLI 保留技能名：团队仓库中 `skills/`（任意命名空间）下的 `teamai` 技能 MUST NOT 再被当作团队技能交付或列出；`teamai push` 继续拒绝该名称。
- 自动清理已有的 `teamai` 技能副本（内置部署与团队交付的）：带 teamai 所有权的文件（包括未编辑的内置 stub、旧版打包文件与团队版本）被删除；成员编辑或新增的文件保留并输出警告；若目录为空则删除。pull、init、recall toggle 与 uninstall 均执行清理；git 跟踪文件、符号链接等沿用现有保护；`.git/info/exclude` 交付记录同步移除已删路径。
- `teamai uninstall` 继续识别并清理 `teamai` 技能，包括团队仓库交付的副本，同时保留成员文件。
- 移除 init 的“内置 teamai 技能已就绪/未部署”提示；`teamai doctor` 不再把内置 `teamai` 技能视为应部署资产或报告其缺失。
- 保留 `skills/teamai/SKILL.md` 作为可手动安装的 skill 源与 `teamai skill get/show` 的按需内容；不删除 `skill-data/` 内容，不改变 `teamai skill get`、`teamai skill list` 等读取契约。
- 不新增配置开关；不改变旧内置技能（`teamai-share-learnings`、`team-wiki-codebase`）的清理逻辑。
- 同步更新英文与中文指南、`skill-data/` 与 CLI 帮助/提示文案，说明 `teamai` 技能不再由 pull/init 自动安装。

## Capabilities

### New Capabilities

- `teamai-skill`: 定义 CLI 内置 `teamai` 技能的交付、保留名、旧副本清理与手动/按需可用性契约，确保项目工作空间与用户环境均不自动安装该技能。

### Modified Capabilities

（无）

## Impact

- 代码：`src/builtin-skills.ts`、`src/cli-skill-names.ts`、`src/pull.ts`、`src/init.ts`、`src/recall-toggle.ts`、`src/doctor-delivery.ts`、`src/resources/skills.ts`、`src/resources/desired.ts`（以及必要的 `uninstall.ts` 清理/记录适配）。
- 文档与运行时指引：`docs/guide/skill.md`、`docs/guide/zh-CN/skill.md`，以及提及 `teamai` 技能自动安装/内置 stub 的相关指南与 `skill-data/` 文案。
- 测试与验证：补充内置 `teamai` 技能不部署、旧副本清理、编辑/成员文件保护、团队保留名忽略、`init`/`pull`/`recall`/`uninstall`/`doctor` 行为测试；在隔离的真实 CLI 环境中验证首次与二次 pull、init、recall 切换、uninstall 与用户级/项目级作用域。
