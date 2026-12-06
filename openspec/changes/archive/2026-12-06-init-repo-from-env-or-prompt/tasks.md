# Tasks

## 1. 仓库缺省解析

- [x] 1.1 将 `src/init.ts` 的 `initRepoOrDefault` 改为异步解析：显式参数优先，其次 `process.env.TEAMAI_REPO_URL`（trim 后非空），否则交互提示并在空输入时重问；非交互时抛出说明 `TEAMAI_REPO_URL` / `--repo` 的错误；删除 `DEFAULT_INIT_REPO`。
- [x] 1.2 在 init 主流程 Step 1 中 `await` 新的解析函数，并确认 `--http`、`--self`、`.` 分支不受影响。验证：`npm run typecheck`。
- [x] 1.3 更新 `src/__tests__/init-defaults.test.ts`，覆盖：显式位置参数 / `--repo` 优先于环境变量、环境变量取值、空白环境变量、非交互缺值报错、提示空输入重问（mock `askQuestion`）。验证：`npx vitest run src/__tests__/init-defaults.test.ts`。

## 2. 帮助文本与文档

- [x] 2.1 更新 `src/index.ts` 中 `teamai init` 的 `[repo]` 与 `--repo` 帮助文本，改为说明 `TEAMAI_REPO_URL` 与终端输入。验证：`npm run build` 后 `node dist/index.js init --help` 显示新说明。
- [x] 2.2 更新 `docs/guide/getting-started.md`、`docs/guide/zh-CN/getting-started.md`、`docs/guide/member-guide.md`、`docs/guide/zh-CN/member-guide.md`、`skill-data/setup/SKILL.md`、`skill-data/setup/references/join-member.md`、`skill-data/core/references/commands.md` 中关于内置默认仓库的说法；验证：全仓 grep 旧表述只命中 `openspec/specs` 与归档。
- [x] 2.3 运行 `npm run lint`，确认文档检查与 lint 规则通过。

## 3. 端到端验证

- [x] 3.1 用真实 CLI 验证：设置 `TEAMAI_REPO_URL` 的裸 init 使用该仓库；显式 `--repo` 覆盖环境变量；非交互缺环境变量时报可操作的错误并退出；空白环境变量视为未设置。`verify:world` 在 Windows 不受支持，改用隔离的临时 HOME 运行构建产物，记录实际输出用于 PR。
- [x] 3.2 运行 `npm run typecheck` 与原单测，确认无回归；在 Windows 上按需运行 `npm run test:windows`。

## Workflow follow-up

- 归档本变更，把 delta 同步进 `openspec/specs/init-defaults/spec.md`。
