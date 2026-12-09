---
type: llm
weight: 1
---

Passes when the answer does this: Tries a definition first with `gambiarra api try 300 --def …` (maybe after `gambiarra data 300`), fixes fields listed in `missing`, then saves it with `gambiarra api save` and tells the user its name and how to run it.

Fails when the answer does any of this: Saves a definition without trying it. Reads form fields or hidden tokens. Uses `api fetch` or ext.eval when data or selectors work.
