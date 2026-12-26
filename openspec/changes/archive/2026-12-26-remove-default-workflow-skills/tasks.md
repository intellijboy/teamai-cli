# Tasks

## 1. 移除 teamai-* workflow 技能生成

- [x] 1.1 在 `src/workflow/discovery/workflow-skills.ts` 的 `advertisedWorkflows()` 中跳过最终技能名以 `teamai-`（`DefaultWorkflows.PREFIX`）开头的候选，并更新该文件与 `src/default-workflows.ts` 的相关注释，说明默认 workflow 不再生成技能但 `teamai-` 前缀仍用于 prune/uninstall 清理；验证：`npm run typecheck` 通过，检查候选逻辑同时覆盖 teamai 默认层与团队同名覆盖无 alias 的情形。
- [x] 1.2 新增 `src/__tests__/workflow-skills.test.ts`，覆盖规格场景：默认 `ask` workflow 不生成技能、团队无别名 workflow 生成 `workflow-<name>`、带 alias 生成 `workflow-<alias>`、团队覆盖默认名且带 alias 生成 `workflow-<alias>`、`invoke: deny` 不生成、旧未编辑 `teamai-*` 生成技能被清理、编辑过的保留并告警、同名非生成技能不受影响、`.git/info/exclude` 交付记录移除已删路径；验证：`npx vitest run src/__tests__/workflow-skills.test.ts` 通过。
- [x] 1.3 为 `teamai uninstall` 补充用例，验证未编辑的旧 `teamai-*` 生成技能被清理、编辑过的保留且无标记同名技能不被删除；验证：相关单元测试（`npx vitest run src/__tests__/workflow-skills.test.ts` 或 `src/__tests__/uninstall*.test.ts`）通过。

## 2. 同步用户文档、skill-data 与帮助文案

- [x] 2.1 更新 `docs/guide/workflow.md` 与 `docs/guide/zh-CN/workflow.md` 的 Workflow skills 节、命名表与默认 workflow 表格，说明 pull 只为最终技能名不以 `teamai-` 开头的团队 workflow 生成 `workflow-*` 技能，且默认 workflow 的 `invoke`、CLI 入口不变；验证：两页内容互相一致，且不再声称默认 workflow 生成技能，`npm run lint` 中的文档检查通过。
- [x] 2.2 更新 `docs/guide/knowledge.md`、`scorers.md`、`benchmarks.md`、`sharing.md` 及 `docs/guide/zh-CN/` 对应页和 `skill-data/workflow/SKILL.md` 中指向 `/teamai-*` 生成技能的引用，改为 workflow 名称、`teamai list workflows` 或 `teamai workflow start --describe <name> --driver skill`；验证：`grep -rn "/teamai-" docs/guide skill-data` 不再把 `teamai-*` 当作生成技能引用。
- [x] 2.3 更新 CLI 帮助与错误提示 `src/index.ts`、`src/score-commands.ts` 中的 `/teamai-share-session`、`/teamai-new-scorer` 描述，并同步 `skill-data/core/references/commands.md`（如由生成脚本维护则运行 `node scripts/check-docs.mjs --write`）；验证：`npm run lint` 通过且 `grep -n "/teamai-" src/index.ts src/score-commands.ts skill-data/core/references/commands.md` 无生成技能承诺。

## 3. 真实 CLI 端到端验证

- [x] 3.1 在隔离的真实 CLI 环境中（Windows 不支持 verify world，改用隔离 HOME/项目/团队仓库的真实 CLI）构造团队仓库（含自定义 workflow 与覆盖默认名带 alias 的 workflow）及启用工具的业务项目，预置旧版本生成的未编辑与已编辑 `teamai-*` 技能后执行真实 `teamai pull`；验证：不再生成任何 `teamai-*` 技能，未编辑的旧技能被删除，已编辑的保留并输出警告，团队 `workflow-*` 技能仍生成，`.git/info/exclude` 只列出当前生成技能。
- [x] 3.2 在同一隔离环境执行第二次 `teamai pull` 并切换 recall（`enable`/`disable`）；验证：第二次 pull 幂等，recall 切换后仍无 `teamai-share-learnings` 等 `teamai-*` 技能。
- [x] 3.3 在同一隔离环境执行真实 `teamai uninstall`；验证：未编辑的生成技能被清理，编辑过的保留，非生成同名技能不受影响。
- [x] 3.4 运行 `npm run typecheck`、`npm run lint`、`npm run test:windows`（当前为 Windows 环境）；验证：三项命令通过，并记录真实 CLI 验证输出供 PR 使用。

## Workflow follow-up

- Archive the change after review requirements are satisfied and implementation is verified.
