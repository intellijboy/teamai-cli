# init-defaults Specification

## Purpose

定义 `teamai init` 在成员未提供团队仓库或 AI 工具参数时的默认选择，确保零参数 onboarding 可预测且在无终端环境中也能完成。

## Requirements

### Requirement: 缺省团队仓库

当 `teamai init` 既未收到位置参数 `[repo]` 也未收到 `--repo` 时，系统 MUST 使用内置默认仓库 `https://gitee.com/ijboy/dry-martine-harness`，MUST NOT 要求成员输入仓库，也 MUST NOT 因缺少仓库而终止。

#### Scenario: 裸命令使用默认仓库

- **WHEN** 成员在没有任何仓库参数的情况下运行 `teamai init`
- **THEN** init 以 `https://gitee.com/ijboy/dry-martine-harness` 作为团队仓库继续执行
- **AND** 不出现要求输入团队仓库的提示

#### Scenario: 无终端时使用默认仓库

- **WHEN** 在没有 TTY 的环境（如 CI 或 agent 沙箱）中运行不带仓库参数的 `teamai init`
- **THEN** init 使用默认仓库继续执行
- **AND** 不因缺少仓库而报错退出

### Requirement: 缺省 AI 工具

当 `teamai init` 未收到 `--agent` 时，系统 MUST 默认初始化 `claude` 与 `opencode` 两个 AI 工具，MUST NOT 弹出交互式工具选择。

#### Scenario: 裸命令默认初始化两个工具

- **WHEN** 成员运行 `teamai init` 且未提供 `--agent`
- **THEN** 本地配置启用 `claude` 与 `opencode`
- **AND** 不出现询问要初始化哪些工具的交互提示

#### Scenario: 无终端时默认初始化两个工具

- **WHEN** 在没有 TTY 的环境中运行 `teamai init` 且未提供 `--agent`
- **THEN** 本地配置启用 `claude` 与 `opencode`
- **AND** init 不因无法进行工具选择而跳过工具初始化

### Requirement: 显式参数优先

显式提供的团队仓库与 `--agent` MUST 分别覆盖对应默认值；只显式提供其中一项时，另一项 MUST 仍取默认值。

#### Scenario: 显式仓库覆盖默认仓库

- **WHEN** 成员运行 `teamai init https://example.com/team/repo` 且未提供 `--agent`
- **THEN** init 使用 `https://example.com/team/repo` 作为团队仓库
- **AND** 仍默认初始化 `claude` 与 `opencode`

#### Scenario: 显式工具覆盖默认工具

- **WHEN** 成员运行 `teamai init --agent codex` 且未提供仓库参数
- **THEN** init 使用默认仓库
- **AND** 本次 init 的显式工具列表只含 `codex`，不因默认值额外启用 `claude` 或 `opencode`

#### Scenario: 两项都显式提供

- **WHEN** 成员同时提供团队仓库与 `--agent`
- **THEN** init 只使用成员提供的仓库与工具
- **AND** 不应用任何默认值

### Requirement: 默认值的适用边界

默认仓库 MUST NOT 改变 `--http`、`--self` 或位置参数 `.` 的仓库语义；在这些路径中，仓库仍由成员指定，而 agent 缺省时 MUST 取默认工具。

#### Scenario: self 模式

- **WHEN** 成员运行 `teamai init --self` 且未提供 `--agent`
- **THEN** 当前 git 仓库作为团队仓库
- **AND** 默认初始化 `claude` 与 `opencode`

#### Scenario: 当前目录作为团队仓库

- **WHEN** 成员运行 `teamai init .` 且未提供 `--agent`
- **THEN** 当前目录的 git 仓库作为团队仓库
- **AND** 默认初始化 `claude` 与 `opencode`

#### Scenario: HTTP 模式

- **WHEN** 成员运行 `teamai init --http <url>` 且未提供 `--agent`
- **THEN** 该 HTTP 地址作为团队仓库
- **AND** 默认初始化 `claude` 与 `opencode`

### Requirement: 默认值可被帮助文本发现

`teamai init --help` MUST 说明仓库缺省时使用的默认地址，以及 `--agent` 缺省时默认初始化的工具。

#### Scenario: 查看帮助

- **WHEN** 成员运行 `teamai init --help`
- **THEN** `[repo]` 与 `--agent` 的说明分别包含默认仓库地址与默认工具列表
