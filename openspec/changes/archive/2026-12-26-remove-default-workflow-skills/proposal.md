# Proposal

## Why

业务项目执行 `teamai pull` 后，会在各工具的 skills 目录（如 `.claude/skills/`、`.opencode/skills/`）里自动出现 `teamai-import-from-mr`、`teamai-new-scorer`、`teamai-promote-learning`、`teamai-session-to-task`、`teamai-sessions-to-tasks`、`teamai-share-session` 等 `teamai-*` 技能。这是 `deployWorkflowSkills` 为 `invoke: allow | ask` 的 teamai 默认 workflow 生成的入口技能，但业务项目不希望引入这些 teamai 命名空间的技能。需求不是新增一个禁用开关，而是直接从默认行为上移除 teamai 默认 workflow 的生成技能，同时保留团队自定义 workflow 的 skill 发现机制。

## What Changes

- `teamai pull`（含快速路径）与 `recall-toggle` 触发的 workflow skill 部署，不再为最终技能名以 `teamai-` 开头的 workflow 生成 skill。这覆盖 teamai 默认 workflow，以及团队以默认 workflow 同名覆盖且未设置 alias 的情形。
- 团队自定义 workflow（名称或 alias 不产生 `teamai-` 前缀的技能名）继续按现有规则生成 `workflow-<alias|name>` 技能；`invoke: allow | ask` 才生成、`deny` 不生成、share 被 withhold 时过滤等现有规则不变。
- **BREAKING**：默认 workflow 不再提供 `teamai-*` 技能入口，agent 会话需通过 `teamai list workflows`、`teamai workflow start --describe <name> --driver skill` 或既有 CLI 入口（如 `teamai score`、MR hint）接触这些 workflow。
- 业务项目中已有的 `teamai-*` 生成技能：pull 沿用现有 prune 与 `teamai-generated` 标记机制，自动删除未被编辑的生成技能；被手工编辑过的保留并给出警告；无生成标记的同名技能不触碰。`.git/info/exclude` 中对应的交付记录随本次 pull 更新移除。
- `teamai uninstall` 继续识别并清理带生成标记的 `teamai-*` 技能。
- 保留所有默认 workflow 定义、`invoke` 语义、命令行入口、手动运行与团队覆盖能力，不改变 workflow 的调度与执行行为。
- 同步更新描述 workflow skill 生成的对应用户文档、`skill-data/` 说明、CLI 帮助与 agent 提示文案，不再宣称默认 workflow 会生成 `teamai-*` skill。

## Capabilities

### New Capabilities

- `workflow-skills`: pull 为可发起的 workflow 在工具 skills 目录生成/更新/清理入口技能的契约，包含不再生成 `teamai-*` 技能、团队 workflow 仍生成 `workflow-*` 技能、旧技能清理与编辑保护等要求。

### Modified Capabilities

（无）

## Impact

- 代码：`src/workflow/discovery/workflow-skills.ts`（含默认 workflow 技能的抑制与清理）；`src/index.ts`、`src/score-commands.ts`（引用 `/teamai-*` 技能名的帮助/提示文案）；`src/recall-toggle.ts` 与 `src/uninstall.ts` 沿用现有调用与清理路径，预期行为随之变化但接口不变。
- 文档与运行时指引：`docs/guide/workflow.md` 与 `docs/guide/zh-CN/workflow.md` 的 Workflow skills 与默认工作流表格；`docs/guide/knowledge.md`、`scorers.md`、`benchmarks.md`、`sharing.md` 及对应 `zh-CN` 页中提及 `teamai-*` 技能的段落；`skill-data/workflow/SKILL.md`、`skill-data/core/references/commands.md`（若由命令帮助生成则通过 `node scripts/check-docs.mjs --write` 同步）。
- 验证：单元测试（`src/__tests__/`）覆盖生成抑制、旧技能 prune、编辑保护与团队 `workflow-*` 技能保留；真实 CLI 在 verify world 中验证首次 pull、二次 pull 与 uninstall。
