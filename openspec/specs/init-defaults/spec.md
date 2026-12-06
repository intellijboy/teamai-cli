# init-defaults Specification

## Purpose

定义 `teamai init` 在成员未提供团队仓库或 AI 工具参数时的默认选择，确保零参数 onboarding 可预测且在无终端环境中也能完成。

## Requirements

### Requirement: 缺省团队仓库

当 `teamai init` 既未收到位置参数 `[repo]` 也未收到 `--repo` 时，系统 MUST 优先使用环境变量 `TEAMAI_REPO_URL`；该变量缺失或为空白时，MUST 在交互式终端提示成员输入配置仓库 URL 并等待输入，MUST NOT 使用任何内置默认仓库。

#### Scenario: 裸命令使用默认仓库

- **WHEN** 成员运行 `teamai init` 且未提供仓库参数，`TEAMAI_REPO_URL` 已设置为一个仓库地址
- **THEN** init 以 `TEAMAI_REPO_URL` 的值作为团队仓库继续执行
- **AND** 不出现要求输入团队仓库的提示

#### Scenario: 无终端时使用默认仓库

- **WHEN** 在没有 TTY 的环境中运行不带仓库参数的 `teamai init`，且 `TEAMAI_REPO_URL` 已设置
- **THEN** init 使用 `TEAMAI_REPO_URL` 作为团队仓库继续执行
- **AND** 不因缺少仓库而报错退出

#### Scenario: 交互式终端提示输入仓库

- **WHEN** 成员在交互式终端运行 `teamai init` 且未提供仓库参数，`TEAMAI_REPO_URL` 缺失
- **THEN** init 在控制台提示成员输入配置仓库 URL 并等待输入
- **AND** 以成员输入的仓库地址作为团队仓库继续执行

#### Scenario: 空输入重新提示

- **WHEN** init 提示输入配置仓库 URL 后，成员直接回车提交空输入
- **THEN** init 再次提示输入配置仓库 URL
- **AND** 不以空值作为团队仓库继续执行

#### Scenario: 非交互环境缺少仓库

- **WHEN** 在没有 TTY 或 `CI` / `TEAMAI_NONINTERACTIVE` 标记的环境中运行不带仓库参数的 `teamai init`，且 `TEAMAI_REPO_URL` 缺失
- **THEN** init 报错退出
- **AND** 错误信息说明可通过 `TEAMAI_REPO_URL` 环境变量或 `--repo` 提供团队仓库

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

显式提供的团队仓库 MUST 覆盖 `TEAMAI_REPO_URL`；`--agent` MUST 覆盖默认工具列表；只显式提供其中一项时，另一项 MUST 仍按缺省规则取值。

#### Scenario: 显式仓库覆盖默认仓库

- **WHEN** 成员运行 `teamai init https://example.com/team/repo`，同时 `TEAMAI_REPO_URL` 设置为另一个地址
- **THEN** init 使用 `https://example.com/team/repo` 作为团队仓库
- **AND** 仍默认初始化 `claude` 与 `opencode`

#### Scenario: 显式工具覆盖默认工具

- **WHEN** 成员运行 `teamai init --agent codex` 且未提供仓库参数
- **THEN** init 按缺省规则取得团队仓库（`TEAMAI_REPO_URL`，或在交互式终端提示输入）
- **AND** 本次 init 的显式工具列表只含 `codex`，不因默认值额外启用 `claude` 或 `opencode`

#### Scenario: 两项都显式提供

- **WHEN** 成员同时提供团队仓库与 `--agent`
- **THEN** init 只使用成员提供的仓库与工具
- **AND** 不读取 `TEAMAI_REPO_URL`，也不出现仓库输入提示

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

`teamai init --help` MUST 说明仓库缺省时优先读取 `TEAMAI_REPO_URL`、缺失时由成员在终端输入，以及 `--agent` 缺省时默认初始化的工具。

#### Scenario: 查看帮助

- **WHEN** 成员运行 `teamai init --help`
- **THEN** `[repo]` 与 `--agent` 的说明分别包含 `TEAMAI_REPO_URL` 与交互输入提示的说明，以及默认工具列表
