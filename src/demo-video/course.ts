// The demo video's course: MG486 with five teams, the same people on every
// screen (the student's Progress, the teaching team's Progress, and Projects).
// Teams are pairs, as on MG486. Invented people and content. See
// scripts/demo-video/README.md.

import type { Person } from "@/trace";

export const COURSE_ID = "mg486";
export const TEAM_SET_ID = "set-mg486";

/** The student the video follows. */
export const STUDENT_ID = "ba";
export const STUDENT_ACCOUNT = "auth-user-ba";
export const STUDENT_EMAIL = "ben.a@example.ac.uk";

/** Who grades Team Alpha on camera. */
export const INSTRUCTOR_NAME = "Youngjin";

/** The TA who forms the teams on camera. */
export const TA_NAME = "Dan";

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
} satisfies Record<string, Person>;

/**
 * Who took over the work of the people the shared fixture puts on a team of
 * three: the demo's teams are pairs, so each third member's chats and sources
 * are their partner's.
 */
export const PARTNER_OF: Record<string, string> = { so: "ml", lm: "ps", ab: "km", oh: "cm", tf: "ne" };

export interface DemoTeam {
  id: string;
  name: string;
  project: string;
  members: Person[];
}

export const TEAMS: DemoTeam[] = [
  { id: "alpha", name: "Team Alpha", project: "Zendesk: seats or resolutions?", members: [PEOPLE.ba, PEOPLE.ml] },
  { id: "beta", name: "Team Beta", project: "Klarna: build or buy support AI?", members: [PEOPLE.jt, PEOPLE.ps] },
  { id: "gamma", name: "Team Gamma", project: "Duolingo: can AI tutors replace the subscription?", members: [PEOPLE.hw, PEOPLE.km] },
  { id: "delta", name: "Team Delta", project: "Spotify: should AI DJs be a paid tier?", members: [PEOPLE.dp, PEOPLE.cm] },
  { id: "epsilon", name: "Team Epsilon", project: "Canva: who owns AI-made designs?", members: [PEOPLE.rk, PEOPLE.ne] },
];
