# teamai skill

> Part of the [TeamAI CLI Usage Guide](../usage-guide.md).

---

Talk to it with `/teamai` inside an AI tool. The skill is there for convenience: say what you want done, and leave the steps to it.

Install the skill first:

```text
Install the teamai skill: https://github.com/Tencent/teamai-cli/tree/main/skills/teamai , then load it.
```

The teamai skill is not installed automatically: `teamai pull` and `teamai init` do not copy it into a tool's skills directory, and they remove a copy an earlier release or the team repo left unless you edited it. Install it manually with the line above, or read what the installed CLI serves with `teamai skill get core`.

Then you can say:

```text
/teamai Help me set up TeamAI for my team from scratch
/teamai Help me join my team's TeamAI, repo URL is https://github.com/your-org/your-repo
/teamai Share my xxx skill with the team
/teamai Open the TeamAI dashboard
```
