# Tasks

## 1. 停止自动安装并清理内置 teamai 技能

- [x] 1.1 重构 `src/builtin-skills.ts`：`deployBuiltinSkills` 不再向工具目录写入 `skills/teamai/SKILL.md`；改为无条件清理已退役的内置 `teamai` 与旧内置技能（`teamai-share-learnings`、`team-wiki-codebase`），复用 `ownedSkillFiles`/`removeOwnedFiles`/备份/符号链接与 git 跟踪保护，并清理 Codex `.agents/skills` 共享副本；更新文件头注释与相关日志；验证：`npm run typecheck` 通过，新增单元测试覆盖不写入与清理行为。
- [x] 1.2 更新 `src/pull.ts`、`src/init.ts`、`src/recall-toggle.ts`、`src/doctor-delivery.ts`：pull 全量与快速路径、init 与 recall 切换均走清理且不再部署；移除 init 的“内置 teamai 技能已就绪/未部署”提示与 `stubDeployed` 相关输出；调整 `warnStubNotDeployed`；doctor 不再检查/要求内置 `teamai` 目录存在，`moveFix`/`moveHolds` 不再因缺少内置 `teamai` 报交付失败；pull Step 3b 不再用 `BUILTIN_SKILL_NAMES.has(dir)` 跳过 `teamai` 清理；验证：`npm run typecheck` 通过，并补充/运行对应行为测试。
- [x] 1.3 新增 `src/__tests__/teamai-skill.test.ts`，覆盖：pull/init/recall 不写入 `teamai`；未编辑的内置与团队 `teamai` 副本（含混合文件）被清理、空目录删除、交付记录与 `.git/info/exclude` 更新；编辑/成员新增文件保留并告警；git 跟踪文件、符号链接保护；Codex 共享目录清理；第二次运行幂等；验证：`npx vitest run src/__tests__/teamai-skill.test.ts` 通过。

## 2. 团队保留名与卸载清理

- [x] 2.1 在 `src/resources/skills.ts` 的团队技能读取层过滤保留名 `teamai`（根与任意命名空间），避免 `notSkills` 误报并让 desired/list/doctor/dashboard 一致忽略；保留 `teamai push` 对保留名的拒绝；验证：新增单元测试断言团队 `skills/*/teamai` 不进入期望技能、不报 `notSkills`、不交付，`push --skill teamai` 仍拒绝；`npx vitest run src/__tests__/teamai-skill.test.ts` 通过。
- [x] 2.2 调整 `src/uninstall.ts` 清理路径，确保 `teamai` 技能副本（含团队交付文件）按文件所有权清理、保留成员文件并告警，workspace 与 user 作用域均生效；验证：新增 uninstall 用例覆盖未编辑副本被删、成员文件保留，并运行对应测试通过。
- [x] 2.3 核实 `src/cli-skill-names.ts`、`src/skill-cmd.ts`、`src/skill-content.ts` 的保留名与按需读取逻辑未被破坏，且未新增任何配置开关；验证：`npm run typecheck` 与 `teamai skill get/show/list` 相关测试通过。

## 3. 文档与运行时指引同步

- [x] 3.1 更新 `docs/guide/skill.md` 与 `docs/guide/zh-CN/skill.md`：保留手动安装步骤并说明 `teamai pull` / `teamai init` 不再自动安装 `teamai` 技能；验证：英文与中文页面含义一致。
- [x] 3.2 全仓 grep `built-in teamai`、`discovery stub`、`teamai skill` 与自动安装相关文案，更新 `skill-data/`、其他指南及必要的 `docs/dev/` 说明；若涉及生成文档则运行 `node scripts/check-docs.mjs --write`；验证：`npm run lint`（含文档检查）通过且旧表述无残留。

## 4. 真实 CLI 端到端验证

- [x] 4.1 在 verify world（Linux/macOS）或 Windows 下的隔离 HOME/项目/团队仓库真实 CLI 环境中执行 `teamai init` 与首次 `teamai pull`；验证：任何工具 skills 目录都不出现 `teamai` 技能，团队仓库 `skills/*/teamai` 被忽略，旧的内置/团队 `teamai` 副本按所有权清理（编辑/成员文件保留并告警），`.git/info/exclude` 无残留。
- [x] 4.2 在同一环境执行第二次 `teamai pull`、`teamai recall enable/disable`，并覆盖 user/workspace 作用域及 git/http/self 模式（代表性组合）；验证：第二次 pull 幂等，所有路径均不创建 `teamai` 技能。
- [x] 4.3 在同一环境执行 `teamai uninstall` 与 `teamai doctor`；验证：未编辑 `teamai` 副本被清理、成员文件保留，doctor 不报告缺少内置 `teamai` 技能，`teamai skill get/show/list` 仍可读取技能内容。
- [x] 4.4 运行 `npm run typecheck`、`npm run lint`、`npm run test:windows`（Windows 环境）及新增单元测试；验证：全部通过并记录真实 CLI 验证输出供 PR 使用。

## Workflow follow-up

- Archive the change after review requirements are satisfied and implementation is verified.
