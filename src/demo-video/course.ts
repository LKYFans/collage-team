// The demo video's course: MG486 with five teams of five or six, as the
// syllabus has them, and the same people on every screen (the team scene, the
// student's Progress, the teaching team's Progress, and Projects). The teams
// are the ones the real planner forms from the class list on camera
// (classList.ts). Invented people and content. See scripts/demo-video/README.md.

import type { Person } from "@/trace";

export const COURSE_ID = "mg486";
export const TEAM_SET_ID = "set-mg486";

/** The student the video follows. */
export const STUDENT_ID = "ba";
export const STUDENT_ACCOUNT = "auth-user-ba";
export const STUDENT_EMAIL = "ben.a@example.ac.uk";

/** Who grades Team Alpha on camera. */
export const INSTRUCTOR_NAME = "Youngjin";

/**
 * Who forms the teams on camera: the course's seminar leader, shown by role
 * only. MG486 has a real seminar leader; the video doesn't put words or
 * clicks in a real person's name.
 */
export const LEADER_LABEL = "Seminar leader";

export const PEOPLE = {
  ba: { id: "ba", name: "Ben A.", initials: "BA", tint: "#1f66a3" },
  ml: { id: "ml", name: "Megan L.", initials: "ML", tint: "#0e7c57" },
  so: { id: "so", name: "Sam O.", initials: "SO", tint: "#b45309" },
  jt: { id: "jt", name: "Jack T.", initials: "JT", tint: "#7c3aed" },
  ps: { id: "ps", name: "Peter S.", initials: "PS", tint: "#be185d" },
  lm: { id: "lm", name: "Lucas M.", initials: "LM", tint: "#0f766e" },
  hw: { id: "hw", name: "Hannah W.", initials: "HW", tint: "#9a3412" },
  km: { id: "km", name: "Kate M.", initials: "KM", tint: "#1d4ed8" },
  ab: { id: "ab", name: "Anna B.", initials: "AB", tint: "#4d7c0f" },
  dp: { id: "dp", name: "David P.", initials: "DP", tint: "#a16207" },
  cm: { id: "cm", name: "Chloe M.", initials: "CM", tint: "#6d28d9" },
  oh: { id: "oh", name: "Oliver H.", initials: "OH", tint: "#0369a1" },
  rk: { id: "rk", name: "Ryan K.", initials: "RK", tint: "#b91c1c" },
  ne: { id: "ne", name: "Nora E.", initials: "NE", tint: "#047857" },
  tf: { id: "tf", name: "Tom F.", initials: "TF", tint: "#7e22ce" },
  ak: { id: "ak", name: "Aisha K.", initials: "AK", tint: "#0e7490" },
  mr: { id: "mr", name: "Mateo R.", initials: "MR", tint: "#9d174d" },
  pn: { id: "pn", name: "Priya N.", initials: "PN", tint: "#4338ca" },
  fw: { id: "fw", name: "Felix W.", initials: "FW", tint: "#15803d" },
  gl: { id: "gl", name: "Grace L.", initials: "GL", tint: "#c2410c" },
  os: { id: "os", name: "Omar S.", initials: "OS", tint: "#1e40af" },
  yt: { id: "yt", name: "Yuki T.", initials: "YT", tint: "#be123c" },
  ld: { id: "ld", name: "Leo D.", initials: "LD", tint: "#065f46" },
  sg: { id: "sg", name: "Sofia G.", initials: "SG", tint: "#7c2d12" },
  ec: { id: "ec", name: "Ethan C.", initials: "EC", tint: "#5b21b6" },
  mp: { id: "mp", name: "Maya P.", initials: "MP", tint: "#0c4a6e" },
  nj: { id: "nj", name: "Noah J.", initials: "NJ", tint: "#854d0e" },
} satisfies Record<string, Person>;

export interface DemoTeam {
  id: string;
  name: string;
  project: string;
  members: Person[];
}

const P = PEOPLE;

/** Teams 1–5 as the planner forms them on camera, in that order: Seminar A's three, then Seminar B's two. */
export const TEAMS: DemoTeam[] = [
  { id: "alpha", name: "Team Alpha", project: "Zendesk: seats or resolutions?", members: [P.ba, P.ml, P.so, P.ak, P.mr, P.pn] },
  { id: "beta", name: "Team Beta", project: "Klarna: build or buy support AI?", members: [P.jt, P.ps, P.lm, P.fw, P.gl] },
  { id: "gamma", name: "Team Gamma", project: "Duolingo: can AI tutors replace the subscription?", members: [P.hw, P.km, P.ab, P.os, P.yt] },
  { id: "delta", name: "Team Delta", project: "Spotify: should AI DJs be a paid tier?", members: [P.dp, P.cm, P.oh, P.ld, P.sg, P.ec] },
  { id: "epsilon", name: "Team Epsilon", project: "Canva: who owns AI-made designs?", members: [P.rk, P.ne, P.tf, P.mp, P.nj] },
];
