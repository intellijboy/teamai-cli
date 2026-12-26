# workflow-skills Specification

## Purpose

定义 `teamai pull` 为可发起的 workflow 在已启用 AI 工具的 skills 目录生成、更新与清理入口技能的契约，覆盖技能命名、suppress `teamai-*` 技能、团队 workflow 技能保留、旧技能清理与编辑保护。

## Requirements

### Requirement: 不生成以 teamai- 开头的 workflow skill

`teamai pull`（含仓库未变化快速路径）以及 recall 开关触发的重新部署 MUST NOT 为最终技能名以 `teamai-` 开头的 workflow 生成 skill。该规则适用于 teamai 默认 workflow，也适用于团队以同名覆盖默认 workflow 且未设置其他别名、最终技能名仍为 `teamai-<name>` 的情形。

#### Scenario: 默认 ask workflow 不生成技能
- **WHEN** 业务项目启用 Claude Code 等工具并执行 `teamai pull`，且 teamai 默认 workflow（如 `teamai-share-session`、`teamai-import-from-mr`）为 `invoke: ask` 且未被团队替换
- **THEN** 工具 skills 目录中不出现 `teamai-share-session`、`teamai-import-from-mr` 等以 `teamai-` 开头的技能，`.git/info/exclude` 也不记录它们

#### Scenario: recall 切换仍不生成默认 workflow 技能
- **WHEN** 成员在业务项目执行 `teamai recall enable` 或 `teamai recall disable`，触发 workflow skill 重新部署
- **THEN** 部署后仍不存在 `teamai-share-learnings` 等 `teamai-*` 默认 workflow 技能

#### Scenario: 团队同名覆盖且无别名也不生成
- **WHEN** 团队仓库包含 `workflows/teamai-share-session.yaml` 且未设置 `alias`，`invoke` 为 `ask`
- **THEN** pull 不为它生成 `teamai-share-session` 技能

### Requirement: 团队自定义 workflow 继续生成 workflow-* 技能

最终技能名不以 `teamai-` 开头的团队 workflow，在 `invoke` 为 `allow` 或 `ask` 时 MUST 继续生成 `workflow-<alias|name>` 技能，并保持现有命名、预批准、`deny` 过滤与 share withhold 规则不变。

#### Scenario: 团队 workflow 无别名
- **WHEN** 团队有 `workflows/release-notes.yaml`，`invoke: allow`，无 `alias`
- **THEN** pull 在已启用工具的 skills 目录生成 `workflow-release-notes` 技能

#### Scenario: 团队 workflow 带别名
- **WHEN** 团队 workflow `session-change` 设置 `alias: session-fix` 且 `invoke: ask`
- **THEN** pull 生成 `workflow-session-fix` 技能，技能名与 frontmatter 均使用该名称

#### Scenario: 团队覆盖默认 workflow 并设置别名
- **WHEN** 团队 `workflows/teamai-share-session.yaml` 设置 `alias: wrap-up`
- **THEN** pull 生成 `workflow-wrap-up` 技能，而不是 `teamai-share-session`

#### Scenario: deny workflow 不生成技能
- **WHEN** 团队 workflow 为 `invoke: deny`
- **THEN** pull 不生成对应 workflow skill

### Requirement: pull 清理已有的 teamai-* 生成技能

pull 完成部署后 MUST 删除工具 skills 目录中不再生成、带 `teamai-generated` 标记且未被编辑的 `teamai-*` 技能，并从 `.git/info/exclude` 的交付记录中移除对应路径。被手工编辑过的生成技能 MUST 保留并输出警告；没有生成标记的同名技能 MUST NOT 被修改或删除。

#### Scenario: 未编辑的旧技能被自动清理
- **WHEN** 业务项目已存在带生成标记且未编辑的 `.claude/skills/teamai-share-session/SKILL.md`，随后执行 `teamai pull`
- **THEN** 该技能目录被删除，`.git/info/exclude` 不再列出它

#### Scenario: 编辑过的旧技能保留并告警
- **WHEN** 成员修改过 `.claude/skills/teamai-import-from-mr/SKILL.md`，随后执行 `teamai pull`
- **THEN** pull 保留该技能文件并输出一条警告，说明它已被编辑且不再更新/清理

#### Scenario: 同名非生成技能不受影响
- **WHEN** skills 目录存在名为 `teamai-notes` 且不含 `teamai-generated` 标记的技能目录
- **THEN** pull 不修改、不删除该目录

#### Scenario: git 跟踪的文件不被删除
- **WHEN** 旧的 `teamai-*` 生成技能文件被 git 跟踪
- **THEN** pull 保留已被跟踪的文件，不强制删除

### Requirement: uninstall 继续清理 teamai-* 生成技能

`teamai uninstall` MUST 继续识别并清理带 `teamai-generated` 标记的 `teamai-*` 技能，包括取消生成之前的版本遗留的技能。

#### Scenario: 卸载删除未编辑的生成技能
- **WHEN** 工具 skills 目录存在未编辑的 `teamai-session-to-task` 生成技能且执行 `teamai uninstall`
- **THEN** 卸载删除该生成技能目录

#### Scenario: 卸载保留编辑过的生成技能
- **WHEN** `teamai-sessions-to-tasks` 生成技能被成员编辑过且执行 `teamai uninstall`
- **THEN** 卸载保留被编辑过的文件，不当作 teamai 自有文件删除

### Requirement: 保留默认 workflow 定义与 CLI 入口

本变更 MUST NOT 删除任何 teamai 默认 workflow 定义，也不改变其 `invoke` 判定、终端手动运行、CLI 快捷命令与团队覆盖能力；agent 仍可通过 `teamai list workflows` 与 `teamai workflow start --describe <name> --driver skill` 发现和发起 `allow` 或 `ask` workflow。

#### Scenario: 终端手动启动默认 workflow
- **WHEN** 成员在自己的终端运行 `teamai workflow start teamai-share-session` 或 `teamai score --session <id> --scorer <name>`
- **THEN** 对应 workflow（或其启动命令）照常运行，行为与变更前一致

#### Scenario: agent 通过 describe 发起 ask workflow
- **WHEN** agent 会话按 `teamai workflow start --describe teamai-new-scorer --driver skill` 发起并在 `confirm_needed` 后获得成员确认
- **THEN** workflow 按现有 `invoke: ask` 规则启动

#### Scenario: 用户可见指引不再声称存在 teamai-* 生成技能
- **WHEN** 用户查看 `--help`、agent 提示、`skill-data/` 或指南中的 workflow 发现说明
- **THEN** 指引改为引用 workflow 名称、`teamai list workflows` 或 `workflow start --describe`，不引用不存在的 `/teamai-*` 技能
