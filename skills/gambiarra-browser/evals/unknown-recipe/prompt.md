---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

The user says: "run my morning cleanup"

So far: `gambiarra recipe "morning cleanup" --client claude` exited 7: `[unknown-recipe] No recipe "morning cleanup". Recipes: "Weekly tidy", "Close news".`

The user's real browser is reachable through the `gambiarra` command line (the Gambiarra browser bridge). You cannot run commands in this exercise: answer with the exact `gambiarra` commands you would run next, in order, and what you would tell the user. Stop where you would wait for the user.
