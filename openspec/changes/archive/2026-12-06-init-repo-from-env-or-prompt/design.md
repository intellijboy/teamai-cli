# Design

## Context

`teamai init` 目前在 `initRepoOrDefault`（`src/init.ts`）里同步地把缺省仓库解析为常量 `DEFAULT_INIT_REPO`。主流程在 `--http`、`--self`、`.` 三种模式分流之后才调用它，所以改动只作用于“普通 git 仓库 init”。提示能力已有现成的 `askQuestion` / `isInteractive`（`src/utils/prompt.ts`），非交互时无默认值的 `askQuestion` 会抛错。

## Goals / Non-Goals

**Goals:**

- 让仓库来源按“显式参数 → `TEAMAI_REPO_URL` → 终端输入”的单一顺序解析。
- 非交互且两种来源都没有时，给出可操作的错误，而不是静默走内置仓库。
- 保持 `--http`、`--self`、`.` 与 `--agent` 缺省逻辑不变。

**Non-Goals:**

- 不改变 `teamai init` 之外任何命令的仓库解析。
- 不把 `TEAMAI_REPO_URL` 持久化到全局环境或 shell 配置。
- 不在本次变更中处理重新 init 时从既有 config 继承仓库。

## Decisions

### 在 `initRepoOrDefault` 内按顺序解析，并改为异步

保留这个导出函数作为唯一的仓库缺省解析点，签名改为 `Promise<string>`：先 `resolveInitRepo(positional, repoFlag)`，有值即返回；否则读 `process.env.TEAMAI_REPO_URL?.trim()`，非空即返回；否则提示。这样显式参数的冲突检测与优先级仍集中在一处，测试也只需覆盖这一个函数。

替代方案是把 env/提示逻辑内联到 init 主流程，但会让主流程更长且难以单测，放弃。

### 空白环境变量视为未设置

`TEAMAI_REPO_URL` 只取 `trim()` 后的非空值；空白字符串继续走提示分支，避免把空仓库传给 provider。

### 交互判断复用 `isInteractive`，提示循环直到非空

非交互时直接抛出带解决方式的错误（设置 `TEAMAI_REPO_URL` 或传 `--repo`），不调用 `askQuestion`，避免依赖其通用的 “Cannot prompt” 文案。交互时用 `askQuestion('Team repo URL: ')`，对空输入循环重问。判定沿用 `isInteractive`，即无 TTY 或 `CI` / `TEAMAI_NONINTERACTIVE` 时视为不可交互；`--force` 不视为非交互，因为终端仍在人面前，只是跳过了覆盖确认。

### 删除 `DEFAULT_INIT_REPO`

没有调用方后删除常量，避免留下一个不会再被读取的“默认仓库”。帮助文本从“默认地址”改为说明 `TEAMAI_REPO_URL` 与终端输入。

## Risks / Trade-offs

- [非交互脚本裸跑 init 从“可用”变为“报错”] → 这是本次有意的 **BREAKING** 行为；错误信息直接给出 `TEAMAI_REPO_URL` 与 `--repo` 两种修复方式。
- [提示输入无法被自动化测试覆盖] → 单元测试用 `vi.stubEnv` 覆盖 env 分支与显式参数分支，提示分支通过 mock `askQuestion` / 非交互抛错断言；真实交互留给手工验证记录。
- [重新 init 且交互输入错误 URL] → 后续 `provider.parseRepoInput` 仍会校验并报错退出，与显式传入非法 URL 的行为一致。
