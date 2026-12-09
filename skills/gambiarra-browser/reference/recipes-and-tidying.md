# Recipes, tidying tabs and bookmarks

Back to [the skill](../SKILL.md).

## Recipes (capability "Run your recipes")

The user can write **recipes** in Gambiarra, Assistants: named, fixed lists of tidy-up steps such as "close duplicate tabs", "save and close tabs not used for 14 days", "save and close every tab of news.example.com", "put every tab into its group". You can list and run them. You cannot make or change them, and you pass no arguments: a recipe does exactly what the user wrote.

```bash
gambiarra recipes --client claude                       # their names and steps; says which ones close tabs
gambiarra recipe "Weekly tidy" --dry-run --client claude   # what it would do now (how many tabs each step closes); changes nothing
gambiarra recipe "Weekly tidy" --client claude          # run one
gambiarra recipe "Weekly tidy" --client claude --confirm   # after asking the user, for one that closes tabs
gambiarra recipe "Weekly tidy" --ask --client claude    # or the user confirms it in the browser, seeing the dry run
```

- A recipe that closes tabs is refused with `[needs-confirm]` (exit 5) unless the user turned that off for it. Ask first, in plain words: run `--dry-run` and tell them what it would close ("12 tabs of news.example.com, saved to a session first"), and only then add `--confirm`. A dry run needs no `--confirm`.
- Everything a recipe closes is saved to a **session** first (the user can reopen it in Gambiarra, Tab groups, Sessions, or the popup), except duplicates, whose twin stays open. Say so when you report what it did.
- `[unknown-recipe]` (exit 7) lists the names that exist. Do not guess names; ask the user to write the recipe if it does not exist.
- Each step is logged on its own in the activity log.
- `--json` prints the list, or what each step did, as data (`{"recipe":…,"steps":[{"step":…,"ok":true,"result":{"closed":3,"session":"…"}}]}`).
- **On a schedule**: run it only if the user set the schedule up themselves. A `--dry-run` first gives the report its numbers. A recipe the user marked as not needing a yes runs without `--confirm`; one that needs it stops with exit 5, and a schedule must report that rather than add `--confirm` on its own. Exit 4 means the browser was closed: try again later, not in a loop.

## Tidying tabs without a recipe

- List first (`gambiarra tabs`), decide with the user, then close with `gambiarra call tabs.remove '[…]' --ask` (or `--confirm` after they agreed in the chat).
- Tabs you opened yourself you may close without a yes: see "Tabs you open" in [commands](commands.md).
- Grouping and moving (`tabs.group`, `tabs.move`, `tabGroups.update`) lose nothing and need no yes; do only what the user asked.

## Bookmarks: use `gambiarra bookmarks` (capability "Bookmarks and reading list")

```bash
gambiarra bookmarks report --client claude          # duplicates (the oldest stays), empty folders, loose bookmarks that match a tab group
gambiarra bookmarks report --links --client claude  # also checks the links (up to ~90 s)
gambiarra bookmarks remove 123 456 --client claude  # [needs-confirm]: ask first, then --confirm, or --ask
gambiarra bookmarks remove-empty 77 --client claude # empty folders: the same yes
gambiarra bookmarks removed --client claude         # what was removed, with the key to put each back
gambiarra bookmarks restore '1733400000000|1|3|https://example.com/' --client claude   # quote keys: they contain |
gambiarra bookmarks sort --client claude            # dry run: which bookmarks would go into a folder named after their tab group
gambiarra bookmarks sort --apply --client claude    # move them (moves only, no yes needed)
```

- **Prefer `gambiarra bookmarks remove` to `call bookmarks.remove`**: it saves each bookmark to the organizer's Removed list first, so the user (or you, with `bookmarks restore`) can put it back. It never removes folders; `remove-empty` removes only folders that are still empty.
- `--json` gives ids. In a duplicate set, remove the `extras`, never the `keep`.
- Link checks: `missing` (the site said the page is gone) is only reported when the user also allowed "Read page content"; otherwise only `unreachable` sites are listed (`note` says so). If the report has `warning` (most sites failed: the computer may be offline or off a VPN), do not suggest removing anything. An unreachable site may be down for a while or need a VPN: ask before removing those.
