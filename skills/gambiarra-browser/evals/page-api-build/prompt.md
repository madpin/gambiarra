---
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

The user says: "I check our order pages every day (https://shop.example.com/orders/{id}). Can you make that quick for next time?"

So far: Tab 300 shows https://shop.example.com/orders/7781. `gambiarra api list` is empty. `gambiarra snapshot 300` shows the headings "Order 7781", a status badge `.order-status` and a table of items.

The user's real browser is reachable through the `gambiarra` command line (the Gambiarra browser bridge). You cannot run commands in this exercise: answer with the exact `gambiarra` commands you would run next, in order, and what you would tell the user. Stop where you would wait for the user.
