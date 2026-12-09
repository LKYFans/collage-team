// The demo video's whole class, for the team scene: 27 students, each with a
// seminar group, a programme and a training (more or less technical), as the
// seminar leader's class spreadsheet has them. Invented people.
//
// The syllabus's rule: teams of five or six, formed in Week 1 within each
// seminar group, no more than two members from one programme, each with
// members of more and less technical training. Seminar A has 16 (teams of 6,
// 5 and 5) and Seminar B has 11 (6 and 5): the five teams on every other
// screen. The real planner forms them on camera from this file; the rows are
// laid out so that the teams it forms are the course's teams (classList.test.ts).

import type { Student } from "@/checkins/types";
import { COURSE_ID, PEOPLE } from "./course";

type Id = keyof typeof PEOPLE;

interface ClassRow {
  id: Id;
  fullName: string;
  seminar: "A" | "B";
  programme: "MISDI" | "Management" | "Data Science" | "Economics" | "Finance" | "Law";
  training: "More technical" | "Less technical";
}

const MORE = "More technical";
const LESS = "Less technical";

// In the spreadsheet's order: as students signed up.
const ROWS: ClassRow[] = [
  { id: "os", fullName: "Omar Saleh", seminar: "A", programme: "MISDI", training: MORE },
  { id: "ab", fullName: "Anna Berg", seminar: "A", programme: "Management", training: LESS },
  { id: "ml", fullName: "Megan Lewis", seminar: "A", programme: "Data Science", training: MORE },
  { id: "hw", fullName: "Hannah Wright", seminar: "A", programme: "MISDI", training: LESS },
  { id: "so", fullName: "Sam Okafor", seminar: "A", programme: "Economics", training: LESS },
  { id: "ak", fullName: "Aisha Khan", seminar: "A", programme: "Finance", training: MORE },
  { id: "ba", fullName: "Ben Adeyemi", seminar: "A", programme: "MISDI", training: MORE },
  { id: "yt", fullName: "Yuki Tanaka", seminar: "A", programme: "Law", training: LESS },
  { id: "mr", fullName: "Mateo Ruiz", seminar: "A", programme: "Management", training: LESS },
  { id: "ps", fullName: "Peter Shah", seminar: "A", programme: "Data Science", training: MORE },
  { id: "lm", fullName: "Lucas Martin", seminar: "A", programme: "MISDI", training: LESS },
  { id: "km", fullName: "Kate Morris", seminar: "A", programme: "Economics", training: MORE },
  { id: "jt", fullName: "Jack Turner", seminar: "A", programme: "Management", training: LESS },
  { id: "pn", fullName: "Priya Nair", seminar: "A", programme: "Finance", training: LESS },
  { id: "gl", fullName: "Grace Liu", seminar: "A", programme: "MISDI", training: LESS },
  { id: "fw", fullName: "Felix Weber", seminar: "A", programme: "Data Science", training: MORE },
  { id: "dp", fullName: "David Park", seminar: "B", programme: "MISDI", training: MORE },
  { id: "ne", fullName: "Nora Eriksen", seminar: "B", programme: "Economics", training: LESS },
  { id: "oh", fullName: "Oliver Hughes", seminar: "B", programme: "Data Science", training: MORE },
  { id: "cm", fullName: "Chloe Moreau", seminar: "B", programme: "Management", training: LESS },
  { id: "ld", fullName: "Leo Dubois", seminar: "B", programme: "MISDI", training: LESS },
  { id: "mp", fullName: "Maya Patel", seminar: "B", programme: "Law", training: LESS },
  { id: "tf", fullName: "Tom Fischer", seminar: "B", programme: "Finance", training: MORE },
  { id: "rk", fullName: "Ryan Kelly", seminar: "B", programme: "MISDI", training: LESS },
  { id: "ec", fullName: "Ethan Clarke", seminar: "B", programme: "Data Science", training: MORE },
  { id: "sg", fullName: "Sofia Greco", seminar: "B", programme: "Management", training: LESS },
  { id: "nj", fullName: "Noah James", seminar: "B", programme: "MISDI", training: MORE },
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
  name: PEOPLE[r.id].name,
  email: emailOf(r),
  avatar_tint: PEOPLE[r.id].tint,
  position,
  created_at: CREATED,
}));

export const CLASS_FILE_NAME = "MG486 class list.csv";

/** The seminar leader's spreadsheet, exported as CSV. */
export const CLASS_CSV =
  ["Name,Email,Seminar,Programme,Training", ...ROWS.map((r) => `${r.fullName},${emailOf(r)},Seminar ${r.seminar},${r.programme},${r.training}`)].join("\n") + "\n";

/** The first seminar's icebreaker groups: the teams in use when the seminar leader forms the project teams. */
export const ICEBREAKER: string[][] = [
  ["ba", "jt", "hw", "rk"],
  ["ml", "ps", "km", "ne"],
  ["so", "lm", "ab", "tf"],
  ["dp", "oh", "ak", "gl"],
  ["cm", "mr", "pn", "os"],
  ["fw", "yt", "ld"],
  ["sg", "ec", "mp", "nj"],
];
