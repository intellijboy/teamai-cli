# Design

## Context

当前 CLI 只打包一个可自动部署的内置技能 `skills/teamai/SKILL.md`（发现 stub）。`src/builtin-skills.ts` 的 `deployBuiltinSkills()` 在以下路径把它复制到每个工具 skills 目录：

- `src/pull.ts` 全量 Step 4 与仓库未变化快速路径；
- `src/init.ts` Step 7.5（并输出“内置 teamai 技能已就绪/未部署”提示）；
- `src/recall-toggle.ts` 的 `recall enable` 部署流程。

写入记录在交付记录的 `builtin` writer 下。旧版内置目录（`teamai-share-learnings`、`team-wiki-codebase`）由 `pruneLegacyBuiltinSkills()` 按 `PACKAGED_SKILL_DIGESTS` / `ownedSkillFiles()` 的打包内容匹配清理，保留成员文件与 git 跟踪文件。`src/cli-skill-names.ts` 的 `BUILTIN_SKILL_NAMES = {'teamai'}` 用于 push 拒绝、uninstall 清理与多处清理跳过。

另一方面，团队仓库可提交普通技能 `skills/.../teamai`（当前 DryMartine 团队仓库即存在 `skills/common/teamai`）。`readTeamSkills()` 会把它当普通团队技能返回，`resolveDesiredSkills()` 将其纳入交付，与内置 stub 同名冲突；pull 清理逻辑又因为 `BUILTIN_SKILL_NAMES.has(dir)` 直接跳过 `teamai` 目录。

`skills/teamai/SKILL.md` 还被 `scripts/doc-checks/skill-content.ts`、`src/skill-content.ts` 的 `resolvePackagedSkill()`（`teamai skill show teamai` 等按需读取）与 README/指南中的手动安装链接使用。`doctor-delivery.ts` 把内置 `teamai` 目录视为“始终应交付”的检查对象，并在 moveFix/moveHolds 中依赖 `BUILTIN_SKILL_NAMES`。

## Goals / Non-Goals

**Goals:**

- 所有自动部署路径（pull 全量/快速路径、init、recall toggle）在任何作用域与团队仓库模式下都不再写入 `teamai` 技能。
- 保留名 `teamai` 在团队技能读取、交付、列表与诊断中被统一忽略。
- 自动清理已有 `teamai` 技能副本（内置与团队交付两来源），并保持成员编辑/新增文件、git 跟踪文件与符号链接的保护。
- init/doctor/提示文案不再期待内置 `teamai` 技能存在。
- 保留 `skills/teamai/SKILL.md`、`skill-data/` 与 `teamai skill get/list/show/path` 的按需读取，以及手动安装指引。

**Non-Goals:**

- 不删除 `skills/teamai/SKILL.md` 或 `skill-data/` 内容，不改变 `teamai skill get` 的输出契约。
- 不新增启用/禁用开关或 CLI 选项。
- 不改变旧内置技能（`teamai-share-learnings`、`team-wiki-codebase`）的清理行为。
- 不改变 `teamai push` 对 `teamai` 保留名的拒绝规则（仅保持）。
- 不重构未涉及的工具定位、交付记录或 ownership 基础设施。

## Decisions

### 1. 停止部署但保留打包技能源

`deployBuiltinSkills()` 不再写入内置 `teamai` stub；把它收敛为“清理已退役内置技能”的入口（或内部拆分清理函数），在 pull（含快速路径）、init、recall toggle 中仍调用，因此旧副本在这些入口都会被清理。保留 `skills/teamai/SKILL.md` 与 `packagedSkillRoots().deployRoot` 的读取能力，确保：

- README/指南的手动安装链接、`scripts/doc-checks/skill-content.ts` 检查继续成立；
- `teamai skill show teamai` / `resolvePackagedSkill()` 的按需读取不变；
- 无需删除打包文件与调整 `package.json files`。

**备选：删除 `skills/teamai/SKILL.md`。** 会让 README、指南、doc-checks 与 `teamai skill show teamai` 一起失效，并迫使处理 `skills/` 空目录与打包清单；超出“不要默认安装”的需求，故不采用。

### 2. 在团队技能读取层过滤保留名 `teamai`

在 `readTeamSkills()` 返回团队技能前过滤名称为 `teamai` 的条目（根与任意命名空间），同时把 `teamai` 视为已识别的保留目录，避免 `notSkills` 将其误报为“非技能目录”。这样 `resolveDesiredSkills()`、`SkillsHandler.scanTeamForPull()`、`teamai skill list/show`、doctor 与 dashboard 共享同一视图，团队仓库里的 `teamai` 技能不会被交付或列出。

**备选：只在 `resolveDesiredSkills()` 过滤。** `teamai skill list`、dashboard 与 doctor 仍可能显示/检查团队 `teamai` 技能，视图不一致。

`BUILTIN_SKILL_NAMES` 保持不变（`teamai` 仍是 CLI 保留名），`teamai push` 继续拒绝该名字；清理代码不再以 `BUILTIN_SKILL_NAMES.has(dir)` 作为“跳过清理”的理由，而是进入下面第 3 点的所有权清理。

### 3. 复用既有所有权与备份机制清理 `teamai` 副本

清理 `teamai` 目录时沿用现有内置技能/团队技能的安全机制，而不是按目录名盲删：

- 内置 stub 与旧打包文件按 `PACKAGED_SKILL_DIGESTS` / `ownedSkillFiles()`（含 `SKILL.md` 以及历史打包文件）判定；
- 团队交付过的文件按交付记录、团队仓库历史（`skillOrigin` / `teamaiSkillFiles`）判定；同时处理内置 stub 与团队文件混在一个目录的情况（例如当前项目的内置 `SKILL.md` + 团队 `CONTRIBUTORS`）；
- 只删除可证明属于 teamai 的文件，成员编辑/新增文件保留并输出警告；目录清空后删除，否则保留并提示；
- 保留备份（`backupDir`）、符号链接/目录越界保护、`keepsTrackedCopy` git 跟踪保护与 Codex `.agents/skills` 共享目录副本清理；
- 清理后通过 `DeliveryRecorder`（`judgedAll('builtin')` 及技能/交付记录合并）让 `.git/info/exclude` 只保留当前交付路径，并保持幂等。

关键点：`deployBuiltinSkills()` 当前只有在成功部署了全部 `skillNames` 后才调用 `pruneLegacyBuiltinSkills()`；禁用部署后必须无条件执行清理（而不是因 `skillNames` 为空或部署数为 0 提前返回），同时 `pull` 快速路径继续调用该清理路径。`pull.ts` Step 3b 中 `if (BUILTIN_SKILL_NAMES.has(dir)) continue;` 需改为让 `teamai` 走清理判定，否则内置/团队副本永远不会被移除。

### 4. init、doctor 与提示文案移除“应部署内置 teamai 技能”的假设

- `src/init.ts`：移除 Step 7.5 的 `deployBuiltinSkills()` 调用及 `stubDeployed` 相关成功/失败日志；init 不再声称内置 teamai 技能就绪或提示未部署。保留 init 的其他技能/钩子配置与后续 pull 提示。
- `src/doctor-delivery.ts`：移除“built-in teamai skill is always owed”的检查和对 `BUILTIN_SKILL_NAMES` 的缺失提示；技能目录可用性检查改为基于 skills 写入位置/目录本身，不再以 `teamai` 子目录存在作为判断条件；`moveFix`/`moveHolds` 不再提示缺少内置 `teamai`。
- `src/pull.ts` 的 `warnStubNotDeployed()` 与相关日志调整，避免警告“内置 teamai 技能未部署”。
- `src/recall-toggle.ts` 仍可调用清理函数（确保 recall 切换路径清理旧副本），但不再产生部署行为。

### 5. 文档与运行时指引

- `docs/guide/skill.md` 与 `docs/guide/zh-CN/skill.md`：保留手动安装步骤，明确 `teamai pull` / `teamai init` 不再自动安装 `teamai` 技能。
- 全仓 grep `built-in teamai`、`discovery stub`、`teamai skill` 相关指南、`skill-data/` 与 `README*.md`：仅在描述“自动安装/自动部署”时修改，手动安装、`teamai skill get` 与按需读取说明保留。`AGENTS.md` 等贡献者说明若声称“context pointer sits in every session”需按新行为修正（若该 pointer 实际来自其他机制则保留并核实）。
- `src/builtin-skills.ts` 头部注释、`docs/dev/` 中涉及内置技能部署的约束同步改写。

### 6. 测试与验证策略

- 单元测试新增/扩展，覆盖：
  - `deployBuiltinSkills` 不再写入 `teamai`，且清理未编辑内置/团队副本、删除空目录、保留编辑/成员文件并告警、保留 git 跟踪文件、处理 Codex 共享副本、`.git/info/exclude` 记录更新、第二次调用幂等；
  - `readTeamSkills` / `resolveDesiredSkills` 忽略团队 `skills/*/teamai` 且不报 notSkills；
  - init 不再输出团队技能就绪/未部署提示；doctor 不对新建项目报告缺少内置 `teamai` 技能；
  - `teamai skill get/show/list` 仍可用（手动/按需路径不变）；
  - uninstall 清理未编辑 `teamai` 副本并保留成员文件。
- 真实 CLI 验证：在可用环境使用 `npm run verify:world`；Windows 上 verify world 不支持时，按仓库规则用隔离 HOME/项目/团队仓库运行真实 CLI，覆盖首次/二次 pull、init、recall enable/disable、user/workspace 作用域、git/http/self 模式与 uninstall（至少代表性组合），并记录输出供 PR 使用。

## Risks / Trade-offs

- [用户依赖自动安装的 `/teamai` 技能入口] → 指南与帮助明确手动安装方式与 `teamai skill get`；属于已确认的 BREAKING 行为。
- [团队仓库现有 `skills/common/teamai` 不再交付] → 按保留名统一忽略；团队管理员可通过重命名该技能并改走普通技能流程继续分发（`teamai push` 原本就拒绝该名字）；doctor/list 不再显示其缺失或冲突。
- [清理误删成员文件] → 复用 `ownedSkillFiles`/`teamaiSkillFiles`/备份/链接/ git 跟踪保护；仅删除可证明 teamai 的文件，其余保留并警告。
- [内置与团队文件混合目录清理不彻底或残留空目录] → 按文件判定而非整目录；除成员文件外全部清理后删除空目录；测试覆盖混合与编辑场景。
- [doctor/初始化文案遗漏] → tasks 中列出逐文件审计与 `npm run lint`（含文档检查）；真实 CLI 验证覆盖 init/doctor。
- [交付记录或 `.git/info/exclude` 残留] → 复用 recorder judgedAll 与清理流程记录；单元与真实 CLI 验证 exclude 输出。

## Migration Plan

- 无需数据迁移：成员下一次 `teamai pull`、`teamai init` 或 recall toggle 时自动清理旧的 `teamai` 技能副本并更新交付记录；`teamai uninstall` 继续清理。
- 回滚：回退代码后再次 pull 即可按旧行为部署内置 `teamai` 技能。
- 发布前在隔离环境完成真实 CLI 验证并记录结果。

## Open Questions

（无）
