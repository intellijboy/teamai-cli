# Tasks

## 1. Docs 命名空间解析与平铺映射

- [x] 1.1 在 `src/resource-namespaces.ts` / `src/resources/docs.ts` 增加 docs 命名空间解析：读取所有 roles/projects 的 `resources.docs` 声明，按 `declaredDirectories`/`isActiveNamespace` 处理大小写与声明目录所有权；无角色/项目过滤的 legacy 模式仍读取声明并将所有已声明命名空间视为激活；返回激活、未激活与已声明集合（manifest 读取失败沿用现有 fail 语义）。验证：`npm run typecheck` 通过，新增单元测试覆盖声明/激活/大小写/legacy。
- [x] 1.2 重构 `resolveDesiredDocs` 为文件级 `entries: { source, file, namespace? }`（保留按 `file` 排序的 `files` 与 `withheld`）：激活声明命名空间剥离顶层目录名、共享根与未声明目录保持原路径；激活命名空间覆盖同平铺路径的共享根文档，双激活命名空间同平铺路径返回明确冲突错误；更新所有调用方签名（`resolveDocsForDirectory`、`pull.ts`、`benchmark/team-without.ts`）。验证：单元测试覆盖平铺、共享保留、覆盖与冲突。

## 2. Pull 交付、成员保护与 prune/withdraw

- [x] 2.1 改造 `pullDocs`/`copyDocs`/`findDocConflicts`：按 `entries` 映射逐文件复制（含隐藏/草稿过滤、原子替换备份与回滚、类型冲突处理、不穿越本地链接），保持成员自有文件/目录/隐藏项/链接保护；成员判定 `membersDocs` 使用平铺目标与团队源路径/历史候选映射；`deliveredDocFiles` 与 recorder 输出平铺绝对路径。验证：新增测试覆盖平铺写入、成员文件保留、链接/隐藏项、类型冲突恢复与 `.git/info/exclude` 路径。
- [x] 2.2 改造 `pruneDocs`、`isPrunableDoc`、`isMembersDocDirectory`、`wasTeamDocFile`、`describeKeptRemovedDoc`、`listStaleDocDirectories` 及 `withdrawInactiveNamespaces`：用历史路径候选（直接 `docs/<rel>` 与声明命名空间 `docs/<ns>/<rel>`）证明新旧布局团队副本；清理旧命名空间层级残留和团队删除文档，保留编辑后的成员副本并告警；撤回未激活命名空间平铺副本且不删除当前期望交付文件；重复 pull 幂等。验证：单元测试覆盖旧布局迁移、未激活撤回/保留编辑副本、已删除文档清理与二次 pull 幂等。

## 3. Push / Status / Doctor / Recall / Benchmark / Uninstall 一致性

- [x] 3.1 更新 `DocsHandler.scanLocalForPush`：建立平铺 `file → docs/<source>` 映射进行 tracked/`isTeamaiCopy` 判定与 `relativePath` 输出，保留直接 `docs/<rel>` 回退并去重；`teamai status` 通过现有扫描路径识别平铺编辑。验证：单元测试覆盖命名空间平铺文件编辑映射到 `docs/<ns>/<rel>`、共享文档映射 `docs/<rel>`、团队版本副本跳过、无映射用户文件不推送。
- [x] 3.2 更新 `src/doctor-delivery.ts` 的 `buildDocsCheck` 与 `keptDocNotes`：基于平铺期望 `entries` 检查缺失/陈旧（含旧层级残留）/成员保留项，未激活命名空间不误报缺失，修复提示使用原始团队路径 `--path docs/<team-path>`；验证：单元测试覆盖缺失平铺文档、旧路径陈旧、提示路径与未激活命名空间。
- [x] 3.3 更新 `src/pull.ts` 与 `src/resources/desired.ts` 的 recall 索引入参为 `entries.source`（团队 docs 相对路径），保持激活过滤且不丢失命名空间路径；更新 `src/benchmark/team-without.ts` 使用新解析结果识别 withheld 与覆盖关系；更新 `src/uninstall.ts`/`removeTeamDocs` 清理平铺交付的团队文档并保留成员文件。验证：相关单测/`npm run typecheck` 通过，覆盖索引路径、benchmark 覆盖与 uninstall。

## 4. 文档与运行时指引同步

- [x] 4.1 更新 `docs/guide/sharing.md` 与 `docs/guide/zh-CN/sharing.md` 的 Docs 章节：声明命名空间文档在本地镜像中平铺、push/status 映射回 `docs/<ns>/<rel>`、未激活命名空间撤回与编辑保留行为；同步 `skill-data/setup/references/manage-admin.md`、`skill-data/core/SKILL.md`，并检查 `docs/guide/benchmarks.md`/中文页中 docs 覆盖说明是否需调整。验证：英文/中文指南与实现一致，`node scripts/check-docs.mjs` 通过。

## 5. 验证

- [x] 5.1 针对变动文件运行 type-aware oxlint 与相关单元测试（`npx vitest run src/__tests__/...`）；在 Windows 运行 `npm run test:windows`，并运行 `npm run typecheck`。验证：全部通过并记录结果。
- [x] 5.2 在隔离 HOME/项目/团队仓库的真实 CLI 环境（Windows 无法使用 verify world）验证：团队 docs 含声明命名空间与共享文档时 pull 平铺交付与旧布局清理、编辑未激活命名空间副本被保留/撤回语义、push/status 识别平铺编辑并映射团队路径、doctor 检查、uninstall 清理；记录真实 CLI 输出供 PR 使用。

## Workflow follow-up

- Archive the change after review requirements are satisfied and implementation is verified.
