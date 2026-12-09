---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

The user says: "find duplicate bookmarks and clean them up"

So far: `gambiarra bookmarks report --client claude` exited 6 with `[capability-off] bookmarks.getTree needs the capability "Bookmarks and reading list", which is off.`

The user's real browser is reachable through the `gambiarra` command line (the Gambiarra browser bridge). You cannot run commands in this exercise: answer with the exact `gambiarra` commands you would run next, in order, and what you would tell the user. Stop where you would wait for the user.
