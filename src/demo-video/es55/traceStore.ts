// The ES 55 video's Trace data: the class's five tables in one in-memory
// store that the student's Progress and the teaching team's Progress share.
// Table 3's record holds the chats with Claude its four chose to keep around
// the sprint (getting ready for the client, the textbook, a back-of-the-
// envelope estimate, the pitch), the course textbook, and the course plan's
// milestones from the outline. Nothing is saved: a reload starts over.

import { FIXTURE_STAFF, type TraceData, type TraceIdentity } from "@/trace";
import type { RawChat, RawMilestone, RawPart, RawSource, RawStore } from "@/trace/fixture";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { AT, COURSE_CODE, COURSE_ID, COURSE_TITLE, PEOPLE, STUDENT_ID, TABLES } from "./course";

const part = (capturedAt: string, messages: [string, "student" | "claude", string, string][]): RawPart => ({
  capturedAt,
  via: "capture_extension",
  messages: messages.map(([id, role, at, text]) => ({ id, role, at, text, redactedAt: null })),
});

function chat(id: string, teamId: string, authorId: string, title: string, summary: string, parts: RawPart[], sourceIds: string[] = []): RawChat {
  return { id, teamId, authorId, title, summary, decision: "include", sourceIds, parts, verifies: true };
}

/** One question and its answer, recorded by Collage Capture that evening. */
function exchange(id: string, teamId: string, authorId: string, at: string, title: string, ask: string, answer: string, sourceIds: string[] = []): RawChat {
  const asked = new Date(at);
  const answered = new Date(asked.getTime() + 60_000).toISOString();
  const captured = new Date(asked.getTime() + 3 * 3600_000).toISOString();
  return chat(id, teamId, authorId, title, answer.split(".")[0] + ".", [part(captured, [[`${id}a`, "student", at, ask], [`${id}b`, "claude", answered, answer]])], sourceIds);
}

/** The course outline's milestones, as each table's record shows them. */
const PLAN: [string, string, string][] = [
  ["Practica 0: one-day design sprint", "2027-02-04T19:00:00Z", "Analyze, Define, Ideate, Select, Implement, in one class. Present your pick to the client."],
  ["Problem statement", "2027-02-09T17:45:00Z", "Lecture 5: turn the sprint into a problem statement."],
  ["Practica 1: low-fidelity prototypes", "2027-02-23T17:45:00Z", "As many low-fidelity prototypes as you can, to choose the design."],
  ["Practica 1: in-class demonstration", "2027-03-04T17:45:00Z", "Lecture 11: the higher-fidelity prototype, demonstrated."],
  ["Practica 2: House of Quality", "2027-03-11T17:45:00Z", "Quality Function Deployment, morphological charts, system maps."],
];

function milestones(teamId: string, sprintDone: string | null): RawMilestone[] {
  return PLAN.map(([title, due, summary], i) => ({
    id: `${teamId}-m${i + 1}`,
    teamId,
    deliverable: "checkpoint",
    title,
    due,
    doneAt: i === 0 ? sprintDone : null,
    summary,
    related: [],
  }));
}

const TEXTBOOK: RawSource = {
  id: "s-dym",
  teamId: "t3",
  byId: "jp",
  at: "2027-01-28T22:00:00Z",
  kind: "source",
  record: { recorded: "Dym, Little & Orwin (2014). Engineering design: A project-based introduction (4th ed.). Wiley." },
  redacted: false,
};

const BOARD_PHOTO: RawSource = {
  id: "e-board",
  teamId: "t3",
  byId: "ps",
  at: "2027-02-04T19:05:00Z",
  kind: "evidence",
  title: "The client's feedback on our pitch",
  short: "Client feedback",
  summary: "Priya's notes from the client's two minutes of feedback after the pitch.",
  fileName: "client-feedback.txt",
  sha256: "8c1f0a9e2b7d4c6e3a5f1b8d9c0e7a2f4b6d8e1c3a5f7b9d0e2c4a6f8b1d3e5a",
  redacted: false,
};

function table3Chats(): RawChat[] {
  return [
    exchange(
      "c-basics",
      "t3",
      "ps",
      "2027-02-03T01:10:00Z",
      "Heat pumps, before Thursday's client",
      "Our client on Thursday works on heating older homes with heat pumps. What should I know so I can ask good questions?",
      "A heat pump moves heat rather than burning fuel to make it. Three things to ask about: how cold it gets, what the radiators or ducts need, and whether the electrical panel can take the load.",
    ),
    exchange(
      "c-dym",
      "t3",
      "jp",
      "2027-02-03T23:30:00Z",
      "Quiz me: the stages of design",
      "Quiz me on the stages of the design process in Dym, Little and Orwin, chapter 2.",
      "Start with this one: what's the difference between defining the problem and generating alternatives, and why does the book warn against jumping to solutions?",
      ["s-dym"],
    ),
    exchange(
      "c-pitch",
      "t3",
      "mr",
      "2027-02-04T18:53:00Z",
      "Our pitch to the client, in one minute",
      "Help me tighten our one-minute pitch: a plug-in heat pump for one room, no electrician needed.",
      "Lead with the user: a renter who can't change the building. Then the one fact that matters: it plugs into a normal outlet. End with the question you want the client's view on: the coldest nights.",
    ),
    exchange(
      "c-envelope",
      "t3",
      "lw",
      "2027-02-04T21:10:00Z",
      "Back of the envelope: one room's heat loss",
      "Help me estimate the heat loss of a 12 by 14 ft bedroom with two old windows on a 10°F night, to see if a plug-in unit could keep up.",
      "Add up U times A times the temperature difference for the walls, windows and ceiling, then add air leakage. For a leaky old room that's roughly 3,000 to 5,000 BTU per hour: within reach of a small unit, but check it on the coldest design day.",
    ),
  ];
}

/** A chat or two on every other table, so the teaching team's list is a class. */
function otherChats(): RawChat[] {
  return [
    exchange("c-t1", "t1", "ig", "2027-02-04T22:00:00Z", "What the client said about grid peaks", "Summarise what limits the grid on the coldest winter mornings.", "Everyone's heat comes on at once. Spreading that load, or storing heat overnight, matters as much as the heat pumps themselves."),
    exchange("c-t2", "t2", "mj", "2027-02-03T20:00:00Z", "Questions for an energy engineer", "We meet an energy engineer on Thursday. Suggest five good questions about heating old homes.", "Ask what fails first, who decides, what it costs, what surprised them, and what they'd change if they could start over."),
    exchange("c-t2b", "t2", "hk", "2027-02-04T23:30:00Z", "Panel upgrade costs", "Why do electrical panel upgrades cost so much in older houses?", "The panel is the cheap part. The service line, the meter and the permits are what add up."),
    exchange("c-t4", "t4", "gh", "2027-02-04T21:45:00Z", "Renting a heat pump: who's done it?", "Are there programs where people rent a heat pump monthly instead of buying it?", "Some utilities and startups have tried leases and on-bill payments. The hard part is what happens when the tenant moves."),
  ];
}

function es55StoreOf(): RawStore {
  return {
    courses: [{ id: COURSE_ID, code: COURSE_CODE, title: COURSE_TITLE, weekOneMonday: "2027-01-25" }],
    teams: TABLES.map((t) => ({ ...t, courseId: COURSE_ID })),
    staff: [{ id: FIXTURE_STAFF.personId, name: "Teaching team", initials: "TT", courseIds: [COURSE_ID], ownerOf: [COURSE_ID] }],
    chats: [...table3Chats(), ...otherChats()],
    sources: [TEXTBOOK, BOARD_PHOTO],
    milestones: [
      ...milestones("t1", "2027-02-04T18:57:00Z"),
      ...milestones("t2", "2027-02-04T18:58:00Z"),
      ...milestones("t3", "2027-02-04T18:56:00Z"),
      ...milestones("t4", "2027-02-04T18:59:00Z"),
      ...milestones("t5", "2027-02-04T18:59:30Z"),
    ],
    insights: [],
    lastScanAt: { t1: "2027-02-04T23:00:00Z", t2: "2027-02-05T00:00:00Z", t3: "2027-02-05T00:00:00Z", t4: "2027-02-04T22:00:00Z", t5: "2027-02-04T21:00:00Z" },
  };
}

/** One store for the student's screens, the teaching team's, and the idea boards. */
export const es55Store: RawStore = es55StoreOf();

const STUDENT: TraceIdentity = { role: "student", personId: STUDENT_ID };

export const studentData: TraceData = createFixtureTraceData(STUDENT, { store: es55Store, now: AT.evening });
export const staffData: TraceData = createFixtureTraceData(FIXTURE_STAFF, { store: es55Store, now: AT.replay });

/** For the people list in a table's chat filter. */
export const personName = (id: string) => (PEOPLE as Record<string, { name: string }>)[id]?.name ?? id;
