# Activities

An instructor organises the course into weeks, adds activities to a week (work handed in, live questions, or a team evaluation), and makes each one visible to students when ready; a student then sees it under Assignments with its type, scope, due date and status.

## Sub-features

- `week-add` adds a week.
- `activity-add` adds an activity of one of three kinds: `Activity` (work they hand in), `Live questions`, `Team evaluation`.
- `activity-details` sets title, type (Challenge, Combo, Skills, Amplify), week, individual due date and points.
- `activity-visible` shows or hides the activity from students.
- `activity-grading` sets the questions and how each is marked (step 2, `Questions & grading`).
- `student-sees` lists a visible activity in the student's Assignments.

## How to get to it (user POV)

- Instructor: `Activities` in the sidebar, `New week`, then `Activity` (a menu) or `Add the first activity` in the week.
- Student: `Assignments` in the sidebar (the default screen once joined).

## Driving it with ck

Preconditions:

- An instructor and a student on its `AP50A`, as in [join-with-code](./join-with-code.md) (the student pressed `Continue`).
- The instructor is on `Activities`.

- **Add a week.** `f.getByRole("button", { name: "New week" }).click()`. A status says `Week 1 added. Nothing in it yet.`; the week row has `Rename Week 1`, `Add dates`, `Make live`, `Delete Week 1`, and `Nothing in this week yet.`
- **Open the kind menu.** `f.getByRole("button", { name: "Activity", exact: true }).click()`. A menu offers `Activity Work they hand in`, `Live questions On their own before class, then as teams in class`, `Team evaluation Rate self and teammates`.
- **New hand-in activity.** `f.getByRole("menuitem", { name: /^Activity Work they hand in/ }).click()`. The editor shows a list `Creating an activity` (steps `Activity`, `Questions & grading`), textbox `Activity title`, switch `Visible to students` (off: `Not visible to students`), textbox `Description`, comboboxes `Week` (`Week 1` selected) and `Type` (`Combo · Individual` selected), textboxes `Individual work due` and `Out of`, and `Save and continue`, `Not now`, `Delete activity`.
- **Fill and publish.** `f.getByRole("textbox", { name: "Activity title" }).fill("Verify Combo 1")`, `f.getByRole("switch", { name: "Visible to students" }).click()`, `f.getByRole("button", { name: "Save and continue" }).click()`. The screen moves to the `Questions & grading` heading (level 1) with `Verify Combo 1 · Week 1`, a radiogroup `How this activity is marked` (`Out of points` checked), and default questions with criteria; `Finish` leaves the wizard.
- **Student sees it.** In the student's browser, `s.reload()`. `Assignments` shows tab `To do · 1`, a `This week Week 1` group, and a button whose name starts `Combo Verify Combo 1 Individual No due date set Not started`.
- **Hidden stays hidden.** Repeat without pressing the `Visible to students` switch: the student's `To do` count does not change after a reload.

## Gotchas

- `Activity` and `Teams` need `{ exact: true }`: other buttons contain those words.
- The `Activity` button is disabled until the course has a week.
- `Save and continue` saves the words; attachments upload as they are added. A file dropped and then `Not now` is still uploaded.
- The student list reads on load; reload the student's page after the instructor's change.
- `Individual work due` is the hand-in deadline the database enforces (migration 0044): after it, a student's own work is frozen unless the instructor reopens it for them. Set it in the past only when that is what you are testing.
