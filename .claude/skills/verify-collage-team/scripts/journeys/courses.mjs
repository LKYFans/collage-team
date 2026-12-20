// Feature: courses (features/courses.md).
// An instructor starts with no course, names two on the Courses page, enters
// one, leaves by All courses, and the URL and Back follow. A student joins one
// at sign-up and the other from "Join another class", lands in the class just
// joined, and moves between the two from their own course list. Proof:
// screenshots + ARIA snapshots, and the course rows read back from the database.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { launch, open, signUp, proof, email, step, expectVisible, BASE, EVIDENCE } from "../lib.mjs";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const facultyEmail = email("faculty");
const studentEmail = email("student");
const CHEM = "Introduction to Chemistry";
const HIST = "World History";

/** The student code for one of the instructor's courses, created if it has none. */
async function codeFor(f, courseName) {
  if (await f.getByRole("button", { name: "All courses" }).count()) {
    await f.getByRole("button", { name: "All courses" }).click();
  }
  await f.getByRole("button", { name: new RegExp(`^${courseName}`) }).click();
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("button", { name: "Class code" }).click();
  const create = f.getByRole("button", { name: "Create one" });
  await expectVisible(f, create.or(f.getByRole("button", { name: "Copy code" })), `the code card for ${courseName}`);
  if (await create.count()) await create.click();
  const codeEl = f.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await expectVisible(f, codeEl, `a student code for ${courseName}`);
  return (await codeEl.first().innerText()).trim();
}

const browser = await launch();
try {
  // 1. A new instructor owns nothing and is asked to name a course.
  const f = await open(browser, "faculty");
  await signUp(f, { side: "teach", name: "Verify Faculty", address: facultyEmail });
  await f.getByRole("button", { name: "Set up my course" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Courses", level: 1 }), "the Courses page");
  await expectVisible(f, f.getByText("Create your first course"), "the first-course form");
  if (await f.getByText("Applied Physics 50").count()) throw new Error("A course was provisioned for a new account");
  await proof(f, "01-faculty-no-courses");

  // 2. Name one, with a section and a term.
  await f.getByRole("textbox", { name: "Course name" }).fill(CHEM);
  await f.getByRole("textbox", { name: /^Section or code/ }).fill("CHEM 101-A");
  await f.getByRole("textbox", { name: /^Term/ }).fill("Spring 2027");
  await f.getByRole("button", { name: "Create course" }).click();
  await expectVisible(f, f.getByRole("button", { name: new RegExp(`^${CHEM}`) }), "the new course's card");
  await expectVisible(f, f.getByText(`Created “${CHEM}”`), "the created status");
  await proof(f, "02-faculty-course-created");

  // 3. Enter it; the URL names it; All courses leaves it.
  await f.getByRole("button", { name: new RegExp(`^${CHEM}`) }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), "Activities inside the course");
  await expectVisible(f, f.getByRole("button", { name: "All courses" }), "the All courses link");
  if (!/[?&]c=/.test(f.url())) throw new Error(`The course is not on the URL: ${f.url()}`);
  await proof(f, "03-faculty-in-course");
  await f.getByRole("button", { name: "All courses" }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Courses", level: 1 }), "back on the Courses page");
  if (/[?&]c=/.test(f.url())) throw new Error(`The Courses page still names a course: ${f.url()}`);

  // 4. A second course; Back walks out of it and into the first.
  await f.getByRole("button", { name: "New course" }).click();
  await f.getByRole("textbox", { name: "Course name" }).fill(HIST);
  await f.getByRole("button", { name: "Create course" }).click();
  await f.getByRole("button", { name: new RegExp(`^${HIST}`) }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), `Activities in ${HIST}`);
  await f.goBack();
  await expectVisible(f, f.getByRole("heading", { name: "Courses", level: 1 }), "Back to the Courses page");
  await f.goBack();
  await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), "Back into the first course");
  await expectVisible(f, f.getByRole("button", { name: CHEM }), `the sidebar naming ${CHEM}`);
  await proof(f, "04-faculty-back-into-first");

  // 5. The two rows, owned by the instructor, named as typed.
  const sql =
    "select c.name, c.code, c.term from courses c join auth.users o on o.id = c.owner_id " +
    `where lower(o.email) = lower('${facultyEmail}') order by c.name`;
  const rows = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, "05-db-courses.txt"), `-- ${sql}\n${rows}`);
  step(`db courses:\n${rows.trim()}`);
  if (!rows.includes(`${CHEM} | CHEM 101-A | Spring 2027`) || !rows.includes(`${HIST} |  | `) || rows.trim().split("\n").length !== 3) {
    throw new Error("The instructor's course rows are not exactly the two named on the Courses page");
  }

  // 6. A student joins one class at sign-up: straight in, no course list.
  const chemCode = await codeFor(f, CHEM);
  const histCode = await codeFor(f, HIST);
  const s = await open(browser, "student");
  await signUp(s, { side: "join", name: "Verify Student", address: studentEmail, code: chemCode });
  await s.getByRole("button", { name: "Continue" }).click();
  await expectVisible(s, s.getByText(studentEmail), "the student app");
  await expectVisible(s, s.getByText(CHEM).first(), `the student in ${CHEM}`);
  if (await s.getByRole("button", { name: "All courses" }).count()) throw new Error("All courses shown with one class");
  await proof(s, "06-student-one-class");

  // 7. A second class from inside the app lands in that class.
  await s.getByRole("button", { name: "Join another class" }).click();
  await s.getByRole("textbox", { name: /^Class code/ }).fill(histCode);
  await s.getByRole("button", { name: "Join course" }).click();
  await expectVisible(s, s.getByRole("button", { name: "All courses" }), "All courses once in two classes");
  await expectVisible(s, s.getByText("Nothing assigned yet"), "an assignment list");
  await expectVisible(s, s.getByText(`When your instructor posts an activity in ${HIST}`), `the student in ${HIST}`);
  await proof(s, "07-student-joined-second");

  // 8. The student's course list, and into the other class; a reload keeps it.
  await s.getByRole("button", { name: "All courses" }).click();
  await expectVisible(s, s.getByRole("heading", { name: "Your courses" }), "the student's course list");
  await proof(s, "08-student-course-list");
  await s.getByRole("button", { name: new RegExp(`^${CHEM}`) }).click();
  await expectVisible(s, s.getByText(`When your instructor posts an activity in ${CHEM}`), `the student back in ${CHEM}`);
  await s.reload();
  await expectVisible(s, s.getByText(`When your instructor posts an activity in ${CHEM}`), `a reload staying in ${CHEM}`);

  // 9. A fresh visit: the course list, for both of them.
  const s2 = await s.context().newPage();
  await s2.goto(BASE + "/ck");
  await expectVisible(s2, s2.getByRole("heading", { name: "Your courses" }), "a new student tab on the course list");
  const f2 = await f.context().newPage();
  await f2.goto(BASE + "/ck");
  await expectVisible(f2, f2.getByRole("heading", { name: "Courses", level: 1 }), "a new faculty tab on the Courses page");
  step("PASS courses");
} finally {
  await browser.close();
}
