# docs-delivery Specification

## Purpose

定义团队文档资源在 pull、push、status、doctor、recall 与 uninstall 中的命名空间解析、平铺交付、冲突、清理与成员文件保护契约，确保已声明 docs 命名空间不再在本地 docs 镜像中产生额外目录层级。

## Requirements

### Requirement: 剥离已声明的 docs 命名空间并平铺交付

角色或项目在 `resources.docs` 中声明的顶层 `docs/<ns>/` 目录 MUST 在交付到本地 docs 镜像时剥离 `<ns>` 这一层，将其中文件平铺到镜像根目录下的相对路径（如 `docs/dev/knowledge/a.md` 交付为 `<localDir>/knowledge/a.md`）；该规则适用于激活的命名空间，并大小写不敏感地匹配声明与实际目录。

#### Scenario: 激活命名空间的文档被平铺
- **WHEN** 角色或项目的文档命名空间 `dev` 处于激活状态，团队仓库有 `docs/dev/knowledge/a.md`，成员执行 `teamai pull`
- **THEN** 本地 docs 镜像写入 `knowledge/a.md`，不创建 `dev/knowledge/a.md`

#### Scenario: 命名空间内多级目录只剥离第一层
- **WHEN** 激活命名空间 `dev` 下有 `docs/dev/a/b/c.md`
- **THEN** 本地镜像路径为 `a/b/c.md`

#### Scenario: 大小写不同的命名空间目录
- **WHEN** 声明命名空间为 `Frontend` 而磁盘目录为 `docs/frontend/guide.md`
- **THEN** pull 仍将其识别为声明的命名空间并平铺为 `guide.md`

### Requirement: 保留共享文档与未声明目录的原相对路径

不在任何角色或项目 `resources.docs` 声明中的顶层目录以及 `docs/` 根文件 MUST 保持原来的相对路径交付，不进行命名空间剥离。

#### Scenario: 未声明的顶层目录保持原样
- **WHEN** 团队仓库有 `docs/guide/intro.md` 且 `guide` 未被任何角色或项目声明为 docs 命名空间
- **THEN** 本地镜像路径为 `guide/intro.md`

#### Scenario: docs 根目录文件保持原样
- **WHEN** 团队仓库有 `docs/README.md`
- **THEN** 本地镜像路径为 `README.md`

### Requirement: 按角色与项目激活过滤文档

只有激活的已声明 docs 命名空间 MUST 被交付；未激活命名空间的文档 MUST NOT 出现在本地镜像期望交付集合中，也不得因平铺路径与共享文档相同而影响共享文档。

#### Scenario: 未激活命名空间不交付
- **WHEN** 命名空间 `dev` 已声明但当前成员角色/项目未激活它，团队仓库有 `docs/dev/knowledge/a.md`
- **THEN** pull 不交付 `knowledge/a.md` 作为该命名空间的文档；无其他来源时本地镜像不包含该文件

#### Scenario: 共享根文档不受未激活命名空间影响
- **WHEN** 有共享文档 `docs/knowledge/a.md` 且 `dev` 未激活、另有 `docs/dev/knowledge/a.md`
- **THEN** 本地镜像交付共享版本 `knowledge/a.md`，不被未激活命名空间内容替换或移除

### Requirement: 撤回未激活命名空间与旧布局副本

pull MUST 清理未激活命名空间之前在本地镜像中留下的副本：与团队当前或历史版本一致的平铺副本以及旧版命名空间层级副本被删除；被成员编辑过的副本保留并给出警告。清理 MUST NOT 删除当前期望交付的其他文档或成员自有文件。

#### Scenario: 撤回未激活命名空间的平铺副本
- **WHEN** 成员曾激活 `dev` 并收到 `knowledge/a.md`，随后不再激活 `dev` 并执行 `teamai pull`，本地副本与团队版本一致
- **THEN** `knowledge/a.md` 被删除

#### Scenario: 编辑过的未激活副本保留并告警
- **WHEN** 成员编辑了来自未激活命名空间 `dev` 的本地 `knowledge/a.md` 后执行 `teamai pull`
- **THEN** 该文件保留并输出警告，说明其属于未激活的 docs 命名空间

#### Scenario: 清理旧命名空间层级副本
- **WHEN** 旧版本交付的本地镜像存在 `dev/knowledge/a.md` 且内容匹配团队 `docs/dev/knowledge/a.md` 的历史版本，新版本执行 `teamai pull`
- **THEN** 旧路径被移除，且新平铺路径 `knowledge/a.md` 按新规则交付

### Requirement: 命名空间覆盖与冲突规则

已激活命名空间的文档 MUST 覆盖同平铺路径的共享根文档（与 skills、agents 的激活命名空间覆盖根规则一致）；两个不同的激活命名空间提供相同平铺路径时 MUST 视为交付冲突，pull 的 docs 同步失败并保持本地镜像不变。无角色/项目过滤（legacy）时所有已声明命名空间均视为激活并应用同一规则。

#### Scenario: 激活命名空间覆盖共享文档
- **WHEN** 团队仓库同时有 `docs/guide/a.md` 和 `docs/dev/guide/a.md`，`dev` 已激活，执行 `teamai pull`
- **THEN** 本地镜像 `guide/a.md` 使用 `docs/dev/guide/a.md` 的内容

#### Scenario: 两个激活命名空间冲突
- **WHEN** 激活的命名空间 `dev` 和 `life` 都提供 `knowledge/a.md`
- **THEN** pull 的 docs 同步失败并报告两个团队路径的冲突，不部分覆盖本地镜像

#### Scenario: legacy 模式应用同一规则
- **WHEN** 团队没有角色或项目过滤，存在声明的 `dev`、`life` 命名空间及共享文档
- **THEN** 所有声明的命名空间都按激活处理，平铺并遵循覆盖与冲突规则

### Requirement: 保持成员文件与链接保护

交付与清理 MUST 保留镜像中成员自有的文件、目录、隐藏项与符号链接；不得穿过本地链接写入、覆盖或删除目标内容。文件与目录类型冲突时 MUST 采用备份后替换的原子流程，并在失败时恢复旧内容。

#### Scenario: 成员自有文件不被覆盖
- **WHEN** 本地镜像 `knowledge/a.md` 是成员自有内容（不是任何团队版本），团队有 `docs/dev/knowledge/a.md` 且 `dev` 激活
- **THEN** pull 保留成员文件并告警，不写入团队文档

#### Scenario: 隐藏文件与链接保留
- **WHEN** 本地镜像存在隐藏文件或目录符号链接
- **THEN** pull 不修改、不穿越链接、不删除它

#### Scenario: 平铺路径的类型冲突
- **WHEN** 本地 `knowledge/a.md` 是目录而团队文档是文件（或相反），且原内容属于团队版本
- **THEN** pull 通过暂存备份完成替换，失败时恢复原内容

### Requirement: prune 与交付旧路径清理

pull MUST 清理本地镜像中不再由当前期望集合交付的可见文件：团队已删除的文档仅在其内容匹配该文档当前或历史团队版本时删除；其他本地文件保留；空目录清理保持现有规则；旧命名空间层级残留按团队历史路径判定；重复执行 pull 幂等。

#### Scenario: 团队删除的平铺文档被清理
- **WHEN** 团队删除了原交付为本地 `knowledge/a.md` 的 `docs/dev/knowledge/a.md`，本地内容匹配历史版本
- **THEN** pull 删除本地 `knowledge/a.md`

#### Scenario: 成员编辑过的已删除文档保留
- **WHEN** 团队删除了文档但本地副本已被成员修改
- **THEN** pull 保留该文件并输出说明

#### Scenario: 第二次 pull 幂等
- **WHEN** 完成一次交付与清理后再次执行 `teamai pull`
- **THEN** 平铺文件结构与内容不发生变化

### Requirement: push 与 status 识别平铺后的镜像编辑

`teamai push` 与 `teamai status` MUST 识别本地镜像中的平铺文件编辑，并把其映射回原始团队路径 `docs/<ns>/<rel>`（共享文档为 `docs/<rel>`）作为推送目标；与团队当前或历史版本相同的副本 MUST NOT 被当作编辑；无法映射到团队文档的成员文件不推送。

#### Scenario: 编辑平铺的命名空间文档
- **WHEN** 成员编辑了由 `docs/dev/knowledge/a.md` 交付的本地 `knowledge/a.md`，执行 `teamai push`
- **THEN** 扫描得到 `relativePath` 为 `docs/dev/knowledge/a.md` 的 modified 项并推送到该团队路径

#### Scenario: status 显示本地未推送的文档编辑
- **WHEN** 同上编辑存在，成员执行 `teamai status`
- **THEN** `Local resources not yet pushed` 中报告 docs 的新/修改项

#### Scenario: 团队版本副本不提议推送
- **WHEN** 本地 `knowledge/a.md` 与团队 `docs/dev/knowledge/a.md` 的当前或历史版本字节相同
- **THEN** push/status 不把它列为编辑

#### Scenario: 无法映射的成员文档不推送
- **WHEN** 用户级镜像中存在团队仓库没有对应文档的文件
- **THEN** scanLocalForPush 不返回该项

### Requirement: doctor 识别平铺交付

`teamai doctor` MUST 使用与 pull 相同的平铺期望集合：报告缺失的期望平铺文件、不再期望的陈旧本地文件（包括旧命名空间层级残留）以及被成员保留的冲突文件，并给出正确的团队路径与 `teamai push --file ... --path docs/<team-path>` 提示；未激活命名空间的文档不被误报为缺失。

#### Scenario: 缺失平铺文档报告
- **WHEN** 团队有激活命名空间文档 `docs/dev/knowledge/a.md` 但本地镜像缺少 `knowledge/a.md`
- **THEN** doctor 的 `Team docs delivered` 检查失败并列出缺失的平铺路径，运行 `teamai pull --force` 可恢复

#### Scenario: 旧命名空间层级残留被视为陈旧
- **WHEN** 本地镜像仍保留可清理的 `dev/knowledge/a.md` 旧路径
- **THEN** doctor 报告其为陈旧文档

#### Scenario: 推送提示使用原始团队路径
- **WHEN** 本地平铺 `knowledge/a.md` 是成员对 `docs/dev/knowledge/a.md` 的编辑
- **THEN** doctor 的修复提示给出 `--path docs/dev/knowledge/a.md`，而非 `docs/knowledge/a.md`

### Requirement: recall 索引与基准覆盖判断保持一致

recall 搜索索引 MUST 继续索引当前激活的团队 docs（使用团队仓库相对路径，不因本地平铺而丢失路径或索引未激活文档）；`benchmark team-without` 的 docs 覆盖判断 MUST 使用同一命名空间解析、平铺与撤回规则识别被 withheld 或被覆盖的文档路径。

#### Scenario: recall 索引包含激活命名空间文档
- **WHEN** `dev` 激活且团队有 `docs/dev/knowledge/a.md`
- **THEN** 搜索索引包含该文档，其团队路径/标识保持为 `docs/dev/knowledge/a.md`（或对应的 docs 相对路径），未激活命名空间文档不进入索引

#### Scenario: 基准覆盖判断识别未激活命名空间
- **WHEN** 任务的 `covers` 指向未激活 docs 命名空间下的文件
- **THEN** `team-without` 报告该文档被角色/项目过滤 withheld，与其他资源的命名空间判断一致

### Requirement: uninstall 清理平铺交付的文档

`teamai uninstall` 移除本地 docs 镜像时 MUST 识别平铺路径对应的团队文档版本（包括命名空间文档映射后的历史路径），仅删除可证明为 teamai 的文档，成员自有文件保留并命名。

#### Scenario: 卸载清理平铺团队文档
- **WHEN** 本地镜像有平铺的 `knowledge/a.md`，内容匹配团队 `docs/dev/knowledge/a.md` 的历史版本，执行 `teamai uninstall`
- **THEN** 该文件被删除，镜像中仅剩成员自有文件

### Requirement: 用户文档说明平铺交付

英文与中文指南及 `skill-data/` MUST 说明已声明 docs 命名空间在本地镜像中的平铺路径、push/status 映射回原始团队路径以及未激活命名空间的撤回行为，不保留“docs 原样镜像命名空间层级”的旧说法。

#### Scenario: 文档与新行为一致
- **WHEN** 用户阅读 `docs/guide/sharing.md`、对应中文页或相关 skill-data 说明
- **THEN** 文档说明 `docs/<ns>/...` 平铺为本地 `<rel>`、编辑按 `docs/<ns>/<rel>` 推送，且与实现一致
