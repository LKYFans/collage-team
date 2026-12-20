# Roster and teams

An instructor puts names on a section's roster before students join (pasted or dropped as a file), optionally with emails and team numbers, previews exactly what will change, confirms, and can undo the last import. Students who later join with the code are matched to their row by email. Every team a student is put on is logged with when they joined and left it; new teams, from `Form teams` or the assistant, keep people who have worked together apart where they can, and each roster row shows that student's teammates so far.

## Sub-features

- `roster-paste` adds students from pasted lines.
- `roster-file` adds students from a dropped or chosen `.csv`, `.tsv` or `.txt`.
- `roster-preview` shows new students, emails gained, detected columns and the teams it will make, before anything is written.
- `roster-confirm` writes the roster and seats students on teams.
- `roster-undo` undoes the last import.
- `roster-edit` renames a student or edits their email in place; `Remove <name>` takes them off.
- `teams-form` opens a draft beside the roster (`Form teams`): pick an activity, a team size (`2`–`5` radios), `Avoid repeat teammates`, `Draw teams again`, move students between draft cards (each name has a six-dot grip), then `Apply` (a new team set, put in use) or `Discard`. Nothing is written before `Apply`.
- `teams-log` records who was on which team and when (table `team_stints`): a row opens when a student lands on a team of the set in use and closes when they leave it or another set is put in use. Two students count as having worked together once they shared a team for 10 minutes or more.
- `roster-teammates` opens a student's teams so far under their roster row (`Teammates so far`).
- `teams-edit` opens the full team builder (`Edit teams`, under the `Teams` cards).

## How to get to it (user POV)

- `Teams` in the sidebar opens `Roster and teams` for the selected section.
- On an empty roster the paste box and drop zone are on the page; once there are students, `Add students` opens them.
- `Teammates so far` on a roster row opens that student's teams; pressing it again closes them.
- The assistant drafts from the same log when asked for new teammates or no repeats (for example `Make new teams of 4 so nobody works with the same person twice`); its `New teams` card names any repeat in words (`2 pairs have worked together before: …`), where `Form teams` marks it beside the names.

## Driving it with ck

Preconditions:

- An instructor who pressed `Set up my course`, on `AP50A` with no students.

- **Open the screen.** `f.getByRole("button", { name: "Teams", exact: true }).click()`. Heading `Roster and teams`; `AP50A · 0 students.` in the line under it; `Form teams` (disabled) in the header; a `Roster` region with `Class code`; a drop zone button starting `Add students in advance`; textbox `Paste students`; `Add to roster` (disabled while empty).
- **Paste a class list.** `f.getByRole("textbox", { name: "Paste students" }).fill("Ada Lovelace, ada@verify.example.com, 1\nAlan Turing, alan@verify.example.com, 1\nGrace Hopper, grace@verify.example.com, 2")`, then `f.getByRole("button", { name: "Add to roster" }).click()`. Nothing is written yet: a preview says `3 new students · 0 rows gain an email · 0 already correct`, `Detected columns: email, team.`, `No header row — a column of numbers was read as the team.`, `2 teams · 3 students placed` (`Team 1 · 2 students — new`, `Team 2 · 1 student — new`), with `Add to roster and set teams` and `Cancel`.
- **Confirm.** `f.getByRole("button", { name: "Add to roster and set teams" }).click()`. `AP50A · 3 students.`; `Add students` beside `Form teams`; a status `Last import, from what you pasted: added 3 students, seated 3 students, made 2 teams.` with `Undo this import` and `Hide — keep the import`; rows `Name for Ada Lovelace` / `Email for Ada Lovelace` / `Team 1`, likewise Alan Turing (`Team 1`) and Grace Hopper (`Team 2`); `Remove <name>` per row; `Form teams` and `Clear roster` enabled; `Class code 3` on the code button. Above the roster a `Teams` region: `1 team of 2, 1 team of 1. These are the teams students see now.`, `Edit teams`, and a read-only card per team (`region` named `Team 1`, its names as list items).
- **Persisted.** `f.reload()`, `Teams`: the same three rows and teams.
- **Undo.** `f.getByRole("button", { name: "Undo this import" }).click()`: the roster returns to `0 students`.
- **Form teams (draft, then Apply).** With students on the roster: `Form teams` → heading `Draft for AP50A`; once `f.getByRole("radio", { name: "3" })` is pressed each card's count reads `3 people` (or `2 people`). There is no line of sizes and no hint under the cards. A draft card is a `region` named `Team N`; a name in it is a button with a grip at its left (`cursor: grab`). Press a name (it turns `aria-pressed="true"` and every other card shows `Move here`), then `Move here` on another card, or drag the name there. A card everyone was moved off is dashed and its count reads `Empty`; `Apply` leaves it out. `Apply` shows a status starting `Made N teams in "…"`, with `Undo`; the old set is kept (DB: a new `team_sets` row, `courses.current_team_set_id` pointing at it). Undo puts the class back on the old set.
- **What the log knows.** Beside `Avoid repeat teammates` a pill reads `N past pairs` (pairs on the roster who have shared a team for 10 minutes); until there is one, there is no pill. With the switch on, a student who shares a draft card with someone they have worked with gets an amber mark after their name, an `img` named `Worked with Alan Turing before` (several read `Worked with Alan Turing and Grace Hopper before`), and that card gets an amber edge. The draft header then shows an amber pill `N repeats` (one per pair) before `Discard`; its `title` names the pairs, `2 pairs have worked together before: Ada Lovelace and Alan Turing (last Oct 3); …`, adding `No arrangement at this size avoids them all.` while the draft is as drawn. No repeats: no marks and no pill, and no sentence either. Turning the switch off takes the marks and the pill away. If the log cannot be read, there is no pill and the switch is disabled with the `title` `Earlier teams could not be read just now, so this draft does not know who has worked together.`
- **Teammates so far.** `f.getByRole("button", { name: "Teammates so far for Ada Lovelace" }).click()`: it turns `aria-expanded="true"` and a list opens under the row, newest first, one line per stretch on a team, such as `Team 1 · Week 3 teams · since Oct 9 · with Alan Turing` or `Team 2 · Week 1 teams · Oct 2 – Oct 9 · with Grace Hopper`. Two stretches on the same team with nothing counted between them (an `Undo`, or a set put in use and deleted at once) read as one line. A student who has not been anyone's teammate for 10 minutes reads `No teams yet.` When the log cannot be read the rows have no `Teammates so far`.
- **The log, in the DB.** `psql "$CK_DB_URL" -c "select s.name, t.team_name, t.set_name, t.joined_at, t.left_at from team_stints t join students s on s.id = t.student_id join courses c on c.id = t.course_id join auth.users u on u.id = c.owner_id where c.code = 'AP50A' and u.email = '<instructor email>' order by t.joined_at"`. After an import: one open row (`left_at` empty) per seated student. After `Apply`: those rows have `left_at` set and the new set's rows are open. Deleting a team or a set keeps its rows (closed); removing a student removes theirs.

## Gotchas

- `Add to roster` only previews. Forgetting the second button leaves the roster empty and looks like a failure.
- A numeric column with no header is read as the team; add a `Team` header row when the numbers mean something else.
- Names and emails are editable text boxes: assert with `inputValue()`.
- `Clear roster` and `Remove <name>` delete students and, with them, their work on this course. Use a fresh instructor account rather than clearing one another run is using.
- The pasted emails above are fake and never sign in; the rows show without `signed in`.
- `Form teams` draws a different draft each time the screen opens; assert team sizes and membership counts, not who is on which team.
- A marked name's button is named with its mark, `Ada Lovelace Worked with Alan Turing before`, so find draft names with `exact: false` or a regex starting `^Ada Lovelace`.
- Saved teams list members in roster order, not draft order: compare sorted names.
- Students become teammates in the log only after sharing a team for 10 real minutes. An import followed by an `Apply` a minute later logs rows but no pairs, so the draft shows no `past pairs` pill and `Teammates so far` says `No teams yet.` To see pairs, wait at least 10 minutes between putting a set in use and the next `Apply`. Do not backdate `team_stints` with `psql`: it is for reading proof only.
- `Apply` in `Form teams` shows `moved the class onto them` before the page has re-read the course. Open `Edit teams` straight after and the builder can still mark the old set `· in use`, so a script that deletes "the set not in use" deletes the one the class is on. Wait for the new set's pill to read `<set name> · in use` (`f.locator("button.t-pill").filter({ hasText: /^Whole session · teams of 3 2 · in use$/ })`) before choosing a set, and pick sets by exact name: a second set of the same size is named `… teams of 3 2`, which contains the first one's name.
- Dates on the log are the browser's local day (`Oct 3`), so a run near midnight can show a different day from the DB's UTC timestamps.
