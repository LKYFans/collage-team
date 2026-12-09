// The demo video's whole class, for the team scene: the fifteen people on
// every other screen plus twelve more, each with a seminar group and a
// background, as the TA's class spreadsheet has them. Invented people.
//
// 27 students: Seminar A has 16 (teams of 5, 5 and 6), Seminar B has 11
// (5 and 6), so "teams of five or six within each seminar group" makes five
// teams, the same number the rest of the video shows.

import type { Student } from "@/checkins/types";
import { COURSE_ID, PEOPLE } from "./course";

interface ClassRow {
  id: string;
  name: string;
  fullName: string;
  seminar: "A" | "B";
  background: "Business" | "Economics" | "Engineering" | "Law" | "Design";
  tint: string | null;
}

const P = PEOPLE;
const ROWS: ClassRow[] = [
  { id: P.ba.id, name: P.ba.name, fullName: "Ben Adeyemi", seminar: "A", background: "Economics", tint: P.ba.tint },
  { id: P.ml.id, name: P.ml.name, fullName: "Megan Lewis", seminar: "A", background: "Business", tint: P.ml.tint },
  { id: P.so.id, name: P.so.name, fullName: "Sam Okafor", seminar: "A", background: "Engineering", tint: P.so.tint },
  { id: P.jt.id, name: P.jt.name, fullName: "Jack Turner", seminar: "A", background: "Business", tint: P.jt.tint },
  { id: P.ps.id, name: P.ps.name, fullName: "Peter Shah", seminar: "A", background: "Economics", tint: P.ps.tint },
  { id: P.lm.id, name: P.lm.name, fullName: "Lucas Martin", seminar: "A", background: "Law", tint: P.lm.tint },
  { id: P.hw.id, name: P.hw.name, fullName: "Hannah Wright", seminar: "A", background: "Design", tint: P.hw.tint },
  { id: P.km.id, name: P.km.name, fullName: "Kate Morris", seminar: "A", background: "Engineering", tint: P.km.tint },
  { id: P.ab.id, name: P.ab.name, fullName: "Anna Berg", seminar: "A", background: "Business", tint: P.ab.tint },
  { id: P.dp.id, name: P.dp.name, fullName: "David Park", seminar: "A", background: "Economics", tint: P.dp.tint },
  { id: P.cm.id, name: P.cm.name, fullName: "Chloe Moreau", seminar: "A", background: "Business", tint: P.cm.tint },
  { id: P.oh.id, name: P.oh.name, fullName: "Oliver Hughes", seminar: "A", background: "Engineering", tint: P.oh.tint },
  { id: "ak", name: "Aisha K.", fullName: "Aisha Khan", seminar: "A", background: "Economics", tint: "#0e7490" },
  { id: "mr", name: "Mateo R.", fullName: "Mateo Ruiz", seminar: "A", background: "Business", tint: "#9d174d" },
  { id: "pn", name: "Priya N.", fullName: "Priya Nair", seminar: "A", background: "Engineering", tint: "#4338ca" },
  { id: "fw", name: "Felix W.", fullName: "Felix Weber", seminar: "A", background: "Design", tint: "#15803d" },
  { id: P.rk.id, name: P.rk.name, fullName: "Ryan Kelly", seminar: "B", background: "Business", tint: P.rk.tint },
  { id: P.ne.id, name: P.ne.name, fullName: "Nora Eriksen", seminar: "B", background: "Economics", tint: P.ne.tint },
  { id: P.tf.id, name: P.tf.name, fullName: "Tom Fischer", seminar: "B", background: "Engineering", tint: P.tf.tint },
  { id: "gl", name: "Grace L.", fullName: "Grace Liu", seminar: "B", background: "Law", tint: "#b45309" },
  { id: "os", name: "Omar S.", fullName: "Omar Saleh", seminar: "B", background: "Business", tint: "#1e40af" },
  { id: "yt", name: "Yuki T.", fullName: "Yuki Tanaka", seminar: "B", background: "Design", tint: "#be123c" },
  { id: "ld", name: "Leo D.", fullName: "Leo Dubois", seminar: "B", background: "Economics", tint: "#047857" },
  { id: "sg", name: "Sofia G.", fullName: "Sofia Greco", seminar: "B", background: "Business", tint: "#7c2d12" },
  { id: "ec", name: "Ethan C.", fullName: "Ethan Clarke", seminar: "B", background: "Engineering", tint: "#6d28d9" },
  { id: "mp", name: "Maya P.", fullName: "Maya Patel", seminar: "B", background: "Law", tint: "#0369a1" },
  { id: "nj", name: "Noah J.", fullName: "Noah James", seminar: "B", background: "Economics", tint: "#a16207" },
];

const emailOf = (r: ClassRow) => {
  const [first, last] = r.fullName.toLowerCase().split(" ");
  return `${first}.${last[0]}@example.ac.uk`;
};

const CREATED = "2027-01-04T10:00:00Z";

/** The roster, as Collage holds it: the names every other screen uses, joined to the file by email. */
export const CLASS: Student[] = ROWS.map((r, position) => ({
  id: r.id,
  course_id: COURSE_ID,
  name: r.name,
  email: emailOf(r),
  avatar_tint: r.tint,
  position,
  created_at: CREATED,
}));

export const CLASS_FILE_NAME = "MG486 class list.csv";

/** The TA's spreadsheet, exported as CSV. */
export const CLASS_CSV = ["Name,Email,Seminar,Background", ...ROWS.map((r) => `${r.fullName},${emailOf(r)},Seminar ${r.seminar},${r.background}`)].join("\n") + "\n";

/** Week 1's icebreaker groups: the teams in use when the TA forms the project teams. */
export const ICEBREAKER: string[][] = [
  ["ba", "jt", "hw", "rk"],
  ["ml", "ps", "km", "ne"],
  ["so", "lm", "ab", "tf"],
  ["dp", "oh", "ak", "gl"],
  ["cm", "mr", "pn", "os"],
  ["fw", "yt", "ld"],
  ["sg", "ec", "mp", "nj"],
];
