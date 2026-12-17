# Buckets: definitions

A **bucket** is one piece of functionality that a platform admin switches on or off for a class. This page defines each bucket: what it's for, who uses it, what exists today and what still has to be built.

Status:

- **Built**: works today, in AP 50.
- **Partly built**: some pieces exist and are scattered; the bucket as described doesn't exist yet.
- **To build**: nothing usable exists.
- **To define**: requested, but what it should do isn't settled.

## Rules every bucket follows

1. **Off hides, never deletes.** Switching a bucket off hides its screens and stops new work in it; the database refuses students' writes to it (`0070`). Its activities, grades, files and settings stay where they are. Switching it back on shows everything as it was. Platform admins switch buckets (`set_course_bucket`, `0067`); each change is logged.
2. **A bucket deletes only its own data.** Nothing done in one bucket may delete another bucket's data. (Today re-forming teams deletes other buckets' data. That gets fixed before any switch exists.)
3. **A bucket shows only when everything it needs is on.** If Teams is off, Project grading is hidden too, and comes back when Teams does.
4. **Class rules change how a bucket works for one class.** A bucket works the standard way in every class. A class rule (for example, AP 50's "a week is worth 30") is written once and switched on only for the classes that want it. See [AP 50 rules](ap50-rules.md).

## The basics (always on, not a bucket)

Every class has these, whatever buckets are on:

- the class itself: name, term, instructor;
- the roster and the student join code;
- TFs and what each is allowed to do;
- weeks (the class's schedule);
- the activity list, which every bucket that adds activities shares;
- the gradebook and the grade export;
- attendance (who was absent from an activity), which Live discussion grading and Live questions both use.

**Its data:** `courses`, `profiles`, `students`, `course_invites`, `course_tfs`, `tf_invitation_declines`, `course_weeks`, `activities`, `check_ins`, `check_in_results` (the gradebook), `tutorial_absences` (attendance); the switches: `buckets`, `course_buckets`, `class_changes`, `platform_admins`, `class_rules`, `course_rules`; the platform's own settings: `platform_settings`, `ai_allowed` (who may use the AI helper).

## Summary

| Bucket | Status | Asked for by | Needs |
|---|---|---|---|
| [Assignments](#assignments) | Built | Kelly ("post assignments") | – |
| [Teams](#teams) | Built | Kelly ("form teams") | – |
| [Live discussion grading](#live-discussion-grading) | Built | Kelly | Teams, Assignments |
| [Live questions](#live-questions) | Built | Kelly ("student live practice") | – (team mode needs Teams) |
| [Project grading](#project-grading) | Built | Kelly, Mark ("live project grading"); Youngjin ("project grading") | Teams |
| [Peer evaluation](#peer-evaluation) | Built | No one; it exists already | Teams |
| [Team files](#team-files) | Built | No one; it exists already | Teams |
| [Instructor AI helper](#instructor-ai-helper) | Built | No one; it exists already | – |
| [Student progress](#student-progress) | Built | Kelly; Youngjin ("mainly AI use") | – |
| [On-platform work](#on-platform-work) | Built | Mark (no AI), Youngjin (with AI) | Assignments |
| [AI for students](#ai-for-students) | Built | Youngjin | On-platform work |
| [Formative checks](#formative-checks) | Built | Mark ("formative assessment") | – |

## Assignments

**For:** posting work, collecting it from students, and grading it.

**Who uses it:** the instructor posts and releases grades; TFs grade; students hand work in and see feedback.

**Built:**
- weekly activity list, with dates and visibility;
- students hand in typed answers, PDFs (with each page matched to a question) or team audio;
- rubric builder and grading screen; feedback with images;
- TFs mark, the instructor reviews and releases;
- reopening a hand-in for one student; duplicating an activity;
- the standard "Assignment" kind, where the instructor chooses who hands it in: each student, each team, or both (0068). AP 50's kinds (Challenge, Combo, Skills, Amplify) are a class rule.

**To build:** nothing essential.

**Its data:** `activity_questions`, `rubric_items`, `submission_marks`, `submission_files`, `submission_pages`, `hand_in_reopens`, `feedback_images`, `recordings`.

**Code:** `src/faculty/ActivitiesScreen.tsx`, `ActivityDetail.tsx`, `RubricBuilder.tsx`, `GradingScreen.tsx`, `ReviewScreen.tsx`; `src/student/Assignments.tsx`, `MyWork.tsx`, `PdfSubmit.tsx`; `src/checkins/data.ts`, `studentData.ts`, `submissions.ts`.

## Teams

**For:** putting students into teams and keeping those teams across the term.

**Who uses it:** the instructor forms teams; students see their team.

**Built:**
- form teams by size, import them from a spreadsheet, or have the AI helper form them by rules;
- several team sets, with one marked current;
- undo for imports and team changes; the Canvas team export;
- re-forming teams with recorded work makes a new team set and keeps the old one, and a team with recorded work is archived rather than deleted (`0064`), so no other bucket's data goes with it.

**Without it** (switched off), the Teams tab is "Students": the roster and the class code, which are the basics. Teams already formed are kept.

**Its data:** `team_sets`, `teams`, `team_members`, `activity_rosters` (who was on which team for each activity), `courses.current_team_set_id`.

**Code:** `src/faculty/TeamsScreen.tsx`, `src/checkins/TeamsPillar.tsx`, `teamImport.ts`, `rosterImport.ts`, `src/faculty/assistant/formTeams.ts`.

## Live discussion grading

**For:** staff marking each team's discussion while it happens in class. (In the code this is the "check-in sheet".)

**Who uses it:** the instructor and TFs mark; students see their own marks.

**Built:**
- one shared sheet per team activity that updates live across all graders;
- marks per presenter, absences, and which grader has which team;
- students see their marks with the activity.

**Built since:** each class names its own two scores on the sheet (0068). AP 50's "Preparation and understanding" and "Engagement and reflection" are a class rule.

**To build:**
- more or fewer than two check-ins per team, or than two scores;
- instructors play back team recordings (no screen does today).

**Its data:** `tutorial_marks`, `tutorial_graders`. (Absences are attendance, in the basics, because Live questions uses them too.)

**Code:** `src/faculty/CheckInScreen.tsx`, `CheckInPicker.tsx`, `ActivityTeamPanel.tsx`; `src/checkins/tutorial.ts`.

## Live questions

**For:** in-class questions that students answer alone, then together as a team, with results shown at the end.

**Who uses it:** the instructor runs the session; students answer; afterwards students can practise.

**Built:**
- question builder; the AI helper drafts questions from a PDF and writes explanations;
- answer alone, then team vote with a team leader and roll call;
- lock rules, results, releasing answers, practice after the session;
- scores go to the gradebook, individually or by team;
- its own TF switch, "Live questions" (`0065`), separate from Live discussion grading's check-in switch; roll call writes to attendance, which is in the basics.

**To build:**
- individual-only mode when Teams is off.

**Its data:** `live_state`, `live_questions`, `live_keys`, `live_responses`, `live_votes`, `live_locks`, `live_attempts`, `live_leader_votes`, `live_team_setup`, `live_explanations`.

**Code:** `src/live/`, `src/faculty/live/`, `src/student/live/`.

## Project grading

**For:** grading project presentations, usually live at a fair, by several graders at once.

**Who uses it:** the instructor sets up projects; graders (TFs, guest judges) score; students see released results.

**Built:**
- projects with categories and measured values;
- several graders per team, including guest judges by name;
- live-updating grading sheets, a leaderboard, released results, CSV export.

**To build:**
- decide whether projects can belong to one student instead of a team (Mark's and Youngjin's classes may need it);
- decide whether project grades go into the gradebook and Canvas export (today they don't).

**Its data:** `projects`, `project_categories`, `project_gradings`, `project_scores`.

**Code:** `src/projects/`, `src/faculty/projects/`, `src/student/projects/`.

## Peer evaluation

**For:** students rating their teammates' contribution (CATME-style).

**Who uses it:** the instructor sets it up and reads results; students fill it in.

**Built:** categories and questions, comments, anonymity options, late penalties, results, instructor notes; the AI helper can fill in the setup.

**To build:** nothing essential.

**Its data:** `te_settings`, `te_categories`, `te_questions`, `te_ratings`, `te_comments`, `te_submissions`, `te_notes`.

**Code:** `src/teameval/`, `src/faculty/teameval/`, `src/student/teameval/`.

## Team files

**For:** a shared drive for each team.

**Who uses it:** students.

**Built:** folders, file previews, team recordings shown in the drive.

**To build:** an instructor view of each team's files (today instructors can only delete them in bulk at the end of term).

**Its data:** `team_resources`, `team_folders`.

**Code:** `src/student/TeamResources.tsx`, `FileViewer.tsx`; `src/checkins/resources.ts`.

## Instructor AI helper

**For:** saving the instructor time: drafting, sorting and filling in.

**Who uses it:** the course owner only.

**Built:** forms teams by rules, seats students, imports rosters from attachments, fills in peer-evaluation setup, drafts live questions from a PDF and writes explanations. It only proposes changes; the instructor applies them.

**Built:** on or off per class, as a bucket (`0067`).

**To build:** switching it from the admin page (phase 3). The server-wide setting and its email allow-list still apply on top, until the allow-list moves into the database.

**Its data:** none of its own.

**Code:** `src/assistant/`, `src/faculty/assistant/`, `app/api/assistant/`, `app/api/live-import/`, `app/api/live-explain/`.

## Student progress

**For:** one page per student showing how they're doing across everything their class uses.

**Who uses it:** the instructor and TFs. Students don't see it.

**Built (`0073`):**
- a Progress tab listing every student: how much they've handed in, how many items are late, their grade so far, and, when those buckets are on, their drafts, notes and questions to the AI tutor;
- "Falling behind" marks a student with two or more items late, and the page says so; the list sorts by name, most late or lowest grade, or shows only who's falling behind;
- a page per student: every item they can see, newest week first, where it stands (team work read through their team), and their drafts, notes and questions on each; each item opens its activity;
- it counts only what students can see now, of buckets that are on. Each item's state and the grade come from the gradebook's own code, so the two pages always agree.

**To build:**
- progress over time, not just where things stand today;
- live-question and check-in participation on the student's page;
- perhaps a view for the student.

**Its data:** none of its own; it reads other buckets.

Drafts, notes and questions are counted by `class_work_counts()`, which reads as the person asking, so row-level security decides whose rows they see. Switching the bucket off only hides the tab.

**Code:** `src/faculty/ProgressScreen.tsx`, `progressModel.ts`; `loadWorkCounts` in `src/work/data.ts`.

## On-platform work

**For:** students doing their work inside the platform, so their thinking process is kept and can be seen, not just the final answer.

**Who uses it:** students work; the instructor and TFs look at how the work developed.

**Built (`0071`):**
- a work space for an assignment a student hands in on their own: it saves every draft as they type, numbered 1, 2, 3..., and any one can be put back in the answer box;
- sticky notes beside the answer (Mark's example), each tagged with the draft it was written beside;
- on the activity page, "How students worked": each student's drafts on a slider and their notes, for the instructor and TFs.

Drafts and notes are never changed or deleted, by anyone. Only the student adds them, only while the bucket is on, only on an assignment of their class that is open to them. Off for every class until a platform admin switches it on.

**Not yet:** team work keeps the plain answer box; PDF pages aren't part of the drafts.

**Its data:** `work_drafts`, `work_notes`.

## AI for students

**For:** an AI tutor students use while working, with every use kept for their instructor to read.

**Who uses it:** students ask it; the instructor and TFs read how it was used.

**Built (`0072`):**
- a tutor beside the student's work (On-platform work): it asks questions back and points at what to look at, and doesn't write the answer for them. Each question goes with the assignment's brief and the student's latest draft, so the tutor talks about their work;
- on for a class from the admin page; then on for every assignment of that class, and the instructor can turn it off for one on the activity page;
- every question and every answer kept, tagged with the draft the student was on; on the activity page, "How students worked" shows each student's conversation beside their drafts;
- the same site switch as the instructor's AI (admin page) turns it off for everyone.

Questions and answers are never changed or deleted, by anyone. Only the student asks, only while the bucket is on, only on an assignment of their class that is open to them. A student can ask 100 questions an assignment in a day. Off for every class until a platform admin switches it on.

**Known limit:** the answer is written with the student's own sign-in (the server holds no key that could write past them), so a student who calls the database directly could put an answer of their own making under one of their own questions, once. They can't change or remove anything kept, or reach anyone else's.

**Not yet:** team work has no tutor; a summary of AI use across the class belongs to Student progress.

**Needs:** On-platform work.

**Its data:** `student_ai_messages`.

**Code:** `src/student/Tutor.tsx`, `src/work/tutor.ts`, `src/assistant/server/studentTutor.ts`, `studentAiHandle.ts`, `app/api/student-ai/`.

## Formative checks

**For:** short quizzes, like a Google Form, that mark themselves and show students what they got right: checking understanding as the course goes, rather than grading it.

**Who uses it:** the instructor writes the quiz; students take it; the instructor and TFs read how the class did.

**Built (`0074`):**
- a new kind of activity, Quiz, on "+ Activity". A card per question, its kind picked from a list: multiple choice, checkboxes, short answer, paragraph, number, math expression, or a 1–5 scale. Each can have a picture. "Start from a PDF" drafts the questions, as it does for live questions (when the Instructor AI helper is on);
- the right answer is set on the card: tick the right option, type the number and how far off still counts, or list the answers that count (capitals and spaces don't matter; an expression counts in any equivalent form, checked as live questions check them). Paragraphs and scales are never marked; the instructor reads them. A question with no right answer set isn't marked either;
- per quiz: counts for completion (the default) or for its score; right answers shown as soon as a student hands it in, or after the due date; retakes allowed (their best try counts) or one try;
- students fill it in like a form and hand it in. It is marked there and then: they see their score and right or wrong on each question straight away, with the right answers and the instructor's explanations when the quiz shows them. Their answers are kept on their device until they hand it in;
- handing it in shows as turned in in the gradebook. "Put in the gradebook" on the quiz's page writes complete, or each student's best score; released when the person can release grades, sent for review otherwise. It closes at the due date only where the class closes hand-ins then (the class rule), and reopening a student's hand-in reopens it;
- the quiz's page: a summary card per question, like a Google Form's responses (how many got it right, how the answers spread, most-missed first, counting first, latest or best tries), and a row per student with their tries and every answer.

Once a student has handed it in, questions can't be added, removed or change kind, and options can't be added or removed. Wording, pictures, right answers and points can still change, and changing a right answer or points re-marks everyone. Only the instructor writes quizzes; TFs read them and can put them in the gradebook when they may grade. Off for every class until a platform admin switches it on.

**Not yet:** a time limit; questions drawn at random from a bank; sections and page breaks.

**Its data:** `quiz_settings`, `quiz_questions`, `quiz_keys`, `quiz_attempts`, `quiz_answers`.

**Code:** `src/quiz/`, `src/faculty/quiz/`, `src/student/quiz/QuizAssignment.tsx`.
