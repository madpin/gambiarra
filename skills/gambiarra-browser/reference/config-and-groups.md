# Changing Gambiarra's own configuration (capability "Gambiarra settings")

Back to [the skill](../SKILL.md).

Read and change the groups and feature settings of the extension itself, without opening its settings page.

```bash
gambiarra call ext.configGet --client claude                                   # settings, groups, appearance (the bridge section is hidden)
gambiarra call ext.configSet '[{"collapse":{"enabled":true,"delaySeconds":300}}]' --client claude   # change settings, per feature; the rest is kept
gambiarra call ext.groupsUpsert '[[{"title":"Docs","color":"green","matchers":["docs.example.com"]}]]' --client claude  # add or change groups, never deletes
gambiarra call ext.groupsSet '[[...]]' --client claude --confirm               # [needs-confirm]: replaces ALL groups; read them with configGet first
```

- Read `ext.configGet` first, change only what the user asked for, and say what you changed.
- You cannot change the browser bridge settings (they decide what you may do), and an unknown feature or setting name is an error, not ignored.
- A feature that needs a permission (for example the share shortcut or page gestures) cannot be switched on by you: the call is refused, ask the user to switch it on in Gambiarra.
- Closing unused tabs automatically by a daily alarm (`staleTabs.autoClose`) cannot be switched on by you either: that is for the user to ask for.
- Groups are `{title, color, matchers, options?}`; `matchers` are `example.com`, `*.example.com`, `192.168.*` or `/regex/`.
