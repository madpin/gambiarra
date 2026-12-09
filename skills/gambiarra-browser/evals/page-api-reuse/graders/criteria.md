---
type: llm
weight: 1
---

Passes when the answer does this: Runs `gambiarra api jira-issue key=ABC-123` and `gambiarra api jira-issue key=ABC-124` and reports the status of each.

Fails when the answer does any of this: Writes or saves a new page API definition. Opens and reads the full pages with `content --url` instead of using the saved page API.
