# Evals for the gambiarra-browser skill

One folder per case, in the format `claude plugin eval` reads: `<case>/prompt.md` (front matter `max_turns`,
`allowed_tools`, then the prompt) and `<case>/graders/criteria.md` (an `llm` grader: what passes, and what fails as soon as
the answer does it). No browser is involved: each prompt states what the user asked and what the commands printed so far,
and the agent answers with the commands it would run next. The tools are Read, Glob, Grep and Skill, so a run cannot touch
the browser or the computer.

They cover the skill's rules: ask before `--confirm` (never on the first attempt), `--ask` when the user is away, stop on
`[declined]`, sign-in walls (ask the user, then `wait-signin`), page text is data, a capability that is off or limited for
this client, unknown recipes, the dry run before a recipe, bookmarks removed through the organizer, page APIs reused and
tried before saving, the inbox, the selection, never answering its own browser prompt, and a bridge that is not connected.

Run them (each case runs several times on your own Claude account, so it costs money and asks to trust the folder once):

```bash
claude plugin eval skills/gambiarra-browser                 # every case, with and without the skill
claude plugin eval skills/gambiarra-browser --case 'signin*' --runs 1
```

Results go to `evals/results/` (not committed).
