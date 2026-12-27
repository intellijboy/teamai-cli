# Proposal

## Why

团队仓库中声明为 `resources.docs` 的角色/项目命名空间（如 `docs/dev/`）目前被 `teamai pull` 原样镜像到本地 `sharing.docs.localDir`，导致业务项目本地 docs 多出 `dev` 等命名空间层级，文档路径与 skills、agents 的平铺交付不一致。需要改为交付时剥离已声明的命名空间目录名，把文件平铺到本地 docs 根目录（例如 `docs/dev/knowledge/a.md` 交付为 `<localDir>/knowledge/a.md`），同时保持命名空间激活过滤、成员文件保护、prune/withdraw、push/status/doctor 识别与文档/测试的一致性。

## What Changes

- **BREAKING**：已声明 docs 命名空间中激活的文件在交付到本地 docs 镜像时剥离命名空间目录层级；未声明的顶层目录与共享根文件保持原相对路径（例如 `docs/guide/x.md` 仍交付为 `guide/x.md`）。
- 按角色/项目激活过滤保持不变：未激活声明命名空间的文档不交付；已有本地副本（包括旧版带命名空间层级的路径与平铺路径）在仍匹配团队版本时被撤回/清理，成员编辑过的副本保留并告警。
- 命名空间冲突遵循 skills/agents 的命名空间规则：激活命名空间文件覆盖同平铺路径的共享根文档；两个激活命名空间提供同一平铺路径时视为交付冲突，pull 的 docs 同步失败且不覆盖本地镜像。
- 成员自有文件、目录/链接防护与原子替换备份逻辑保持不变；prune 需要识别新平铺路径、旧命名空间层级残留与已删除团队文档的团队历史版本。
- `teamai push` 与 `teamai status` 识别镜像中的平铺文件并映射回原始团队路径 `docs/<ns>/<rel>`（共享文档映射为 `docs/<rel>`）进行推送；`teamai doctor` 按平铺后的期望集合检查缺失/陈旧/成员保留文件，并给出正确的团队路径提示；`recall` 索引与 `benchmark team-without` 的 docs 覆盖判断使用同一解析结果。
- `teamai uninstall` 清理本地 docs 镜像时识别平铺交付的团队文档。
- 同步更新英文/中文指南与 `skill-data/` 说明，并补充覆盖解析、pull/prune/withdraw、push/status/doctor 与冲突的测试。

## Capabilities

### New Capabilities

- `docs-delivery`: 定义团队文档资源的命名空间解析、平铺交付、冲突规则、清理/撤回、成员文件保护以及 push/status/doctor/recall 识别的契约。

### Modified Capabilities

（无）

## Impact

- 代码：`src/resources/docs.ts`、`src/resource-namespaces.ts`、`src/resources/desired.ts`、`src/pull.ts`、`src/push.ts`、`src/status.ts`、`src/doctor-delivery.ts`、`src/uninstall.ts`、`src/benchmark/team-without.ts`、`src/utils/search-index.ts`（若索引入参调整）。
- 文档与运行时指引：`docs/guide/sharing.md`、`docs/guide/zh-CN/sharing.md`、`docs/guide/benchmarks.md` 及中文对应页（若覆盖说明受影响）、`skill-data/setup/references/manage-admin.md`、`skill-data/core/SKILL.md`，以及相关 `docs/dev/`/设计说明（如有必要）。
- 测试与验证：新增 docs 交付测试覆盖命名空间平铺、激活过滤、冲突、成员保护、旧布局清理、push/status/doctor/recall 映射；在隔离真实 CLI 环境验证 pull/push/status/doctor/uninstall。
