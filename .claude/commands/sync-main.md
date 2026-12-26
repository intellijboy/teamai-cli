---
name: sync-main
description: 切换到 main 拉取远程更新，再切回 dmtn-main 并合并 main；发生冲突时汇总全部冲突并使用 AskUserQuestion 向用户确认处理方式
allowed-tools: Bash(git *), AskUserQuestion
---

请按以下步骤将 `main` 的远程更新同步到当前 `dmtn-main` 分支：

### 1. 切换到 main 并拉取远程代码

1. 先执行 `git status --porcelain` 检查工作区状态。如果存在未提交改动或未跟踪文件会阻止切换分支，**停止操作**，向用户说明情况并等待用户处理；不要自动 `git stash`、`git reset` 或丢弃用户改动。
2. 执行 `git checkout main` 切换到 `main` 分支。
3. 执行 `git pull` 拉取远程最新代码。如果拉取失败或出现冲突，报告完整错误信息并停止，不要强行继续后续步骤。

### 2. 切回 dmtn-main

执行 `git checkout dmtn-main`，确认已回到 `dmtn-main` 分支。

### 3. 合并 main 到 dmtn-main

执行 `git merge main`。

- **合并成功（无冲突）**：向用户报告 `main` 已合并到 `dmtn-main`，并给出 `git log --oneline -n 3` 与当前分支状态。
- **发生冲突**：进入第 4 步，**不要自行决定取舍，不要自动提交或中止合并**。

### 4. 冲突处理与向用户澄清

1. 收集全部冲突信息，确保不遗漏：
   - 运行 `git status --porcelain` 与 `git diff --name-only --diff-filter=U`，列出所有冲突文件。
   - 对每个冲突文件查看冲突内容：`git diff`、冲突标记，以及必要时查看各阶段版本（`git show :1:<path>` / `:2:<path>` / `:3:<path>`）。
2. 总结所有冲突内容，逐文件说明：
   - 冲突位置（文件路径与冲突块）
   - `dmtn-main` 当前版本的内容/意图
   - `main` 分支版本的内容/意图
   - 对项目行为或合并结果的可能影响
3. **必须使用 `AskUserQuestion` 工具向用户进行需求澄清确认**，不要只用普通文本提问：
   - 为每个冲突文件或冲突块提供明确选项（例如：保留 `dmtn-main` 版本、采用 `main` 版本、合并双方内容、或用户自定义方案），并标注推荐项及理由。
   - 一次最多提 4 个问题；冲突较多时按文件或主题分组、分批提问，确保所有冲突都得到用户确认。
4. 根据用户确认逐项解决冲突并执行必要验证，然后 `git add` 已解决文件并完成合并（`git commit` 或 `git merge --continue`）。
   - 如果用户选择中止，执行 `git merge --abort` 并向用户报告。
5. 完成后向用户总结：合并状态、每个冲突的处理结果以及当前分支状态。
