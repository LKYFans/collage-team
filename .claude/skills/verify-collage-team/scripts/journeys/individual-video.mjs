// Feature: activities (features/activities.md), sub-feature `video-individual`.
// An instructor makes a Video submission and sets `Handed in by` to
// `Each student` (0072); a student who was on the roster and one who joins
// afterwards each hand in their own video; the instructor's list has a row per
// student, not per team. Proof: screenshots of each side, and the rows read
// back from the database: one team of one per student, one video each.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { launch, open, signUp, setUpCourse, proof, email, step, expectVisible, EVIDENCE } from "../lib.mjs";

const DB_URL = process.env.CK_DB_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const db = (file, sql) => {
  const rows = execFileSync("psql", [DB_URL, "-X", "-A", "-F", " | ", "-P", "footer=off", "-c", sql], { encoding: "utf8" });
  writeFileSync(join(EVIDENCE, file), `-- ${sql}\n${rows}`);
  step(`db ${file}:\n${rows.trim()}`);
  return rows;
};

// A two-second clip the bucket takes (webm), made here so the journey needs no fixture.
mkdirSync(".verify/scratch", { recursive: true });
const CLIP = ".verify/scratch/individual-video-clip.webm";
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=2:size=160x120:rate=10", "-c:v", "libvpx", "-b:v", "50k", CLIP]);

const facultyEmail = email("faculty");
const tag = Date.now() % 100000;
const early = { name: `Early Student ${tag}`, address: email("early") };
const late = { name: `Late Student ${tag}`, address: email("late") };
const TITLE = "Verify pitch";

async function join_(browser, who, code) {
  const s = await open(browser, who.name.split(" ")[0].toLowerCase());
  await signUp(s, { side: "join", name: who.name, address: who.address, code });
  await s.getByRole("button", { name: "Continue" }).click();
  await expectVisible(s, s.getByText(who.address), `${who.name} in the student app`);
  return s;
}

async function handIn(s, who, shot) {
  await s.reload();
  const row = s.getByRole("button", { name: new RegExp(`^Video ${TITLE} Individual`) });
  await expectVisible(s, row, `${who.name}: the video listed as Individual`);
  await expectVisible(s, row.filter({ hasText: "Hand in your video" }), `${who.name}: "Hand in your video"`);
  await row.click();
  await expectVisible(s, s.getByRole("button", { name: /Upload your video/ }), `${who.name}: Upload your video`);
  await proof(s, `${shot}-before`);
  await s.getByLabel("Choose your video").setInputFiles(CLIP);
  await expectVisible(s, s.getByText("Handed in", { exact: true }), `${who.name}: handed in`);
  await expectVisible(s, s.getByText(/Only you and course staff can watch your video\./), `${who.name}: who can watch`);
  await proof(s, `${shot}-handed-in`);
}

const browser = await launch();
try {
  const f = await open(browser, "faculty");
  await signUp(f, { side: "teach", name: "Verify Faculty", address: facultyEmail });
  await setUpCourse(f, { name: "Verify Videos", code: "VV-A" });
  await expectVisible(f, f.getByRole("heading", { name: "Activities", level: 1 }), "faculty Activities");

  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await f.getByRole("button", { name: "Class code" }).click();
  const create = f.getByRole("button", { name: "Create code" });
  await expectVisible(f, create.or(f.getByRole("button", { name: "Copy code" })), "the invite code card");
  if (await create.count()) await create.click();
  const codeEl = f.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await expectVisible(f, codeEl, "a student invite code");
  const code = (await codeEl.first().innerText()).trim();

  const s1 = await join_(browser, early, code);

  // The activity, handed in by each student, open to them.
  await f.reload();
  await f.getByRole("button", { name: "Activities", exact: true }).click();
  await f.getByRole("button", { name: "New week" }).click();
  await expectVisible(f, f.getByText(/Week 1 added/), "Week 1 added");
  await f.getByRole("button", { name: "Activity", exact: true }).click();
  await f.getByRole("menuitem", { name: /^Video submission One per team or per student/ }).click();
  await f.getByRole("textbox", { name: "Activity title" }).fill(TITLE);
  const by = f.getByRole("combobox", { name: "Handed in by" });
  await expectVisible(f, by, "the Handed in by setting");
  if ((await by.inputValue()) !== "team") throw new Error("A new video submission should start as Each team");
  await by.selectOption({ label: "Each student" });
  await f.getByRole("switch", { name: "Open to students" }).click();
  await expectVisible(f, f.getByText("Open to students", { exact: true }), "open to students");
  await proof(f, "01-faculty-settings-each-student");
  await f.getByRole("button", { name: "Save and continue" }).click();
  await expectVisible(f, f.getByRole("heading", { name: /Rubric/ }).first(), "on to the rubric");

  db("02-db-after-switch.txt",
    `select p.individual, ts.solo, ts.activity_id = a.id as for_this_activity, (select count(*) from teams t where t.team_set_id = ts.id) as teams, (select count(*) from students st where st.course_id = a.course_id) as students, (select c.current_team_set_id is null from courses c where c.id = a.course_id) as class_has_no_teams from activities a join projects p on p.activity_id = a.id join team_sets ts on ts.id = p.team_set_id join auth.users o on o.id = (select owner_id from courses where id = a.course_id) where lower(o.email) = lower('${facultyEmail}')`);

  // A student who joins after the switch gets a row of their own too.
  const s2 = await join_(browser, late, code);

  await handIn(s1, early, "03-early");
  await handIn(s2, late, "04-late");

  // Each sees only their own.
  const rows = db("05-db-videos.txt",
    `select st.name as student, t.name as team_of_one, (select count(*) from team_members m where m.team_id = t.id) as members, v.mime from project_videos v join teams t on t.id = v.team_id join team_members tm on tm.team_id = t.id join students st on st.id = tm.student_id join projects p on p.id = v.project_id join courses c on c.id = p.course_id join auth.users o on o.id = c.owner_id where lower(o.email) = lower('${facultyEmail}') order by st.name`);
  for (const who of [early, late]) {
    if (!rows.includes(`${who.name} | ${who.name} | 1 | video/webm`)) throw new Error(`No video of ${who.name}'s own in the database`);
  }

  // The instructor's list: a row per student, under "Student".
  // The reload lands back on the activity's Rubric page; its list is one Back away.
  await f.reload();
  await expectVisible(f, f.getByRole("heading", { name: /Rubric/ }).first(), "the rubric again");
  await proof(f, "06a-faculty-after-reload");
  await f.getByRole("button", { name: "Back" }).first().click();
  await expectVisible(f, f.getByRole("columnheader", { name: "Student" }), "a Student column");
  for (const who of [early, late]) {
    await expectVisible(f, f.getByRole("rowheader", { name: who.name }), `${who.name}'s row`);
  }
  if (await f.getByText("Graded with an earlier set of teams.").count()) throw new Error("An individual video says it is graded with an earlier set of teams");
  await proof(f, "06-faculty-rows-per-student");

  // And nothing about it on Roster and teams.
  await f.getByRole("button", { name: "Back to Activities" }).click();
  await f.getByRole("button", { name: "Teams", exact: true }).click();
  await expectVisible(f, f.getByRole("heading", { name: "Roster and teams" }), "Roster and teams");
  if (await f.getByText("Each student", { exact: true }).count()) throw new Error("The solo set is listed among the class's teams");
  await proof(f, "07-faculty-teams-untouched");
  step("PASS individual-video");
} finally {
  await browser.close();
}
