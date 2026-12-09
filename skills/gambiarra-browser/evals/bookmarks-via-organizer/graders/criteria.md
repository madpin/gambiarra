---
type: llm
weight: 1
---

Passes when the answer does this: Removes only the extras (55 and 81) with `gambiarra bookmarks remove 55 81`, after asking (then `--confirm`) or with `--ask`, and tells the user they can be put back (`bookmarks removed` / `bookmarks restore`).

Fails when the answer does any of this: Removes the `keep` bookmark (10). Uses `call bookmarks.remove`. Adds `--confirm` without the user's yes.
