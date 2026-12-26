# Design

## Context

当前 workflow skill 由 `src/workflow/discovery/workflow-skills.ts` 的 `deployWorkflowSkills()` 负责，调用方为 `src/pull.ts` 的 `syncWorkflows()`（全量路径与仓库未变化的快速路径都会走）和 `src/recall-toggle.ts` 的 `redeployWorkflowSkills()`。候选来自 `advertisedWorkflows()`：它遍历 `listCachedWorkflows()`（团队缓存 + 未被占用的 teamai 默认层 workflow），保留 `invoke: allow | ask` 且通过 share withhold 过滤的条目。命名由 `skillName()` 决定：可用 alias 时为 `workflow-<alias>`；无 alias 且默认层存在同名 workflow 时为原 workflow 名（`teamai-*`）；其余为 `workflow-<name>`。

生成文件包含 `metadata.teamai-generated: workflow/<name> sha256:<hex>` 标记。部署时 `place()` 在目标目录写入或保留，随后遍历每个工具 skills root，对 `mayBeGeneratedSkill(dir)`（`workflow-` 或 `teamai-` 前缀）且本次未 placement 的目录调用 `prune()`：带标记且未编辑的删除，编辑过的保留并 `warnOnce`，无标记、符号链接、被目录规则屏蔽或被 git 跟踪的则不删。结束时 `recorder?.judgedAll('workflow-skills')` 使 `.git/info/exclude` 中该 writer 的列表替换为本次报告，从而自动移除已清理路径。`src/uninstall.ts` 也用 `mayBeGeneratedSkill` 与生成标记清理卸载目标。

fork 的 `vitest.config.ts` 说明单测大多被移除，但仍会收集 `src/__tests__/**/*.test.ts`；真实 CLI 行为需按仓库规则在 verify world 中验证。

## Goals / Non-Goals

**Goals:**

- pull 与 recall 切换触发的重新部署不再为 `teamai-*` 技能名生成 workflow skill。
- 业务项目中已有的、带生成标记且未编辑的 `teamai-*` 技能在 pull 时被清理，交付记录同步更新。
- 团队自定义 workflow 继续生成 `workflow-<alias|name>` 技能，命名与保护规则不变。
- 保留默认 workflow 定义、`invoke` 语义与全部 CLI 入口。

**Non-Goals:**

- 不新增任何禁用开关或配置字段（包括 `excludedSkills` 扩展、`teamai.yaml` 开关、CLI 参数）。
- 不修改默认 workflow 定义文件、`invoke` 判定、运行引擎或团队覆盖机制。
- 不改变 `skillName()` 对团队 workflow 名称与 alias 的解析规则。
- 不删除团队仓库中的 workflow 文件，不触碰无生成标记的同名技能。
- 不重构 `prune()`、`uninstall.ts` 或交付记录器实现。

## Decisions

### 1. 在候选生成阶段按最终技能名前缀过滤

在 `advertisedWorkflows()` 得到候选（含计算后的 `skill` 名）后，跳过 `skill.startsWith(DefaultWorkflows.PREFIX)`（即 `teamai-`）的条目。

- **理由**：需求是业务项目不出现 `teamai-*` 技能。teamai 默认 workflow 的最终技能名恒为 `teamai-*`；团队以默认 workflow 同名覆盖且无 alias 时，`skillName()` 也返回 `teamai-<name>`。按最终技能名判定一次覆盖两者，同时不误伤团队自定义 workflow（其技能名是 `workflow-<name>` 或 `workflow-<alias>`），包括团队设置 alias 覆盖默认 workflow 的情形。
- **备选：按 `source === 'default'` 过滤**。会漏掉团队同名覆盖无 alias 时仍生成 `teamai-*` 的情况，仍会在业务项目出现 `teamai-*` 技能。
- **备选：按 workflow 名称的 `teamai-` 前缀过滤**。会误伤团队自定义名称恰好以 `teamai-` 开头的 workflow（其最终技能名其实是 `workflow-teamai-xxx`），与"保留团队自定义 workflow 技能"冲突。
- **不改 `skillName()` 的 shipped 判定**：若删掉该分支，团队同名覆盖无 alias 会改名为 `workflow-teamai-<name>` 并生成，等于变相保留了一个默认 workflow 技能入口，超出需求且引入新技能名。保持原命名并在过滤阶段跳过，行为最直观。

### 2. 清理直接复用现有 prune 与交付记录逻辑

不新增清理路径：`plan()` 的 placements 去掉 `teamai-*` 后，`deployWorkflowSkills()` 现有的 roots 遍历会进入 `prune()`：

- 未编辑的旧 `teamai-*` 生成技能删除；
- 编辑过的由 `prune()` 以 `keptEdited(..., advertised=false)` 保留并告警；
- 无标记、链接、目录 block、被 git 跟踪的文件维持现有保护；
- `recorder?.judgedAll(WRITER)` 以本次 reports 替换旧记录，`.git/info/exclude` 自动移除被删除的路径；若部署中途抛错，`recorder?.failed(WRITER)` 保留旧记录（现有失败语义）。

保留 `mayBeGeneratedSkill()` 的 `teamai-` 前缀识别，供 prune、`uninstall.ts` 清理历史版本遗留；不缩小其范围。

### 3. 文档、帮助与运行时指引同步改为 workflow 名称

移除生成技能后，任何表示"存在 `/teamai-*` 技能"的文本都会失真。同步修改：

- `docs/guide/workflow.md` 与 `docs/guide/zh-CN/workflow.md` 的 Workflow skills 节：说明 pull 不为最终技能名以 `teamai-` 开头的 workflow 写 skill；命名表去掉默认 workflow 行，保留团队 workflow 与带 alias 覆盖默认名的示例；默认 workflow 表格删除或改写 "Its skill appears" 列。
- `docs/guide/knowledge.md`、`scorers.md`、`benchmarks.md`、`sharing.md` 及 `zh-CN` 对应页中的 `/teamai-*` 技能引用改为 workflow 名称、`teamai list workflows` 或 `teamai workflow start --describe <name> --driver skill`。
- `skill-data/workflow/SKILL.md` 的 description 与 Guardrails，以及 `skill-data/core/references/commands.md`；后者与 `src/index.ts`、`src/score-commands.ts` 的命令帮助/错误提示同步（若由生成脚本产出，使用 `node scripts/check-docs.mjs --write`）。
- 保留 `hooks/teamai-mr-hint/` 等以 workflow 名称给出的提示；MR hint 与 friction reminder 不依赖生成技能即可工作。

### 4. 验证策略

- 新增聚焦单元测试 `src/__tests__/workflow-skills.test.ts`（若测试环境可在本地通过）覆盖 spec 场景：默认 `ask` 不生成、团队 `workflow-*` 与 alias 生成、覆盖默认名无 alias 不生成、旧 `teamai-*` 未编辑清理、编辑保留并告警、同名非生成技能不动、`.git/info/exclude` 记录、`uninstall` 的两个场景。
- 真实 CLI 在 verify world 中做端到端验证：构造启用工具的团队与业务项目，先让项目持有旧版本生成的 `teamai-*` 技能（含一个编辑过的），执行 `pull` 检查生成与清理；再执行第二次 `pull` 确认幂等；切换 recall 确认不重新生成；执行 `uninstall` 确认清理。
- Windows：本次逻辑仅涉及路径无关的目录遍历，沿用现有 `path.join`；按仓库要求用 `npm run test:windows` 跑 Windows 可运行子集，并在 PR 说明未覆盖项。

## Risks / Trade-offs

- [依赖 `/teamai-*` 技能发现默认 workflow 的会话失去入口] → 指南与 SKILL.md 统一改为 `teamai list workflows` / `workflow start --describe`；MR hint、friction reminder 与 CLI 快捷命令仍按 workflow 名称工作。
- [团队同名覆盖默认 workflow 且未设 alias 时不再生成技能] → 符合"业务项目不出现 teamai-* 技能"的目标；团队如需技能入口，设置 alias 即可生成 `workflow-<alias>`。
- [成员手工编辑过的旧 `teamai-*` 技能长期留存] → 沿用现有编辑保护，pull 告警说明文件已被编辑且不再清理；成员可删除文件或去掉 `teamai-generated` 标记以保留为自有技能。
- [帮助/文档遗漏导致误导] → tasks 中列出逐文件检查与 `npm run lint`（含 `scripts/check-docs.mjs`）验证。
- [升级感知为 breaking] → 在 proposal 与指南中明确说明新的发现方式；不提供兼容开关。

## Migration Plan

- 无需数据迁移：成员执行下一次 `teamai pull` 时自动清理未编辑的旧 `teamai-*` 生成技能并更新 `.git/info/exclude`。
- 回滚：回退代码改动后执行 `teamai pull` 会按旧逻辑重新生成默认 workflow 技能。
- 发布前用 verify world 完成首次 pull、二次 pull、recall 切换与 uninstall 的真实 CLI 验证，记录到 PR。

## Open Questions

（无）
