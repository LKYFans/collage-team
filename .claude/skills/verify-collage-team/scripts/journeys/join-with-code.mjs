// Feature: join-with-code (features/join-with-code.md).
// An instructor sets up a course and creates its student code; a student signs
// up with that code; the student lands in the student app on that course, and
// the instructor's roster shows them. Proof: screenshots + ARIA snapshots of
// each side, and the roster row read back from the database.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { launch, open, signUp, setUpCourse, proof, email, step, expectVisible, EVIDENCE } from "../lib.mjs";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const facultyEmail = email("faculty");
const studentEmail = email("student");
const studentName = `Verify Student ${Date.now() % 100000}`;
const COURSE = "Verify Course";
const SECTION = "VC-A";

const browser = await launch();
try {
  // 1. The instructor makes an account and names a course on the Courses page.
  const f = await open(browser, "faculty");
  await signUp(f, { side: "teach", name: "Verify Faculty", address: facultyEmail });
  await expectVisible(f, f.getByText("Before we set up a course"), "the choose-a-side screen");
  await setUpCourse(f, { name: COURSE, code: SECTION, term: "Fall" });
  await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), "the faculty Activities screen");
  await proof(f, "01-faculty-course-ready");

  // 2. Roster and teams → Class code → Create code.
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams" }), "the Roster and teams screen");
  await f.getByRole("button", { name: "Class code" }).click();
  const create = f.getByRole("button", { name: "Create code" });
  await expectVisible(f, create.or(f.getByRole("button", { name: "Copy code" })), "the student invite code card");
  if (await create.count()) await create.click();
  const codeEl = f.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await expectVisible(f, codeEl, "a student invite code");
  const code = (await codeEl.first().innerText()).trim();
  step(`student invite code: ${code}`);
  await proof(f, "02-faculty-code-created");

  // 3. The student signs up with the code, in a browser of their own.
  const s = await open(browser, "student");
  await signUp(s, { side: "join", name: studentName, address: studentEmail, code });
  await expectVisible(s, s.getByText(new RegExp(`You.re on ${COURSE} · ${SECTION}`)), "the joined confirmation naming the instructor's course");
  await proof(s, "03-student-joined");
  await s.getByRole("button", { name: "Continue" }).click();
  await expectVisible(s, s.getByText(studentEmail), "the student app, signed in as the student");
  await proof(s, "03b-student-app");

  // 4. The instructor's roster now shows the student (reload: a fresh read, not cached state).
  await f.reload();
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  // Roster names are editable boxes, so the name is a textbox's value, not text.
  const nameBox = f.getByRole("textbox", { name: `Name for ${studentName}`, exact: true });
  await expectVisible(f, nameBox, "the student's name on the instructor's roster");
  if ((await nameBox.inputValue()) !== studentName) throw new Error("Roster name box does not hold the student's name");
  await expectVisible(f, f.getByText(`${SECTION} · 1 student`), `the roster count of one student on ${SECTION}`);
  await proof(f, "04-faculty-roster-shows-student");

  // 5. Side effect: the roster row exists in the database, on the instructor's course.
  const sql =
    "select s.name, s.email, c.name as course, c.code as section, (s.user_id is not null) as linked_to_account " +
    "from students s join courses c on c.id = s.course_id join auth.users o on o.id = c.owner_id " +
    `where lower(s.email) = lower('${studentEmail}') and lower(o.email) = lower('${facultyEmail}')`;
  const rows = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, "05-db-roster-row.txt"), `-- ${sql}\n${rows}`);
  step(`db roster row:\n${rows.trim()}`);
  if (!rows.includes(studentEmail) || !rows.includes(SECTION) || !rows.trim().endsWith("t")) {
    throw new Error("The roster row for the student is missing, on the wrong course, or not linked to the account");
  }
  step("PASS join-with-code");
} finally {
  await browser.close();
}
