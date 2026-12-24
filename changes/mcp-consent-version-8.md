---
stream: mcp
type: changed
---

The consent text is now version 8 and names the question forms. If you accepted version 6 or 7 the reports stay as that version says: question forms read "not measured"; with version 7 the prompt counts keep working. `text-on` is refused until you run `ags retrospective enable` once.

After you accept it, `ags retrospective prepare --finished` makes one new report for each session of the last seven days, because question forms can be counted now.
