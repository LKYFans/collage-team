# AP 50 rules

Everything in the code that is specific to AP 50, and what happens to each piece in the rework. The general product should work for any class. AP 50's behaviour moves into **class rules**, which live in their own folder (`src/classRules/ap50/`) and are switched on per class from the admin page.

Each item falls into one of four groups:

1. **AP 50 class rules.** AP 50's own way of working. Off for every other class.
2. **Common class rules.** Started with AP 50, but plenty of classes will want them. Any class can switch them on.
3. **Kept as standard.** Started with AP 50, but they're good defaults for every class. They stay in the general product.
4. **Wording, branding and dead code.** Rename or delete; no rule needed.

## 1. AP 50 class rules

AP 50's classes have all seven on. Every other class has them off and gets the standard behaviour.

| Rule | What it does | Bucket | Standard behaviour (rule off) | Database change |
|---|---|---|---|---|
| **AP 50 activity kinds** | "Add activity" offers Challenge, Combo, Skills and Amplify, each with a fixed shape: Challenge and Amplify are individual + team, Combo and Skills are individual. A new activity starts as a Combo. | Assignments | One "Assignment" kind; the instructor picks individual, team or both, and completion or points, per activity. | Yes: allow the new kind in the type check, and store the scope (today it's only implied by the kind). |
| **Amplify is answered on Amplify** | An Amplify's individual half isn't handed in here. Students see "Answered elsewhere" and graders are told to open the Amplify report. Needs the activity kinds rule. | Assignments | Students hand in here. (A general "answered on another platform" option per activity could come later.) | No |
| **Combo rubric filled in automatically** | A blank Combo marked by points gets AP 50's Gradescope rubric: six questions (Challenge Problem 1 and 2, At-home effort and Mark-up; Tutorial screens 1 and 2) worth 20, with every rung's wording. It never overwrites a rubric that has content. | Assignments | A new activity starts with an empty rubric. (Saved rubric templates could come later, with this as one of them.) | No |
| **A Combo is one PDF** | For Combos only, students hand in one PDF without matching pages to questions, the grader reads the whole file, and questions can't have sub-questions. | Assignments | Page matching and sub-questions work the same for every activity. | No |
| **A week is worth 30** | A Combo absorbs the completion activities of its week: grading shows the week's total and its parts, warns if the Combo itself was priced at 30, and asks before releasing while a completion is unmarked. | Assignments | Each activity is graded and released out of its own total. | No |
| **Earlier weeks turn Late** | In the gradebook, work missing from any week before the live week shows "Late", whatever its due date. | Gradebook | Late comes from the due date, as it already does on the student side and the activity page. | No |
| **AP 50's check-in sheet** | Two check-ins per team each session, each with a presenter scored 1–5 on "Preparation and understanding" and "Engagement and reflection". An absent student gets 0. The check-in CSV gives each day the average of the marked scores, out of 5. | Live discussion grading | The class sets how many check-ins per team and names its own scores. (First version: the class names the two scores; the count stays at two.) | Only if the count or the number of scores becomes configurable: the slot and score checks in 0016 and 0041. |

**Status: done (`0068_class_rules.sql`, `src/classRules/`).** Every class that existed got all eight rules (these seven and the common one below), on, so AP 50 works as before. A class made since gets none. Platform admins switch them with `set_course_rule`, logged in `class_changes`. Each rule is a small module that general code asks at the place it plugs in:

- **Activity kinds** (`src/classRules/ap50/activityKinds.ts`):
  - the new kind is `assignment`, and `activities.scope` holds who hands one in (0068); everything reads scope through `scopeOf()` in `src/checkins/types.ts`, never from the kind alone;
  - "+ Activity" makes a Combo with the rule on, else an Assignment each student hands in (`src/faculty/ActivitiesScreen.tsx`);
  - the activity page offers the four AP 50 kinds with the rule on, else Assignment and a "Handed in by" choice; an activity keeps a kind the class no longer offers (`src/faculty/ActivityDetail.tsx`);
  - completion or points was already a choice per activity (0019).
- **Amplify elsewhere** (`src/classRules/ap50/amplifyElsewhere.ts`): read by the student list (`studentData.ts`, which stores it on each assignment), the grading screen and the activity page's Reopen controls.
- **Combo rubric:** `seedComboIfBlank` in `src/faculty/facultyData.ts`, the Rubric page's blank-combo check and the activity page's kind change.
- **Combo as one PDF** (`src/classRules/ap50/comboOnePdf.ts`): the hand-in screen, the grading screen and the Rubric page.
- **A week is worth 30:** `autoCompletionParts` and `comboTotal` in `src/faculty/model.ts`, so grading and review both follow it.
- **Earlier weeks turn Late:** `cellFor` in `src/faculty/model.ts`. Off, a gradebook cell is late once its due date has passed (a team cell goes by the team deadline when there is one).
- **Check-in sheet** (`src/classRules/ap50/checkinSheet.ts`): off, the sheet's headings and the student's card use `courses.checkin_scores` (0068), "Score 1" and "Score 2" until the instructor names them on the sheet. The count stays at two and the export is unchanged: it averages the marked scores whatever they are called.

Tests: `src/classRules/rules.test.ts` takes each rule on and off; `registry.test.ts` checks the registry against 0068; the screens are covered in `activityKindsRule.test.tsx`, `newActivityKind.test.tsx`, `CheckInScreen.test.tsx`, `amplifyIndiv.test.tsx`, `handInDeadline.test.tsx`, `ActivityDetail.test.tsx` and `src/checkins/studentRules.test.ts`; the database side in `supabase/tests/0068_class_rules.sql`.

## 2. Common class rules

| Rule | What it does | Bucket | Standard behaviour (rule off) | Database change |
|---|---|---|---|---|
| **Hand-ins close at the deadline** | After the due time a student can't hand in, take back or change their individual work unless staff reopen it for them. Work handed in through a reopen still shows Late. Team work never closes. On for AP 50. | Assignments | Hand in any time; work after the due date is marked Late. | Yes: `hand_in_open()` (0044) reads the class's rule instead of always closing. |

**Status: done (0068).** The database reads the rule in `hand_in_open()` (`course_rule_on(course_id, 'common.handins_close')`), so the deadline trigger and the file, page and storage policies follow it. The apps ask `src/classRules/common/handinsClose.ts`: off, the hand-in stays open past the deadline and says what arrives is late, and the activity page offers no Reopen, since nothing closes.

### One rule becomes a TF permission instead

**Rubric editing by one named TF.** *Done (`0066`).* `can_write_rubric` used to let the owner edit rubrics, plus one TF identified by a hard-coded email address (migrations 0036, 0037). It is now a setting on each TF, "Edits rubrics", beside their name on the TFs page; it still needs grading on for TFs. The migration turned it on for the TF the old rule named, reading the address from the database rather than copying it, so AP 50 works as before. The database function reads the setting, not an email.

## 3. Kept as standard

These started in AP 50 but suit any class. They stay in the general product, unchanged or with small generalisations.

| What | Why it stays | Small change |
|---|---|---|
| **Grade export with one column per activity** ("Kelly's columns", `src/faculty/exportTerm.ts:148-277`) | Any LMS can take per-activity points; AP 50's 30 comes out of the sum without special code. | Call it an LMS export, not Canvas only, and allow a range of weeks or the whole term, not only one week. |
| **TF switches and review before release** (0007, 0038, 0055; `src/faculty/FacultyApp.tsx:113-165`) | Already per class. | None. |
| **Live questions' team rules**: credit halves with each try, team leader and roll call, select-all is all-or-nothing (0049–0057) | Standard team-based-learning practice. | Open question: should leader and roll call be optional? |
| **Live question defaults** (0047) | Already per activity. | None. |
| **Peer evaluation defaults**: five CATME-style categories, anonymity, a 2-point late penalty (`src/teameval/defaults.ts`; 0058, 0060, 0061) | Sensible for any class, and editable per evaluation. | Drop the AP 50 example from the AI tool's description (`src/assistant/teamEvalTool.ts:53`). |
| **Project defaults**: two graders, a reason with every score (0059, 0062) | Sensible for any class. | Rename the default "Physics" category to something subject-neutral (`src/projects/defaults.ts:37-46`). |
| **Team defaults**: size 4, "Team N", how odd numbers split (`src/checkins/TeamsPillar.tsx:28-38`, `src/faculty/assistant/formTeams.ts`) | Sensible for any class. | None. |
| **Grading arithmetic** (`src/faculty/model.ts`, `recompute_result_score` in 0058) | General. | None. |
| **One PDF per hand-in with pages matched to questions** (0015) | General. | None. |
| **Team audio** (0013) | General. | None. |
| **Weeks**: every activity sits in a week; "Week N" | Most courses run by week. | Make the word a class setting ("Week", "Unit", "Session"). |

## 4. Wording, branding and dead code

**Remove:** the two "Applied Physics 50" sections every new instructor gets. This isn't a class rule; it stops for everyone. Classes are created from the admin page instead, so that path must exist first (today the app has no way to create a class at all).

- `src/checkins/data.ts:258-366` (`COURSE_NAME`, `SESSION_CODES`, `ensureSessions`), called from `src/faculty/FacultyApp.tsx:544`.
- Its error message ("Couldn't create your AP 50 sessions", `data.ts:52-57`).
- The "Applied Physics 50" fallback titles (`src/faculty/FacultyApp.tsx:1144`, `src/student/StudentApp.tsx:917`).

**Make general:**

- **Login placeholder:** the Harvard email (`src/checkins/AuthGate.tsx:541-554`).
- **AI prompts:**
  - "a physics student" in the live-explanation prompt (`src/assistant/server/liveExplain.ts:19,23`);
  - the import prompt assumes a Learning Catalytics export (`src/assistant/server/liveImport.ts:147-166`);
  - the assistant calls the instructor "she" (`src/assistant/prompt.ts:85-118`, `src/assistant/teamEvalPrompt.ts:73,87`).
- **Physics placeholders:** "e.g. F/2" in `src/faculty/live/DraftQuestionCard.tsx:253` and `src/student/live/OnYourOwn.tsx:394`.
- **"Canvas"** in copy (`src/faculty/ActivityDetail.tsx:1233`, `src/faculty/GradingScreen.tsx:951`, `src/faculty/TeamsScreen.tsx`).
- **"Tutorial"** (`src/faculty/CheckInScreen.tsx:592`, `src/student/SubmitScreen.tsx:180`, `src/faculty/RubricBuilder.tsx:1503-1507`).
- **"TF":** Harvard's word for teaching assistants, used in about 70 places. Could become a class setting later; not urgent.
- **The README.**

**Delete (unreachable):**

- `src/checkins/ClassCheckins.tsx`, `src/checkins/ActivitiesPillar.tsx` and `src/checkins/GradebookPillar.tsx`. Nothing imports them, and they hold most of the old AP 50 wording.
- `createCheckIn`'s defaults (`src/checkins/data.ts:723-735`), used only by those files.
- The `activities.resubmit_mode` column, read only by those files.

**Check before deleting:** `activities.stage`. Nothing live writes it, but `src/checkins/studentData.ts:208-216` and `src/student/Assignments.tsx:222` still read it for "Late" and "closed". Query AP 50's data for non-zero values first.

## Open questions

1. **Hand-ins close at the deadline:** should new classes have it on or off? (It's a common rule above, off unless switched on.)
2. **Leader and roll call in live questions:** wanted for every class, or AP 50 practice? It's in SQL either way.
3. **What a completion is worth:** the gradebook percentage counts completions as nothing, while the week-of-30 rule and the grade export count them as their points. This is a general question, not an AP 50 one.
4. **Live scoring and the release switch:** a TF who scores a live session always sends it for review, even when TFs may release (0047, 0049, 0053). Team evaluation follows the switch. Intended?
5. **Which AP 50 kinds are in use:** does AP 50's data contain Skills or Challenge activities? This decides how much of the activity-kinds rule has to be kept.
