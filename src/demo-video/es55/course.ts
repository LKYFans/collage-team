// The ES 55 demo video's course: Fundamentals of Engineering Design, Spring
// 2027, on the day of Design Practica #0, the one-day design sprint (Lecture 4,
// Thursday 4 February). Students sit at tables of four; an external client
// describes their domain (here, heating older homes without oil or gas) and
// each table works through Analyze, Define, Ideate and Select on its idea
// board. The video follows Table 3. Invented students and content; the
// instructor is named as the course's own. See scripts/demo-video/es55/README.md.

import { FIXTURE_COURSE_ID, type Person } from "@/trace";

/**
 * The course's id in the store. The teaching team's Progress reads the demo
 * course's id whenever Trace runs on in-memory data, so the ES 55 store uses
 * it too; only the address bar says es55 (URL_COURSE).
 */
export const COURSE_ID = FIXTURE_COURSE_ID;
export const URL_COURSE = "es55";
export const COURSE_CODE = "ES 55";
export const COURSE_TITLE = "Fundamentals of Engineering Design";
export const TERM = "Spring 2027";

/** The student the video follows. */
export const STUDENT_ID = "mr";
export const STUDENT_EMAIL = "maya.r@college.example.edu";

/** The course's instructor, who replays Table 3's board on camera. */
export const INSTRUCTOR_NAME = "Mark Coughlin";
export const INSTRUCTOR_INITIALS = "MC";

/** The table the video follows. */
export const TABLE_ID = "t3";

export const PEOPLE = {
  // Table 1
  al: { id: "al", name: "Ava L.", initials: "AL", tint: "#0369a1" },
  nb: { id: "nb", name: "Noah B.", initials: "NB", tint: "#9a3412" },
  ig: { id: "ig", name: "Isabel G.", initials: "IG", tint: "#4d7c0f" },
  ew: { id: "ew", name: "Ethan W.", initials: "EW", tint: "#6d28d9" },
  // Table 2
  cd: { id: "cd", name: "Chloe D.", initials: "CD", tint: "#be185d" },
  mj: { id: "mj", name: "Marcus J.", initials: "MJ", tint: "#0f766e" },
  hk: { id: "hk", name: "Hana K.", initials: "HK", tint: "#a16207" },
  of: { id: "of", name: "Omar F.", initials: "OF", tint: "#1d4ed8" },
  // Table 3, the one the video follows
  mr: { id: "mr", name: "Maya R.", initials: "MR", tint: "#1f66a3" },
  jp: { id: "jp", name: "Jordan P.", initials: "JP", tint: "#0e7c57" },
  ps: { id: "ps", name: "Priya S.", initials: "PS", tint: "#b45309" },
  lw: { id: "lw", name: "Leo W.", initials: "LW", tint: "#0e7490" },
  // Table 4
  st: { id: "st", name: "Sofia T.", initials: "ST", tint: "#7c3aed" },
  dn: { id: "dn", name: "Daniel O.", initials: "DO", tint: "#b91c1c" },
  gh: { id: "gh", name: "Grace H.", initials: "GH", tint: "#047857" },
  rc: { id: "rc", name: "Ryan C.", initials: "RC", tint: "#c2410c" },
  // Table 5
  zn: { id: "zn", name: "Zoe N.", initials: "ZN", tint: "#1e40af" },
  em: { id: "em", name: "Elijah M.", initials: "EM", tint: "#be123c" },
  la: { id: "la", name: "Lily A.", initials: "LA", tint: "#065f46" },
  ks: { id: "ks", name: "Kenji S.", initials: "KS", tint: "#854d0e" },
} satisfies Record<string, Person>;

export interface DemoTable {
  id: string;
  name: string;
  project: string;
  members: Person[];
}

const P = PEOPLE;
const SPRINT = "Design sprint: heating older homes";

/** The class, by table. Table 3 is listed in its own roster order: Maya, Jordan, Priya, Leo. */
export const TABLES: DemoTable[] = [
  { id: "t1", name: "Table 1", project: SPRINT, members: [P.al, P.nb, P.ig, P.ew] },
  { id: "t2", name: "Table 2", project: SPRINT, members: [P.cd, P.mj, P.hk, P.of] },
  { id: "t3", name: "Table 3", project: SPRINT, members: [P.mr, P.jp, P.ps, P.lw] },
  { id: "t4", name: "Table 4", project: SPRINT, members: [P.st, P.dn, P.gh, P.rc] },
  { id: "t5", name: "Table 5", project: SPRINT, members: [P.zn, P.em, P.la, P.ks] },
];

/**
 * When things happen, in UTC (Boston is UTC-5 in February). Class runs
 * 12:45 to 2:00 pm; the client talks from about 12:50 to 1:35.
 */
export const AT = {
  /** The Analyze scene: 1:20 pm, the client still talking. */
  analyze: "2027-02-04T18:20:00Z",
  /** The Define scene: 1:38 pm. */
  define: "2027-02-04T18:38:00Z",
  /** Ideate and Select: 1:46 pm. */
  ideate: "2027-02-04T18:46:00Z",
  /** The instructor looks back at the boards: 3:40 pm. */
  replay: "2027-02-04T20:40:00Z",
  /** Maya opens Progress that evening: 7:15 pm. */
  evening: "2027-02-05T00:15:00Z",
};
