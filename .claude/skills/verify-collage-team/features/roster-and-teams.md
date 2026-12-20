# Roster & teams

An instructor puts names on a section's roster before students join (pasted or dropped as a file), optionally with emails and team numbers, previews exactly what will change, confirms, and can undo the last import. Students who later join with the code are matched to their row by email.

## Sub-features

- `roster-paste` adds students from pasted lines.
- `roster-file` adds students from a dropped or chosen `.csv`, `.tsv` or `.txt`.
- `roster-preview` shows new students, emails gained, detected columns and the teams it will make, before anything is written.
- `roster-confirm` writes the roster and seats students on teams.
- `roster-undo` undoes the last import.
- `roster-edit` renames a student or edits their email in place; `Remove <name>` takes them off.
- `teams-form` opens the team builder (`Form teams`).

## How to get to it (user POV)

- `Teams` in the sidebar opens `Roster & teams` for the selected section.
- On an empty roster the paste box and drop zone are on the page; once there are students, `Add students` opens them.

## Driving it with ck

Preconditions:

- An instructor inside a course with no students: `setUpCourse(f, { name: "Verify Course", code: "VC-A" })`.

- **Open the screen.** `f.getByRole("button", { name: "Teams", exact: true }).click()`. Heading `Roster & teams`; `VC-A · 0 students`; `Class code`; `Form teams` (disabled); a drop zone button starting `Add students in advance`; textbox `Paste students`; `Add to roster` (disabled while empty).
- **Paste a class list.** `f.getByRole("textbox", { name: "Paste students" }).fill("Ada Lovelace, ada@verify.example.com, 1\nAlan Turing, alan@verify.example.com, 1\nGrace Hopper, grace@verify.example.com, 2")`, then `f.getByRole("button", { name: "Add to roster" }).click()`. Nothing is written yet: a preview says `3 new students · 0 rows gain an email · 0 already correct`, `Detected columns: email, team.`, `No header row — a column of numbers was read as the team.`, `2 teams · 3 students placed` (`Team 1 · 2 students — new`, `Team 2 · 1 student — new`), with `Add to roster and set teams` and `Cancel`.
- **Confirm.** `f.getByRole("button", { name: "Add to roster and set teams" }).click()`. `VC-A · 3 students`; a status `Last import, from what you pasted: added 3 students, seated 3 students, made 2 teams.` with `Undo this import` and `Hide — keep the import`; rows `Name for Ada Lovelace` / `Email for Ada Lovelace` / `Team 1`, likewise Alan Turing (`Team 1`) and Grace Hopper (`Team 2`); `Remove <name>` per row; `Form teams` and `Clear roster` enabled; `Class code 3` on the code button.
- **Persisted.** `f.reload()`, `Teams`: the same three rows and teams.
- **Undo.** `f.getByRole("button", { name: "Undo this import" }).click()`: the roster returns to `0 students`.

## Gotchas

- `Add to roster` only previews. Forgetting the second button leaves the roster empty and looks like a failure.
- A numeric column with no header is read as the team; add a `Team` header row when the numbers mean something else.
- Names and emails are editable text boxes: assert with `inputValue()`.
- `Clear roster` and `Remove <name>` delete students and, with them, their work on this course. Use a fresh instructor account rather than clearing one another run is using.
- The pasted emails above are fake and never sign in; the rows show without `signed in`.
