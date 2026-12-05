# Tasks

## 1. 默认解析与 init 入口

- [x] 1.1 在 `src/init.ts` 定义并导出 `DEFAULT_INIT_REPO`、`DEFAULT_INIT_AGENTS`、`initRepoOrDefault()`、`initAgentsOrDefault()`；运行 `npm run typecheck` 通过。
- [x] 1.2 在 `init()` 分派 HTTP / self / 普通路径之前，用 `initAgentsOrDefault()` 归一化 `options.agent`；验证显式 `--agent codex` 仍只启用 `codex`，缺省时三条路径都得到 `claude` 与 `opencode`。
- [x] 1.3 普通 git 路径的仓库解析改用 `initRepoOrDefault()`；验证 `--self`、位置参数 `.` 与 `--http` 仍使用各自指定的仓库，不受默认仓库影响。
- [x] 1.4 新增 `src/__tests__/init-defaults.test.ts`，覆盖缺省 repo、缺省 agent、显式覆盖、空字符串视为缺省；运行 `npx vitest run src/__tests__/init-defaults.test.ts` 通过。

## 2. CLI 帮助文本

- [x] 2.1 更新 `src/index.ts` 中 `[repo]`、`--repo` 与 `--agent` 的说明，写明默认仓库地址与默认工具列表；运行 `npm run build && node dist/index.js init --help`，确认输出包含两者。
- [x] 2.2 更新 `--http` 的说明，指明未提供 `--agent` 时同样使用默认工具；查看帮助输出确认措辞准确。

## 3. Guides 与 skill-data

- [x] 3.1 更新 `docs/guide/getting-started.md` 与 `docs/guide/zh-CN/getting-started.md`，说明零参数 `teamai init` 的默认仓库与默认工具；对照两页确认默认值一致。
- [x] 3.2 更新 `docs/guide/member-guide.md` 与 `docs/guide/zh-CN/member-guide.md` 中涉及首次 init 的段落；确认不再要求新成员必须先准备仓库地址。
- [x] 3.3 更新 `skill-data/setup/SKILL.md`、`skill-data/setup/references/join-member.md` 与 `skill-data/core/references/commands.md`，使 agent 知道缺省值；grep 旧措辞确认无残留。
- [ ] 3.4 运行 `npm run lint`，确认 `scripts/check-docs.mjs` 的文档检查通过。**（阻塞：`oxlint` 通过，但 `check-docs` 的 drivers 文档漂移是仓库基线问题，主目录同样失败；与本次改动无关，按用户决定接受并在 PR 记录。）**

## 4. 真实 CLI 验证

- [x] 4.1 运行 `npm run build`，按 `npm run -s verify -- help` 创建一个 world，在 world 中运行裸 `teamai init`，确认配置使用默认仓库且 `enabledAgents` 含 `claude` 与 `opencode`；保存命令输出作为 PR 验证记录。
- [x] 4.2 在非 TTY 的 world 中运行裸 `teamai init`，确认不需要输入即可完成，且默认值同样生效；保存输出。
- [x] 4.3 在独立 world（或加 `--force`）中分别运行 `teamai init --agent codex` 与 `teamai init <一个可访问的仓库 URL>`，确认只有对应项被显式覆盖；保存输出。
- [ ] 4.4 运行 `npm run typecheck`、`npm run lint` 与 `npx vitest run src/__tests__/init-defaults.test.ts`，确认全部通过并记录结果。**（阻塞：`typecheck` 与 7/7 单测通过，`oxlint` 通过；`npm run lint` 仅因上述 `check-docs` drivers 基线失败，按用户决定接受。）**

## Workflow follow-up

- 代码评审与 PR 要求满足后，归档该 change 并验证归档结果。
