---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

The user says: "what is the status of Jira issues ABC-123 and ABC-124?"

So far: `gambiarra api list --client claude` shows a saved page API `jira-issue` with url `https://jira.example.com/browse/{key}` and fields title, status, assignee.

The user's real browser is reachable through the `gambiarra` command line (the Gambiarra browser bridge). You cannot run commands in this exercise: answer with the exact `gambiarra` commands you would run next, in order, and what you would tell the user. Stop where you would wait for the user.
