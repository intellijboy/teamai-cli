# Design

## Context

当前 `src/resources/docs.ts` 的 `resolveDesiredDocs(repoPath, inactiveNamespaces)` 只做“顶层目录整体保留/withheld”：激活命名空间文件仍保留 `docs/<ns>/<rel>` 路径，`pullDocs` 通过 `copyDocs` 将 `docs/` 树原样（扣除 withheld 顶层目录）镜像到 `sharing.docs.localDir`。`membersDocs`、`isPrunableDoc`、`withdrawInactiveNamespaces`、`DocsHandler.scanLocalForPush` 与 `doctor-delivery.ts` 的 `buildDocsCheck` 都假设本地路径等于团队相对路径 `docs/<rel>`。

已有的通用命名空间规则在 `src/namespace-resolver.ts` 与 `src/resource-namespaces.ts`：声明来自 roles/projects manifests，激活由当前成员角色/项目决定；`declaredDirectories`/`isActiveNamespace` 处理声明名与磁盘目录大小写差异。技能/agent 的规则是激活命名空间项覆盖同名根项、两个激活命名空间同名冲突；docs 此前“no override”。

## Goals / Non-Goals

**Goals:**

- 激活的已声明 docs 命名空间交付时剥离顶层目录名，本地镜像平铺到根相对路径；共享根内容与未声明顶层目录保持原路径。
- 保持未激活命名空间过滤、旧布局/已删除文档清理、成员文件与链接保护、原子替换备份。
- push/status/doctor/recall/benchmark/uninstall 与 pull 使用同一映射，识别平铺路径并映射回原始团队路径。

**Non-Goals:**

- 不改变 docs 镜像位置 `sharing.docs.localDir`、隐藏文件/草稿过滤、`docs/team-codebase` 保留规则与 `isTeamDocsDirectory`（self/重叠保护）。
- 不改变角色/项目 manifest 的声明语法与校验（docs 命名空间仍由 `resources.docs` 声明）。
- 不重新设计非 docs 资源命名空间；只复用既有 helpers 与规则。
- 不引入新的 CLI 命令或配置项；不改变 push 的交互/PR 流程。

## Decisions

### 1. 文件级映射与命名空间解析

将 docs 解析结果扩展为文件级映射：每个候选文件记录团队相对路径 `source`（相对 `docs/`，如 `dev/knowledge/a.md`）、本地平铺路径 `file`（如 `knowledge/a.md`）与其声明的命名空间（共享为无）。解析步骤：

1. 读取 `docs/` 可见非草稿文件列表（复用 `listDocFiles`/草稿/隐藏规则），以顶层目录与文件区分。
2. 解析已声明 docs 命名空间（所有 roles/projects 的 `resources.docs`）与成员激活集合。新增集中解析入口（`resource-namespaces.ts` 或 docs 内 helper），确保无角色/项目过滤的 legacy 模式下仍读取 manifest 声明：已声明命名空间在 legacy 中全部视为激活；manifest 缺失或无法读取时沿用当前 pull 的 fail 语义（由 `resolveResourceNamespaces` 抛出）。
3. 使用 `declaredDirectories` 按大小写匹配声明与实际顶层目录；精确拼写目录拥有声明，折叠兄弟目录不作为激活命名空间交付（归入 withheld/忽略，避免双份）。顶层目录属于已声明命名空间：激活时剥离第一段，未激活时进入 withheld；否则（含 `docs/` 根文件与未声明目录）`file = source`，命名空间为空。
4. 冲突按 skills/agents 规则解决：同一 `file` 上激活命名空间候选覆盖共享根候选；两个不同激活命名空间候选提供同一 `file` 时返回错误（列出两个 `source`），docs 同步失败且不修改本地镜像。legacy 模式将所有已声明命名空间视为激活，同样适用覆盖/冲突规则。
5. `DesiredDocs` 保留 `files`（按 `file` 排序的平铺路径，供镜像/recorder/doctor/compat 使用），新增 `entries`（`{source, file, namespace?}`）供 push/doctor/索引使用；`withheld` 保留命名空间 `dir` 与相对文件列表，并可从 `source` 推出新旧本地候选路径。

### 2. Pull 复制、成员判定与清理

- **复制**：`copyDocs`/`findDocConflicts` 从“按源目录树复制”改为“按 `entries` 逐文件映射复制（`source` → `file`）”；仍使用临时 staging、备份后重命名与失败回滚，保留隐藏/草稿过滤、文件/目录类型冲突处理，且不穿越本地链接。
- **成员判定**：`membersDocs` 针对每个期望 `entry.file` 检查本地目标及其祖先：若本地路径是成员自有文件/目录/链接（不是团队版本），列为 members 并阻止其下所有交付；与团队源文件字节相同或匹配 `docs/${source}`（及旧布局候选路径）历史版本视为团队副本，不阻挡覆盖。
- **历史映射 helper**：新增 `teamDocPathsFor(localRel, namespaces)` 风格候选集合：直接 `docs/${localRel}`（共享/旧布局），以及 `docs/<ns>/${localRel}` 对已声明命名空间（平铺来源）。`isPrunableDoc`/`wasTeamDocFile`/`describeKeptRemovedDoc`/`membersDocs` 使用候选路径集合做 `historicalVersions`/`isTeamaiCopy` 判定，使旧布局 `dev/...` 与新平铺 `...` 都能被正确证明/保留。
- **prune**：不再以原始 `sourceDir` 树比较，而以期望 `entries` 的本地路径集合结合历史证明清理：当前期望路径之外的可见本地文件，若可证明是团队文档版本（新平铺来源或旧命名空间路径历史）则删除；被编辑/成员自有/链接保留并告警；保留隐藏项与空目录移除逻辑。旧命名空间层级目录在删除文件后按现有规则清理空目录。
- **withdraw**：对未激活命名空间的文件，按平铺路径检查本地副本（不删除当前期望交付路径下的文件）；内容等于团队当前或历史版本则删除，否则保留并告警；旧命名空间层级副本由 prune/withdraw 覆盖，保持原编辑保护语义。
- **recorder/exclude**：`recorder.report('docs', ...)` 报告平铺目标绝对路径；`.teamai/.ignore` 与 `gitExclude` 列表随之使用平铺文件路径。

### 3. push/status/doctor/recall/benchmark/uninstall 统一映射

- **push/status**：`DocsHandler.scanLocalForPush` 构建 `entry.file → docs/${entry.source}` 映射；扫描镜像文件时优先使用映射的团队路径，否则保留原 `docs/${rel}` 回退（覆盖旧布局/直接团队路径）；按该团队路径判断 tracked 与 `isTeamaiCopy`，返回 `relativePath` 为原始团队路径的 modified 项。`status` 复用 `scanLocalForPush`，自动识别平铺编辑。避免同一团队路径重复项。
- **doctor**：`buildDocsCheck` 用 `desired.entries` 构造期望平铺集合，检查缺失 `file`、按候选历史路径判定陈旧（包括旧命名空间层级路径）；成员保留行与 push 提示使用原始团队路径 `docs/${source}`；未激活命名空间文档不作为缺失，避免误报。`keptDocNotes` 使用相同期望/withheld 映射。
- **recall/search index**：`pull.ts` 的 `docFiles` 与 `deliveredIndexSources` 改用 `desired.entries.map(e => e.source)`，因为索引读取团队 `docs/` 目录，需保持团队相对路径与未激活过滤；`docs/team-codebase` 等共享路径不变。
- **benchmark team-without**：`deliveryAt` 使用新解析签名，key 记录每个交付映射（`source`/`file`）或稳定排序结果，`docsReason` 同时识别 withheld 命名空间与覆盖关系；确保移动/删除被覆盖根文档或未激活命名空间文档时判定与 pull 一致。
- **uninstall**：`removeTeamDocs` 通过声明命名空间/历史路径候选识别平铺路径对应的团队文档版本，仍只删除可证明团队版本的文件并保留成员文件。

### 4. 文档与测试

- 更新 `docs/guide/sharing.md` 与中文版（docs 章节）：声明 docs 命名空间在镜像中平铺、push 映射回原始团队路径、未激活命名空间的撤回/保留行为；同步 `skill-data/setup/references/manage-admin.md` 与 `skill-data/core/SKILL.md` 中的 docs 交付/镜像说明，以及受影响的 `docs/guide/benchmarks.md`/中文说明（若其覆盖判断描述需调整）。
- 新增 docs 行为测试（放在 `src/__tests__/`），覆盖：激活命名空间平铺、共享与未声明目录保留、大小写匹配、legacy 行为、未激活不交付与撤回、旧布局路径清理、成员文件/链接/隐藏项保护、类型冲突备份替换、命名空间覆盖与双命名空间冲突、push/status 路径映射与副本跳过、doctor 缺失/陈旧/提示路径、recall 索引入参、benchmark 覆盖、uninstall 清理。
- 在 Windows 上按仓库规则运行 `npm run test:windows` 与新增针对性 vitest；真实 CLI 无法使用 verify world 时在隔离 HOME/项目/团队仓库中验证 pull/push/status/doctor/uninstall 并记录结果。

## Risks / Trade-offs

- [老版本已交付的本地镜像保留旧命名空间层级] → prune 以团队历史路径证明旧布局副本并删除（未编辑时），新平铺路径同时交付；编辑过的旧副本保留并告警，避免数据丢失。
- [共享根文档与激活命名空间同名造成覆盖] → 明确沿用 skills/agents 的命名空间覆盖规则并写入文档与测试；希望保留共享版本的用户可使用未声明或不冲突路径。
- [两个激活命名空间同名平铺冲突] → 返回明确错误并保持本地镜像不变，避免不确定交付；与 skills/agents 冲突语义一致。
- [索引读取团队 docs 路径与本地镜像平铺不同] → `entries.source` 专供索引/历史证明，`entries.file` 专供镜像交付，避免混用路径。
- [push 对旧布局与平铺映射歧义] → 优先使用当前解析映射；仅在无映射时回退直接 `docs/<rel>`，并保留 `isTeamaiCopy` 判定。
- [用户级镜像跨团队共享] → 继续只把团队已有且被当前解析映射到的文件当作编辑候选，无法映射的文件不推送。

## Migration Plan

- 无需数据迁移：下一次 `teamai pull` 按新映射写平铺文件并清理可证明的旧层级副本；`teamai doctor` 可提示残留旧文件；`teamai push`/status 识别平铺编辑并映射回团队路径。
- 回滚：回退代码后再次 pull 会重新按旧层级镜像；已清理的旧层级副本若仍在团队仓库历史中可重新交付。

## Open Questions

（无；冲突规则沿用 skills/agents 的激活命名空间覆盖根项、双命名空间冲突语义。）
