# Design

## Context

见 `proposal.md` 的 Why。当前 `teamai init` 在普通 git 路径上通过 `resolveInitRepo` 取得仓库，为空时调用交互式提问；无 TTY 则报错。`--agent` 为空时，工作区 scope 会走交互式工具选择，非交互则什么工具都不启用。`--self`/`.` 与 `--http` 在进入普通路径前已分派，因此默认仓库不能无条件套用。

相关实现：

- `src/init.ts`：`init()` 是三个入口（HTTP、self、普通 git）的分派点；`initHttp()` 与 `initSelfMode()` 各自解析 `options.agent`。
- `src/index.ts`：`teamai init` 的 commander 参数与帮助文本。
- `src/known-agents.ts`：`normalizeAgentList()` 负责去重与逗号拆分。

## Goals / Non-Goals

**Goals:**

- 缺省 repo 与缺省 agent 在三条 init 路径上表现一致，且可被显式参数逐项覆盖。
- 默认值集中定义，测试可直接断言，不散落在 CLI action 与库函数中。

**Non-Goals:**

- 不新增 Gitee provider。默认仓库按现有 host 解析走 generic `git` provider，不改变 PR/MR 行为。
- 不改变 self 模式与 HTTP 模式的仓库来源，也不改变 `--http`/`--self` 与其它 flag 的互斥校验。
- 不引入配置文件或环境变量来覆盖默认值；本次需求是内置默认。

## Decisions

### 默认值常量与入口归一化

在 `src/init.ts` 定义并导出：

- `DEFAULT_INIT_REPO = 'https://gitee.com/ijboy/dry-martine-harness'`
- `DEFAULT_INIT_AGENTS = ['claude', 'opencode']`

同时导出两个纯函数，和现有的 `resolveInitRepo()` 一样可直接单测：

- `initRepoOrDefault(positional, repoFlag)`：先走 `resolveInitRepo()` 的冲突校验，结果为空时返回 `DEFAULT_INIT_REPO`。
- `initAgentsOrDefault(agent)`：`normalizeAgentList(agent)` 非空时原样返回，否则返回 `DEFAULT_INIT_AGENTS` 的副本。

在 `init()` 分派到 HTTP / self / 普通路径之前，用 `initAgentsOrDefault()` 对 `options` 的 agent 做一次归一化。这样三条路径都复用同一份默认，无需在每个函数内重复判断；显式传入的 agent 原样保留。

默认 repo 只在普通 git 路径的 Step 1 应用，调用 `initRepoOrDefault()`。self 路径在此之前已由 `--self`/`.` 分派，HTTP 由 `--http` 分派，因此不会被默认 repo 影响。

考虑过的替代方案：

- 把默认 repo 放进 `resolveInitRepo()`：该函数语义会从“解析用户输入”变成“解析用户输入或内置默认”，且无法表示“未提供”，测试与复用都更模糊。不采用。
- 在 commander action 中注入默认：默认只对 CLI 生效，直接调用 `init()` 的测试与内部调用拿不到默认，行为分叉。不采用。

### 默认 agent 的顺序

`DEFAULT_INIT_AGENTS` 顺序固定为 `claude`、`opencode`。`adoptAgentTool()` 取第一个可启动的工具写入 `ai.tool`，因此首次 init 且配置未指定 `ai.tool` 时会选中 `claude`；已有 `ai.tool` 的设置保持不变。顺序因此是契约的一部分，测试需固定它。

### 归一化“未提供”而非“空值”

`--agent` 的空字符串或纯逗号输入经 `normalizeAgentList` 后同样为空，会落入默认值。这与“未提供”在可观察行为上等价，避免为 commander 的空数组默认值再加一层来源标记。

### 帮助与文档

`src/index.ts` 中 `[repo]` 与 `--agent` 的描述补上默认值；`docs/guide/getting-started.md`、`member-guide.md` 与对应中文页，以及 `skill-data/setup/` 的 join-member 指引同步说明零参数 init 的默认行为。

## Risks / Trade-offs

- [默认仓库是团队专属地址] → 这是本次 fork 的明确需求；常量集中在 `init.ts`，后续换地址只改一处。
- [Gitee 走 generic git，无法自动开 PR/MR] → 在文档中说明默认仓库使用现有 Git 认证；需要 MR 流程时成员显式传 `--provider` 或团队后续增加 Gitee provider。
- [默认 agent 会追加到已有 enabledAgents] → 与现有 `--agent` 的 additive 语义一致；re-init 的覆盖确认与 `--force` 守卫不变。
- [无 TTY 下默认 repo 仍需可访问的凭据] → 失败时沿用现有 git/provider 错误，不新增静默降级。
