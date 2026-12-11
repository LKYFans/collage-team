// The demo video's Trace data: the design's demo team (Team Alpha, from
// @/trace/fixture) plus four more MG486 teams, in one in-memory store that the
// student's screens and the teaching team's screens share, as they would share
// a database. What Ben ticks, redacts or deletes on camera is what the teaching team
// then sees. Nothing is saved: a reload starts over.

import {
  FIXTURE_STAFF,
  FIXTURE_STUDENT,
  importedChatOf,
  parseClaudeExport,
  type ImportedChat,
  type StudentCapture,
  type TraceData,
} from "@/trace";
import { FIXTURE_NOW, fixtureStore, type RawChat, type RawMilestone, type RawPart, type RawStore } from "@/trace/fixture";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { createFixtureCapture } from "@/trace/fixtureCapture";
import type { DeliverableType } from "@/trace/registry";
import { DEMO, demoExportZip } from "@/student/trace/testing/demoExport";
import { COURSE_ID, PEOPLE, TEAMS } from "./course";

export const TRACE_NOW = FIXTURE_NOW;

const part = (capturedAt: string, messages: [string, "student" | "claude", string, string][]): RawPart => ({
  capturedAt,
  via: "capture_extension",
  messages: messages.map(([id, role, msgAt, text]) => ({ id, role, at: msgAt, text, redactedAt: null })),
});

function chat(id: string, teamId: string, authorId: string, title: string, summary: string, parts: RawPart[]): RawChat {
  return { id, teamId, authorId, title, summary, decision: "include", sourceIds: [], parts, verifies: true };
}

/** Two quick turns: what most chats on the other teams' timelines are. */
function exchange(id: string, teamId: string, authorId: string, day: string, title: string, ask: string, answer: string): RawChat {
  return chat(id, teamId, authorId, title, answer.split(".")[0] + ".", [
    part(`${day}T18:00:00Z`, [
      [`${id}a`, "student", `${day}T14:00:00Z`, ask],
      [`${id}b`, "claude", `${day}T14:01:00Z`, answer],
    ]),
  ]);
}

/** The syllabus's project milestones, Weeks 3 to 11 (Week 1's, teams formed, is the team scene). */
const MILESTONES: [DeliverableType, string, string, string | undefined][] = [
  ["claim", "Claim registered", "2027-01-27T23:59:00Z", "The strategic claim, and what evidence would change your mind."],
  ["dossier", "Case firm and dossier approved", "2027-01-28T23:59:00Z", undefined],
  ["artifact_version", "Artifact v0", "2027-02-11T23:59:00Z", "Dossier, instructions, test questions."],
  ["red_team_findings", "Red-teamed by another team", "2027-03-04T23:59:00Z", "Record what the other team found."],
  ["red_team_fixes", "Red-team log", "2027-03-11T23:59:00Z", "For each finding: what you changed, or why not."],
  ["checkpoint", "Board rehearsal", "2027-03-17T14:00:00Z", "A board panel questions your artifact, with the ten unseen test questions."],
  ["demo_day", "Demo Day", "2027-03-24T14:00:00Z", "Judges question your artifact live."],
];

/** A team's milestones; `done` gives when each of the first ones was handed in (null: not yet). */
function milestones(teamId: string, done: (string | null)[], claim?: string): RawMilestone[] {
  return MILESTONES.map(([deliverable, title, due, summary], i) => ({
    id: `${teamId}-m${i + 1}`,
    teamId,
    deliverable,
    title,
    due,
    doneAt: done[i] ?? null,
    summary,
    claim: i === 0 ? claim : undefined,
    related: [],
  }));
}

function otherTeams(): Pick<RawStore, "chats" | "milestones"> {
  return {
    chats: [
      // Team Beta: late to register, then busy.
      exchange("b2", "beta", "jt", "2027-02-01", "Klarna's support headcount since 2023", "What happened to Klarna's support headcount after its AI assistant launched?", "Klarna said its assistant did the work of about 700 agents in its first month. Later it rehired some human agents for complex cases."),
      exchange("b3", "beta", "ps", "2027-02-04", "Build vs buy: total cost", "Compare the total cost of building a support AI in-house with buying one.", "Building front-loads engineering and model costs; buying shifts cost to per-resolution fees. The break-even depends on volume and how custom the cases are."),
      exchange("b4", "beta", "lm", "2027-02-16", "Interview guide: fintech CX lead", "Write an interview guide for a fintech customer-experience lead about AI support.", "Start with how they measure resolution, then who owns the AI vendor decision, then what made them reverse any automation."),
      exchange("b5", "beta", "jt", "2027-02-22", "Our claim, sharpened", "Sharpen our claim about Klarna buying rather than building support AI.", "Klarna should buy for routine cases and build only where its own data is the advantage: disputes and fraud."),
      exchange("b6", "beta", "fw", "2027-02-09", "Resolution rates in Klarna's filings", "What resolution rate does Klarna report for its assistant, and how is it measured?", "Klarna reports the share of chats its assistant handles end to end. It doesn't say how reopened cases are counted, so treat the figure as an upper bound."),
      exchange("b7", "beta", "gl", "2027-02-18", "EU AI Act duties for a support bot", "What does the EU AI Act require of a customer-support chatbot?", "Mainly transparency: customers must be told they are talking to an AI. Most support bots are not high-risk systems under the Act."),
      // Team Gamma: steady, lots of their own evidence.
      exchange("g1", "gamma", "hw", "2027-01-20", "Duolingo Max: what's in the tier", "What does Duolingo Max add over Super?", "Max adds AI features such as explanations of answers and role-play conversations on top of Super's ad-free practice."),
      exchange("g2", "gamma", "km", "2027-02-03", "Survey design: 40 learners", "Help us design a short survey for 40 language learners about paying for AI tutoring.", "Keep it to eight questions: current spend, what they'd drop, willingness to pay at three price points, and one open question."),
      exchange("g3", "gamma", "ab", "2027-02-11", "Coding the survey answers", "Code these open answers into themes.", "Three themes: speaking practice is the draw, streaks keep people paying, and price sensitivity is high under 20."),
      exchange("g4", "gamma", "hw", "2027-02-19", "Counter-argument: free alternatives", "What's the strongest case that free chatbots kill Duolingo's subscription?", "That general chatbots already tutor for free. Your answer is habit: streaks and structure are what learners pay for."),
      exchange("g5", "gamma", "km", "2027-02-23", "Artifact v1: pricing simulator", "Check the logic of our pricing simulator.", "The churn assumption drives everything. Show the result at three churn rates rather than one."),
      exchange("g6", "gamma", "os", "2027-02-02", "Duolingo's paying share since 2022", "How has the share of Duolingo users who pay changed since 2022?", "It has risen steadily, from the mid single digits towards nine per cent, according to Duolingo's shareholder letters."),
      exchange("g7", "gamma", "yt", "2027-02-17", "Who owns a learner's practice data?", "Who owns the conversations a learner has with an AI tutor?", "The terms usually give the company a licence to use them. That matters for your claim: the data is part of what a separate AI subscription would sell."),
      // Team Delta: busy early, quiet since.
      exchange("d1", "delta", "dp", "2027-01-22", "Spotify DJ: how it works", "How does Spotify's AI DJ pick and introduce tracks?", "It combines your listening history with an AI voice that introduces sets; the picks come from Spotify's recommender."),
      exchange("d2", "delta", "cm", "2027-02-05", "Paid tier precedents", "Which streaming services charge extra for AI features?", "Few charge separately yet; most bundle AI into existing tiers to cut churn rather than to earn directly."),
      exchange("d3", "delta", "dp", "2027-02-09", "Artifact v0 outline", "Outline our artifact: a decision tree for an AI DJ tier.", "Start from the listener: heavy users who skip a lot are the most likely to pay; casual users won't."),
      exchange("d4", "delta", "oh", "2027-01-29", "Skip rates as a signal", "Can skip rates tell us who would pay for an AI DJ?", "Partly. High skippers want better picks, but they are also the most likely to leave; pair skips with listening hours."),
      exchange("d5", "delta", "ld", "2027-02-03", "Royalties on AI-introduced sets", "Do AI DJ voice-overs change what Spotify pays in royalties?", "Not directly: royalties follow streams. The voice-overs add cost on Spotify's side, not the labels'."),
      exchange("d6", "delta", "ec", "2027-02-10", "Willingness-to-pay survey", "Draft a short survey on paying extra for an AI DJ.", "Six questions: current plan, DJ use, three price points, and what would make it worth it."),
      // Team Epsilon.
      exchange("e1", "epsilon", "rk", "2027-01-21", "Who owns an AI-made design?", "Who owns a design made with Canva's AI tools?", "Canva's terms give users the rights to their designs, but copyright law may not protect purely AI-generated parts."),
      exchange("e2", "epsilon", "ne", "2027-02-08", "Interview: two freelance designers", "Turn my notes from two designer interviews into findings.", "Both worry about style imitation; both would pay for indemnity. Neither reads the terms."),
      exchange("e3", "epsilon", "tf", "2027-02-18", "Indemnity as a product", "Could Canva sell IP indemnity as a premium feature?", "Yes, as some image-model providers do for enterprise customers. The risk is pricing a liability you can't yet size."),
      exchange("e4", "epsilon", "rk", "2027-02-23", "Red-team prep", "What will the red team attack in our claim?", "That indemnity is a cost, not a product, and that small customers won't value it."),
      exchange("e5", "epsilon", "mp", "2027-02-04", "Copyright in AI-assisted work, UK", "Can a design made with AI tools be protected by copyright in the UK?", "The UK protects computer-generated works, with the person who made the arrangements as author. How that applies to prompts is untested."),
      exchange("e6", "epsilon", "nj", "2027-02-16", "Pricing indemnity", "How would we price IP indemnity per seat?", "Start from expected claims: rate times cost per claim, plus a margin for uncertainty. Show it as a range, not a point."),
      // Team Alpha: everyone's own chats, beside Ben's.
      exchange("cm2", "alpha", "ml", "2027-02-16", "Coding the interview themes", "Code my interview notes from the support lead into themes for our dossier.", "Two themes: buyers want a cap on per-resolution bills, and they don't trust the vendor's own count of resolutions."),
      exchange("cs1", "alpha", "ml", "2027-02-11", "Pricing calculator formulas", "Write the formulas for our pricing calculator: seats versus per-resolution.", "Revenue with seats is agents × seat price; with resolutions it's tickets × AI share × price per resolution. Show both side by side."),
      exchange("cs2", "alpha", "ml", "2027-02-20", "Calculator edge cases", "What edge cases should our calculator handle?", "Zero AI share, a cap on monthly spend, and headcount falling by a third: the case the red team will try."),
      exchange("ca4", "alpha", "so", "2027-02-12", "Who else prices per resolution?", "Which other support vendors charge per resolution rather than per seat?", "Intercom does, and some vendors charge per conversation instead. Most still bundle AI into seat plans, which makes Zendesk's move a real test."),
      exchange("ca1", "alpha", "ak", "2027-02-04", "Zendesk's revenue mix", "What share of Zendesk's revenue comes from seats, and what from usage?", "Almost all of it is seats today. Usage-based AI charges are new and small, which is why the move to resolutions is a real bet."),
      exchange("ca2", "alpha", "mr", "2027-02-08", "Interview guide: a support lead", "Write an interview guide for a support lead who buys AI agents.", "Ask how they count a resolution, what a bad month of AI bills looked like, and who signs off on switching vendors."),
      exchange("ca3", "alpha", "pn", "2027-02-18", "Payback for a buyer", "How long does a per-resolution AI agent take to pay back for a 50-seat support team?", "Under a year if the AI resolves a third of tickets and seats fall with it; much longer if headcount stays flat."),
    ],
    milestones: [
      ...milestones("beta", [null, "2027-01-28T12:00:00Z", "2027-02-12T20:00:00Z"]),
      ...milestones("gamma", ["2027-01-24T12:00:00Z", "2027-01-28T12:00:00Z", "2027-02-11T12:00:00Z"], "“Duolingo should keep AI tutoring inside Max rather than as a separate subscription.”"),
      ...milestones("delta", ["2027-01-25T20:00:00Z", "2027-01-28T12:00:00Z", "2027-02-10T21:00:00Z"]),
      ...milestones("epsilon", ["2027-01-25T11:00:00Z", "2027-01-28T12:00:00Z", "2027-02-11T22:00:00Z"]),
    ],
  };
}

/**
 * Team Alpha's milestones on the syllabus's dates: the fixture's claim, dossier
 * and artifact v0, with what it recorded on them, and the rest from MILESTONES.
 */
function alphaMilestones(fixture: RawMilestone[]): RawMilestone[] {
  const done: Record<string, string> = { claim: "2027-01-25T15:00:00Z", dossier: "2027-01-28T12:00:00Z", artifact_version: "2027-02-11T17:00:00Z" };
  return milestones("alpha", []).map((m) => {
    const f = fixture.find((x) => x.deliverable === m.deliverable);
    if (!f || !done[m.deliverable]) return m;
    return { ...f, id: m.id, title: m.title, due: m.due, doneAt: done[m.deliverable], summary: f.summary ?? m.summary };
  });
}

function demoStore(): RawStore {
  const s = fixtureStore();
  // The fixture's other course and its team test access rules; the video doesn't need them.
  s.courses = s.courses.filter((c) => c.id === COURSE_ID);
  const keep = new Set(TEAMS.map((t) => t.id));
  s.teams = TEAMS.map((t) => ({ ...t, courseId: COURSE_ID }));
  s.chats = s.chats.filter((c) => keep.has(c.teamId) && c.id !== "cb1");
  s.milestones = alphaMilestones(s.milestones.filter((m) => m.teamId === "alpha"));
  s.insights = s.insights.filter((i) => keep.has(i.teamId));
  const more = otherTeams();
  s.chats.push(...more.chats);
  s.milestones.push(...more.milestones);
  s.lastScanAt = { alpha: "2027-02-24T07:00:00Z", beta: "2027-02-24T06:00:00Z", gamma: "2027-02-24T08:00:00Z", delta: null, epsilon: "2027-02-23T21:00:00Z" };
  s.staff = [{ id: FIXTURE_STAFF.personId, name: "Teaching team", initials: "TT", courseIds: [COURSE_ID] }];
  return s;
}

// --------------------------------------------- Ben's claude.ai chats

const demoChats = () => parseClaudeExport(demoExportZip(), "demo.zip").conversations;

/** What Collage Capture finds on its scan: four project chats, a chat that grew, and three that aren't group work. */
export function waitingConversations() {
  const want = new Set<string>([DEMO.zendesk, DEMO.fin, DEMO.redteam, DEMO.interview, DEMO.lisbon, DEMO.visa, DEMO.dissertation]);
  // The Fin chat is the one Ben types on camera, at 11:41 on the video's day.
  const onCamera = ["2027-02-24T11:41:02.000Z", "2027-02-24T11:41:09.000Z"];
  return demoChats()
    .filter((c) => want.has(c.claude_conversation_id))
    .map((c) => (c.claude_conversation_id === DEMO.fin ? { ...c, messages: c.messages.map((m, i) => ({ ...m, created_at: onCamera[i] ?? m.created_at })) } : c))
    .map((c) => (c.claude_conversation_id === DEMO.redteam ? { ...c, messages: [...c.messages, ...ASIDE] } : c));
}

/** An aside in the red-team chat that Ben redacts on camera: group work, with one message to keep private. */
const ASIDE = [
  {
    claude_message_id: "9d1e2f3a-4b5c-4d6e-8f70-000000000503",
    sender: "human" as const,
    created_at: "2027-02-21T18:36:00.000Z",
    text: "Keep it short, I'm behind on this because of a family emergency at home this week.",
  },
  {
    claude_message_id: "9d1e2f3a-4b5c-4d6e-8f70-000000000504",
    sender: "assistant" as const,
    created_at: "2027-02-21T18:36:30.000Z",
    text: "Understood. Test the resolution rate first: every other number in the calculator depends on it.",
  },
];

/**
 * A chat on Ben's record that he deletes on camera: about the group project,
 * so Collage added it, but full of his teammate's timetable and his phone
 * number, which he'd rather not keep on the record.
 */
const MEETING_TIMES: ImportedChat = {
  claudeConversationId: "9d1e2f3a-4b5c-4d6e-8f70-0000000006a0",
  title: "Planning our team's meeting times",
  startedAt: "2027-02-16T21:05:00.000Z",
  messages: [
    {
      claudeMessageId: "9d1e2f3a-4b5c-4d6e-8f70-000000000601",
      role: "student",
      sentAt: "2027-02-16T21:05:00.000Z",
      text: "Find three one-hour slots this week for calls with Megan, my teammate. She works Tuesday and Thursday evenings, and I have shifts at the café on Wednesday and Friday.",
    },
    {
      claudeMessageId: "9d1e2f3a-4b5c-4d6e-8f70-000000000602",
      role: "claude",
      sentAt: "2027-02-16T21:05:40.000Z",
      text: "Three slots that work for you both: Monday 14:00, Tuesday 12:00 and Saturday 10:00.",
    },
    {
      claudeMessageId: "9d1e2f3a-4b5c-4d6e-8f70-000000000603",
      role: "student",
      sentAt: "2027-02-16T21:09:00.000Z",
      text: "Write the message to the group chat, and add my number so she can text me if she's late: 07700 900123.",
    },
    {
      claudeMessageId: "9d1e2f3a-4b5c-4d6e-8f70-000000000604",
      role: "claude",
      sentAt: "2027-02-16T21:09:30.000Z",
      text: "Here it is: the three slots, a link to the shared calendar, and your number at the end for anyone running late.",
    },
  ],
};

/** On Ben's record before the video, from an earlier scan: the Zendesk chat's first two messages, the dossier chat, and the meeting times. */
function earlierRecord(): ImportedChat[] {
  const chats = demoChats();
  const zendesk = chats.find((c) => c.claude_conversation_id === DEMO.zendesk)!;
  const dossier = chats.find((c) => c.claude_conversation_id === DEMO.dossier)!;
  return [importedChatOf({ ...zendesk, messages: zendesk.messages.slice(0, 2) }), importedChatOf(dossier), MEETING_TIMES];
}

// ----------------------------------------------------------- the store

const store = demoStore();
const student = createFixtureTraceData(FIXTURE_STUDENT, { store });
/** A scan by Ben's Collage Capture: what Collage records when the extension reports one. */
export function scanned(at: string) {
  store.lastScanAt.alpha = at;
}
const staff = createFixtureTraceData(FIXTURE_STAFF, { store });
const capture = createFixtureCapture(FIXTURE_STUDENT, { store, now: "2027-02-17T11:00:00Z" });
const ready = capture.includeChats("capture_extension", earlierRecord()).then(() => undefined);
// From here on, what the student ticks is recorded at today's scan.
const today = createFixtureCapture(FIXTURE_STUDENT, { store, now: "2027-02-24T11:42:00Z" });

const after = <T>(run: () => Promise<T>) => ready.then(run);

export const studentData: TraceData = {
  ...student,
  studentProgress: () => after(() => student.studentProgress()),
  studentChats: () => after(() => student.studentChats()),
  studentChat: (id) => after(() => student.studentChat(id)),
  redactMessage: (chatId, messageId) => after(() => student.redactMessage(chatId, messageId)),
  deleteChat: (chatId) => after(() => student.deleteChat(chatId)),
};
export const staffData: TraceData = staff;
export const studentCapture: StudentCapture = {
  captureState: () => after(() => today.captureState()),
  includeChats: (via, chats) => after(() => today.includeChats(via, chats)),
  excludeChats: (ids) => after(() => today.excludeChats(ids)),
};

/** For the people list in a team's chat filter. */
export const personName = (id: string) => (PEOPLE as Record<string, { name: string }>)[id]?.name ?? id;
