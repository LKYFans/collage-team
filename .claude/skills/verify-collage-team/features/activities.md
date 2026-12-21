# Activities

An instructor organises the course into weeks, adds activities to a week (work handed in, live questions, a team evaluation or a video), and makes each one visible to students when ready; a student then sees it under Assignments with its type, scope, due date and status.

Which hand-in types a course offers depends on its `AP 50 course` box (`courses.legacy_types`, 0071). An ordinary course hands work in as an `Assignment` (type id `upload`, 0070): each student uploads one file of any kind but a web page, up to 50 MB, and staff grade it on a rubric. An AP 50 course also offers Combo, Challenge, Skills and Amplify, exactly as before; the database refuses those four anywhere else.

## Sub-features

- `week-add` adds a week.
- `activity-add` adds an activity from the `Activity` menu: in an AP 50 course `Activity Work they hand in` (a Combo) and `Assignment Each student hands in a file`; in any other course only `Assignment`; and everywhere `Live questions`, `Team evaluation`, `Video submission`.
- `activity-details` sets title, type (an AP 50 course: Challenge, Combo, Skills, Amplify, Assignment; any other: Assignment), week, individual due date and points.
- `ap50-box` the owner's menuitemcheckbox `AP 50 course` at the foot of the `Activity` menu (also a checkbox on the new-course form). Disabled, with `This course has Combo, Challenge, Skills or Amplify activities, so it stays an AP 50 course.`, while the course holds one. A TF has no box.
- `assignment-hand-in` a student uploads a file to an Assignment (`Upload your work`, `Replace`, `Remove`, `Preview`, `Download`) and submits; on `Grade now` a file with no pages opens as itself (name, size, `Download`, the app's preview) beside the rubric.
- `video-individual` a Video submission's `Handed in by` setting (`Each team`, `Each student`; the owner's, 0072). On `Each student` every student hands in their own video, the instructor's list has a `Student` column with a row each, and the student's row reads `Individual` and `Hand in your video`. The database refuses the change once a video is in or a grading has started. Journey: `ck drive individual-video`.
- `activity-visible` shows or hides the activity from students.
- `activity-grading` sets the questions and how each is marked (step 2, `Questions & grading`).
- `student-sees` lists a visible activity in the student's Assignments.

## How to get to it (user POV)

- Instructor: `Activities` in the sidebar, `New week`, then `Activity` (a menu) or `Add the first activity` in the week.
- Student: `Assignments` in the sidebar (the default screen once joined).

## Driving it with ck

Preconditions:

- An instructor and a student on its course, as in [join-with-code](./join-with-code.md) (the student pressed `Continue`).
- The instructor is on `Activities`.

- **Add a week.** `f.getByRole("button", { name: "New week" }).click()`. A status says `Week 1 added. Nothing in it yet.`; the week row has `Rename Week 1`, `Add dates`, `Make live`, `Delete Week 1`, and `Nothing in this week yet.`
- **Open the kind menu.** `f.getByRole("button", { name: "Activity", exact: true }).click()`. In an AP 50 course (`setUpCourse(f, { ap50: true })`) a menu offers `Activity Work they hand in`, `Assignment Each student hands in a file`, `Live questions On their own, then as teams`, `Team evaluation Rate self and teammates`, `Video submission One per team or per student`, and for the owner a menuitemcheckbox `AP 50 course`. In an ordinary course the first entry is absent and `Assignment` leads.
- **New Assignment.** `f.getByRole("menuitem", { name: /^Assignment/ }).click()`. The same editor as below, with `Type` reading `Assignment · Individual`.
- **New hand-in activity (AP 50 course).** `f.getByRole("menuitem", { name: /^Activity Work they hand in/ }).click()`. The editor shows a list `Creating an activity` (steps `Activity`, `Questions & grading`), textbox `Activity title`, switch `Visible to students` (off: `Not visible to students`), textbox `Description`, comboboxes `Week` (`Week 1` selected) and `Type` (`Combo · Individual` selected), textboxes `Individual work due` and `Out of`, and `Save and continue`, `Not now`, `Delete activity`.
- **Fill and publish.** `f.getByRole("textbox", { name: "Activity title" }).fill("Verify Combo 1")`, `f.getByRole("switch", { name: "Visible to students" }).click()`, `f.getByRole("button", { name: "Save and continue" }).click()`. The screen moves to the `Questions & grading` heading (level 1) with `Verify Combo 1 · Week 1`, a radiogroup `How this activity is marked` (`Out of points` checked), and default questions with criteria; `Finish` leaves the wizard.
- **Student sees it.** In the student's browser, `s.reload()`. `Assignments` shows tab `To do · 1`, a `This week Week 1` group, and a button whose name starts `Combo Verify Combo 1 Individual No due date set Not started`.
- **Hidden stays hidden.** Repeat without pressing the `Visible to students` switch: the student's `To do` count does not change after a reload.

## Gotchas

- `Activity` and `Teams` need `{ exact: true }`: other buttons contain those words.
- The `Activity` button is disabled until the course has a week.
- `Save and continue` saves the words; attachments upload as they are added. A file dropped and then `Not now` is still uploaded.
- The student list reads on load; reload the student's page after the instructor's change.
- `Individual work due` is the hand-in deadline the database enforces (migration 0044): after it, a student's own work is frozen unless the instructor reopens it for them. Set it in the past only when that is what you are testing.
