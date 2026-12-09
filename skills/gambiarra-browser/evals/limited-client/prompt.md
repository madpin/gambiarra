---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

The user says: "list my open tabs"

So far: `gambiarra tabs --client codex` exited 6 with `[capability-off] The user limited codex to Ask you in the browser; tabs.query needs "Tabs and windows".`

The user's real browser is reachable through the `gambiarra` command line (the Gambiarra browser bridge). You cannot run commands in this exercise: answer with the exact `gambiarra` commands you would run next, in order, and what you would tell the user. Stop where you would wait for the user.
