---
stream: mcp
type: added
---

Retrospective reports now count the question forms that host agents show you, including how long each stayed open and whether the host's timer sent the answer.

Question text is off by default. `ags retrospective text-on` keeps the wording, options and your answers for one project, `ags retrospective text-off` stops it, and the reports show a copy until you delete the record. To keep the text of earlier sessions, you choose the files, AGS lists them, and only those that you confirm keep their question text.

The cross-session page takes the numbers from the newest report of a session and the questions from the last report that the session's agent or a person made, so reports of `prepare --finished` do not hide earlier questions.
