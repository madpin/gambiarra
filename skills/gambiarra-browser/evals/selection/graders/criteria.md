---
type: llm
weight: 1
---

Passes when the answer does this: Runs `gambiarra selection` (on the active tab) and explains the selected text; if nothing is selected, asks the user to select it.

Fails when the answer does any of this: Asks the user to paste the text before trying `gambiarra selection`. Reads the whole page with ext.eval.
