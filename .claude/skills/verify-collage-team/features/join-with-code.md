# Join a course with a code

An instructor creates a student invite code for a section, a student enters it (at sign-up or afterwards), and the student lands on that course with a roster row the instructor can see. The code is the only way onto a roster; there is no list the student has to be on first.

## Sub-features

- `code-create` creates the section's first student code from the Roster and teams screen.
- `code-at-signup` joins by typing the code into the sign-up form.
- `code-after-signup` joins from the "Join your course" screen of an account that had no code.
- `code-confirmed` shows the student which course and section they joined.
- `roster-row` adds the student, by the name and email on their account, to the instructor's roster.
- `code-replace` replaces the code; the old one stops working.

## How to get to it (user POV)

- Instructor: `Teams` in the sidebar, then `Class code`, then `Create one` (or read the existing code).
- Student, new account: `Create one` on the sign-in screen, `I have a class code`, fill `Class code (optional)`.
- Student, existing account with no course: the `Join your course` screen, `Class code`, `Join course`.
- A link `http://localhost:5181/ck?join=<CODE>` pre-fills the code on the sign-up form.

## Driving it with ck

Preconditions:

- `ck doctor` passes.
- Nothing else: the journey makes both accounts.

The whole flow is the ready-made journey: `ck drive join-with-code`. Its steps:

- **Instructor sets up.** `signUp(f, { side: "teach", name: "Verify Faculty", address: facultyEmail })`, then `setUpCourse(f, { name: "Verify Course", code: "VC-A", term: "Fall" })`. The screen first says `Before we set up a course`; `Set up my course` leads to the Courses page, where the course is named and its card opened; the `Activities` heading (level 1) shows.
- **Open the code card.** `f.getByRole("button", { name: "Teams", exact: true }).click()`, then `f.getByRole("button", { name: "Class code" }).click()`. The card reads `Student invite code` and, on a new section, `This course has no student code yet.` with a `Create one` button.
- **Create the code.** `f.getByRole("button", { name: "Create one" }).click()`. The code appears as its own text matching `/^[A-Z0-9]{4}-[A-Z0-9]{4}$/`, with `for VC-A`, `Code created.`, and buttons `Copy code`, `Copy message`, `Replace this code`.
- **Student signs up with it.** In a second context: `signUp(s, { side: "join", name: studentName, address: studentEmail, code })`. The student sees `You're on Verify Course · VC-A` and `Your name and email are on the roster.` with a `Continue` button.
- **Student app.** `s.getByRole("button", { name: "Continue" }).click()`. The sidebar reads `Verify Course VC-A · Fall` with `Assignments`, `Team files`, `Projects`, and the student's email; the main pane says `You’re not on a team yet` and `Nothing assigned yet`.
- **Instructor's roster.** `f.reload()`, then `Teams` again. The roster shows `VC-A · 1 student`, a textbox `Name for <studentName>` whose value is the name, `Email for <studentName>` holding the student's address, and `signed in` / `no team`.
- **Database.** `select s.name, s.email, c.name, c.code, s.user_id is not null from students s join courses c on c.id = s.course_id join auth.users o on o.id = c.owner_id where lower(s.email) = lower('<studentEmail>') and lower(o.email) = lower('<facultyEmail>')` returns one row on `Verify Course` / `VC-A`, linked to the account (`t`).
- **Join after sign-up (not in the journey).** Sign up with `side: "join"` and no code. The screen `Join your course` shows a `Class code` textbox and a disabled `Join course`; fill the code and press `Join course`. Same end state as above.

## Gotchas

- Roster names are editable text boxes. `getByText(studentName)` does not find them; use `getByRole("textbox", { name: "Name for <name>", exact: true })` and `inputValue()`.
- The instructor's page does not live-update the roster in this journey; `reload()` before looking.
- Codes are per course. The card inside one course creates that course's code; open another course from `All courses` to see its card.
- After `Replace this code` the card asks for confirmation: `Replace it` / `Keep it`.
- A teaching account that owns no course is offered the code box first (`Before we set up a course`). A journey that wants an instructor must press `Set up my course` and name a course — `setUpCourse` does both.
- `Copy code` / `Copy message` write to the clipboard; headless Chromium needs clipboard permissions to read it back. Read the code off the card instead.
