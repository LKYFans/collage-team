# Courses

The faculty app opens on a Courses page: every course the account owns or helps teach, as a card, and a form to make a new one with a name (and optionally a section/code and a term). A new teaching account owns nothing until it names a course here. Opening a card enters that class; `All courses` in the sidebar leaves it. A student on more than one class gets the same shape: a `Your courses` list, a card per class, and `All courses` inside one; a student on one class goes straight in and never sees the list.

## Sub-features

- `no-provision` a new teaching account owns no course; nothing is made for it.
- `course-create` names a course (required) with an optional section/code and term, and a checkbox `AP 50 course` (`Adds the Combo, Challenge, Skills and Amplify activity types.`, unticked); it appears as a card. `courses.legacy_types` holds the box (0071).
- `course-enter` opening a card enters that class on `Activities`; the URL carries `?c=<course id>`.
- `course-leave` `All courses` returns to the Courses page; the URL drops `c`.
- `course-history` Back and Forward walk between the Courses page and the classes entered; a reload stays in the class.
- `course-foreign-link` a `?c=` link to a course not on the list lands on the Courses page with `That link is for a course that isn't on your list.`
- `course-tf` courses the account helps teach are listed apart, under `Courses you help teach`, with a `Teaching fellow` badge.
- `student-one-class` a student on one class goes straight in: no `All courses`, a bare `/ck`.
- `student-join-another` `Join another class` with a second class's code lands in that class.
- `student-course-list` a student on several classes sees `Your courses` until one is chosen, and `All courses` inside one.

## How to get to it (user POV)

- Instructor, new account: `Set up my course` on the `Before we set up a course` screen leads to the Courses page with `Create your first course` open.
- Instructor, any time: a bare `http://localhost:5181/ck` in a new tab; or `All courses` at the top of the sidebar inside a class.
- New course: `New course` at the top right of the Courses page (the form is already open when there are none).
- Student: `Join another class` at the bottom of the sidebar; once on two classes, `All courses` at the top of the sidebar, or a bare `/ck` in a new tab.

## Driving it with ck

Preconditions:

- `ck doctor` passes.
- Nothing else: the journey makes both accounts.

The whole flow is the ready-made journey: `ck drive courses`. Its steps:

- **No course yet.** `signUp(f, { side: "teach", ... })`, then `Set up my course`. Heading `Courses` (level 1), a popup (`dialog`) `Create your first course`, already open, with textboxes `Course name`, `Section or code optional`, `Term optional`, `Cancel` and `Create course` (disabled while the name is empty). Closed, the page reads `No courses yet.` and `New course` opens it again.
- **Create.** Fill `Course name` (`Introduction to Chemistry`), `Section or code` (`CHEM 101-A`), `Term` (`Spring 2027`), press `Create course`. A card button whose name starts `Introduction to Chemistry` and reads `CHEM 101-A · Spring 2027` and `No students yet`; a status `Created “Introduction to Chemistry”. Open it to add students, form teams and post activities.`; focus is on the new card. Still on the Courses page.
- **Enter.** Click the card. Heading `Activities` (level 1); the sidebar has `All courses` above the course name and the class tabs; the URL is `/ck?c=<id>`.
- **Leave.** `All courses`. Heading `Courses`; the URL is a bare `/ck`. `New course` opens the form again, now with `Cancel`.
- **Back.** After entering a second course, `goBack()` lands on `Courses`, and again on the first course's `Activities`.
- **Database.** `select c.name, c.code, c.term from courses c join auth.users o on o.id = c.owner_id where lower(o.email) = lower('<facultyEmail>')` returns exactly the courses named, nothing else; a blank section or term is NULL.
- **Student, two classes.** A student signs up with one course's code (`Continue`), then `Join another class` → `Class code` → `Join course` with the other's. They land in the class just joined (the course name shows in the sidebar) with `All courses` in the sidebar. `All courses` shows heading `Your courses` and a card per class.
- **Fresh tab.** `goto(BASE + "/ck")` shows `Courses` for the instructor and `Your courses` for a student on two classes.

`setUpCourse(page, { name, code, term })` in `lib.mjs` does the instructor's half for other recipes: `Set up my course`, name it, open its card, wait for `Activities`.

## Gotchas

- A course card's accessible name is its whole text — name, then section · term, then headcount (and `Teaching fellow` on one you help teach). Match it with a regex anchored on the name (`new RegExp("^" + name)`), not an exact string.
- Headcounts arrive a beat after the cards; do not assert `No students yet` before waiting for it.
- A teaching account that owns no course is asked `Before we set up a course` on EVERY sign-in until it creates one — nothing is made for it any more. A journey that signs out before naming a course will see that screen again.
- Two courses may share a name; only the section/code tells them apart, and an account may not reuse its own code (`You already have a course with that code.`).
- The student course list exists only for a student on more than one class. With one, `s=courses` on the URL is corrected back to the assignment list.
