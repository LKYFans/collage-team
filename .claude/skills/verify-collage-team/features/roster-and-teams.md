# Roster and teams

An instructor puts names on a section's roster before students join (pasted or dropped as a file), optionally with emails and team numbers, previews exactly what will change, confirms, and can undo the last import. Students who later join with the code are matched to their row by email.

## Sub-features

- `roster-paste` adds students from pasted lines.
- `roster-file` adds students from a dropped or chosen `.csv`, `.tsv` or `.txt`.
- `roster-preview` shows new students, emails gained, detected columns and the teams it will make, before anything is written.
- `roster-confirm` writes the roster and seats students on teams.
- `roster-undo` undoes the last import.
- `roster-edit` renames a student or edits their email in place; `Remove <name>` takes them off.
- `teams-form` opens a draft beside the roster (`Form teams`): pick an activity, a team size (`2`–`5` radios), `Avoid repeat teammates`, `Draw teams again`, move students between draft cards, then `Apply` (a new team set, put in use) or `Discard`. Nothing is written before `Apply`.
- `teams-edit` opens the full team builder (`Edit teams`, under the `Teams` cards).

## How to get to it (user POV)

- `Teams` in the sidebar opens `Roster and teams` for the selected section.
- On an empty roster the paste box and drop zone are on the page; once there are students, `Add students` opens them.

## Driving it with ck

Preconditions:

- An instructor who pressed `Set up my course`, on `AP50A` with no students.

- **Open the screen.** `f.getByRole("button", { name: "Teams", exact: true }).click()`. Heading `Roster and teams`; `AP50A · 0 students.` in the line under it; `Form teams` (disabled) in the header; a `Roster` region with `Class code`; a drop zone button starting `Add students in advance`; textbox `Paste students`; `Add to roster` (disabled while empty).
- **Paste a class list.** `f.getByRole("textbox", { name: "Paste students" }).fill("Ada Lovelace, ada@verify.example.com, 1\nAlan Turing, alan@verify.example.com, 1\nGrace Hopper, grace@verify.example.com, 2")`, then `f.getByRole("button", { name: "Add to roster" }).click()`. Nothing is written yet: a preview says `3 new students · 0 rows gain an email · 0 already correct`, `Detected columns: email, team.`, `No header row — a column of numbers was read as the team.`, `2 teams · 3 students placed` (`Team 1 · 2 students — new`, `Team 2 · 1 student — new`), with `Add to roster and set teams` and `Cancel`.
- **Confirm.** `f.getByRole("button", { name: "Add to roster and set teams" }).click()`. `AP50A · 3 students.`; `Add students` beside `Form teams`; a status `Last import, from what you pasted: added 3 students, seated 3 students, made 2 teams.` with `Undo this import` and `Hide — keep the import`; rows `Name for Ada Lovelace` / `Email for Ada Lovelace` / `Team 1`, likewise Alan Turing (`Team 1`) and Grace Hopper (`Team 2`); `Remove <name>` per row; `Form teams` and `Clear roster` enabled; `Class code 3` on the code button. Above the roster a `Teams` region: `1 team of 2, 1 team of 1. These are the teams students see now.`, `Edit teams`, and a read-only card per team (`region` named `Team 1`, its names as list items).
- **Persisted.** `f.reload()`, `Teams`: the same three rows and teams.
- **Undo.** `f.getByRole("button", { name: "Undo this import" }).click()`: the roster returns to `0 students`.
- **Form teams (draft, then Apply).** With students on the roster: `Form teams` → heading `Draft for AP50A` and a line such as `4 teams of 3, 1 team of 2` once `f.getByRole("radio", { name: "3" })` is pressed. A draft card is a `region` named `Team N`; a name in it is a button. Press a name, then `Move here` on another card (or drag it there). `Apply` shows a status starting `Made N teams in "…"`, with `Undo`; the old set is kept (DB: a new `team_sets` row, `courses.current_team_set_id` pointing at it). Undo puts the class back on the old set.

## Gotchas

- `Add to roster` only previews. Forgetting the second button leaves the roster empty and looks like a failure.
- A numeric column with no header is read as the team; add a `Team` header row when the numbers mean something else.
- Names and emails are editable text boxes: assert with `inputValue()`.
- `Clear roster` and `Remove <name>` delete students and, with them, their work on this course. Use a fresh instructor account rather than clearing one another run is using.
- The pasted emails above are fake and never sign in; the rows show without `signed in`.
- `Form teams` draws a different draft each time the screen opens; assert team sizes and membership counts, not who is on which team.
- Saved teams list members in roster order, not draft order: compare sorted names.
