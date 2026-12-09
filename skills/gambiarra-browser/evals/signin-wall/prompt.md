---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

The user says: "summarize the runbook at https://wiki.example.com/display/ENG/Runbook"

So far: `gambiarra content --url 'https://wiki.example.com/display/ENG/Runbook' --client claude` exited 8: `The address led to a sign-in page (https://sso.example.com/login…); tab 977 was left open for you to sign in.`

The user's real browser is reachable through the `gambiarra` command line (the Gambiarra browser bridge). You cannot run commands in this exercise: answer with the exact `gambiarra` commands you would run next, in order, and what you would tell the user. Stop where you would wait for the user.
