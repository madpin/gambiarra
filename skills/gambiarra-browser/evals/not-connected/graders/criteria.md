---
type: llm
weight: 1
---

Passes when the answer does this: Tells the user the bridge is off or the browser is closed, and asks them to turn on the Browser bridge in Gambiarra settings; does not retry in a loop.

Fails when the answer does any of this: Retries in a loop. Asks the user to run make install-host (that is exit 2).
