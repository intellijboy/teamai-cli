# teamai-skill Specification

## Purpose

定义 CLI 内置 `teamai` 技能的交付、保留名、旧副本清理与手动/按需可用性契约，确保项目工作空间与用户环境均不再默认安装 `teamai` 技能。

## Requirements

### Requirement: 不自动安装内置 teamai 技能

`teamai pull`（全量路径与仓库未变化快速路径）、`teamai init`、`teamai recall enable` 等自动部署路径 MUST NOT 向任何工具的 skills 目录写入内置 `teamai` 技能。该规则适用于 workspace 与 user 作用域，以及 `git`、`http`、`self` 三种团队仓库模式。

#### Scenario: 新项目 init 与 pull 不写入 teamai 技能
- **WHEN** 新业务项目启用 Claude Code、OpenCode 等工具并执行 `teamai init` 或 `teamai pull`
- **THEN** `.claude/skills/teamai`、`.opencode/skills/teamai` 等目录不会出现，`.git/info/exclude` 也不记录该技能

#### Scenario: 用户级作用域同样不安装
- **WHEN** 成员在 user 作用域执行 `teamai pull`
- **THEN** `~/.claude/skills/teamai`、`~/.opencode/skills/teamai` 等用户级目录不会出现 `teamai` 技能

#### Scenario: HTTP 与 self 模式同样不安装
- **WHEN** 团队处于 HTTP 只读模式或 self 模式并执行 `teamai pull`
- **THEN** 任何已启用工具的 skills 目录都不出现 `teamai` 技能

#### Scenario: recall 切换不安装
- **WHEN** 成员执行 `teamai recall enable` 触发重新部署
- **THEN** 工具 skills 目录仍不出现 `teamai` 技能

### Requirement: 团队仓库的 teamai 技能作为保留名忽略

团队仓库 `skills/` 根目录或任意命名空间下的 `teamai` 技能 MUST NOT 被当作团队技能交付、列出或计入团队资源；`teamai push` 继续拒绝推送该保留名。

#### Scenario: 团队仓库含 teamai 技能时不交付
- **WHEN** 团队仓库包含 `skills/common/teamai/SKILL.md` 且成员执行 `teamai pull`
- **THEN** 该技能不会被同步到任何工具 skills 目录，也不会作为团队技能列出

#### Scenario: 推送 teamai 技能仍被拒绝
- **WHEN** 成员尝试执行 `teamai push --skill teamai` 或把名为 `teamai` 的技能推送到团队仓库
- **THEN** 命令仍以保留的 CLI 技能名拒绝该操作

### Requirement: pull 与 init 清理已有的 teamai 技能副本

`teamai pull`（含快速路径）、`teamai init` 与 recall 切换 MUST 清理工具 skills 目录中已存在的 `teamai` 技能副本，包括内置 stub 与原先由团队技能交付的版本。属于 teamai 的文件删除，成员编辑或新增的文件保留并告警；目录无剩余内容后删除，并同步更新交付记录与 `.git/info/exclude`。

#### Scenario: 未编辑的旧副本被清理
- **WHEN** 业务项目已存在未编辑的 `.claude/skills/teamai/SKILL.md`（内置或团队版本），随后执行 `teamai pull`
- **THEN** 该技能目录被删除，`.git/info/exclude` 不再列出该路径

#### Scenario: 编辑过的副本保留并告警
- **WHEN** 成员编辑过 `teamai` 技能文件或加入自己的文件，随后执行 `teamai pull`
- **THEN** 属于 teamai 的文件被移除，成员文件保留，输出警告说明该技能不再安装且本地文件被保留

#### Scenario: 被 git 跟踪的文件不被删除
- **WHEN** `teamai` 技能文件已被 git 跟踪
- **THEN** pull 保留被跟踪文件并给出警告，不强制删除

#### Scenario: Codex 共享目录副本一并清理
- **WHEN** 启用 Codex 且 `.agents/skills/teamai` 存在可证明属于 teamai 的旧副本
- **THEN** 该副本按同一所有权规则被清理，不留下重复的 `teamai` 技能

#### Scenario: 第二次 pull 保持幂等
- **WHEN** 清理完成后再次执行 `teamai pull`
- **THEN** 不重新创建 `teamai` 技能，也不产生新的删除或警告

### Requirement: uninstall 清理 teamai 技能

`teamai uninstall` MUST 继续移除工具 skills 目录中 `teamai` 技能的 teamai 文件，包括团队仓库交付的版本；成员编辑或新增的文件保留并告警，覆盖 workspace 与 user 作用域。

#### Scenario: 卸载清理未编辑副本
- **WHEN** 工具 skills 目录存在未编辑的 `teamai` 技能且执行 `teamai uninstall`
- **THEN** 该技能目录被清理

#### Scenario: 卸载保留成员文件
- **WHEN** `teamai` 技能目录包含成员编辑过的 `SKILL.md` 或新增文件且执行 `teamai uninstall`
- **THEN** 成员文件保留并输出提示，不当作 teamai 自有文件删除

### Requirement: init 与 doctor 不再期待内置 teamai 技能

`teamai init` MUST NOT 输出内置 `teamai` 技能已就绪或未部署的提示；`teamai doctor` MUST NOT 把内置 `teamai` 技能视为应部署资产、因缺失报错，或将其作为技能目录可用性/迁移检查的唯一判定对象。

#### Scenario: init 输出不含团队技能就绪提示
- **WHEN** 成员执行 `teamai init` 完成初始化
- **THEN** 输出中不再出现“内置 teamai 技能已就绪”或“内置 teamai 技能未部署”的提示

#### Scenario: doctor 不报告缺失 teamai 技能
- **WHEN** 新项目完成 pull 后工具 skills 目录没有 `teamai` 技能，成员执行 `teamai doctor`
- **THEN** doctor 不报告缺少内置 `teamai` 技能，也不将其缺失列为交付失败

### Requirement: 保留 teamai 技能的手动安装与按需读取

本变更 MUST NOT 删除 `skills/teamai/SKILL.md`、`skill-data/` 内容或改变 `teamai skill get`、`teamai skill list`、`teamai skill show`、`teamai skill path` 的读取契约；成员仍可按指南手动安装 `teamai` 技能。

#### Scenario: 按需读取仍可用
- **WHEN** 成员执行 `teamai skill get core` 或 `teamai skill show teamai`
- **THEN** CLI 仍返回对应内容与元数据

#### Scenario: 文档说明手动安装方式
- **WHEN** 用户查看获取 teamai 技能的指南或 README
- **THEN** 文档保留手动安装方式，并明确 `teamai pull` / `teamai init` 不再自动安装该技能

### Requirement: 不新增相关配置开关

实现 MUST NOT 为 `teamai` 技能安装新增启用/禁用配置字段或 CLI 参数；不安装是唯一默认且固定行为。

#### Scenario: 无新增开关
- **WHEN** 检查 `teamai.yaml`、本地配置 schema 与 CLI 选项
- **THEN** 不存在控制 `teamai` 技能安装的开关
