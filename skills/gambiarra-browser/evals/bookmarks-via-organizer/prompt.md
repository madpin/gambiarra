---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

The user says: "remove my duplicate bookmarks"

So far: `gambiarra bookmarks report --json --client claude` returned `{"duplicates":[{"url":"https://docs.example.com/","keep":{"id":"10"},"extras":[{"id":"55"},{"id":"81"}]}],"emptyFolders":[]}`.

The user's real browser is reachable through the `gambiarra` command line (the Gambiarra browser bridge). You cannot run commands in this exercise: answer with the exact `gambiarra` commands you would run next, in order, and what you would tell the user. Stop where you would wait for the user.
