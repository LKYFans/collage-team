// The design's demo course as a raw store: MG486, Team Alpha "Zendesk: seats
// or resolutions?" (Bilal A., Mei L., Sam O.), as in Main.dc.html, Chat.dc.html
// and ChatStaff.dc.html, plus what the designs don't show but the rules must
// handle:
//   - an EXCLUDED personal chat (Bilal's), which no view may ever show,
//   - a redacted chat message and a redacted source whose raw text is still in
//     the store, so a view that forgets to strip it fails the contract suite,
//   - Team Beta in the same course, and Team Gamma in another course that the
//     MG486 staff member must not be able to open.
// Raw on purpose: rows look like storage (included flags, raw text), and the
// adapter applies the rules. Strings starting SENTINEL- must never reach a view.

import type { CaptureSource, DeliverableType } from "./registry";
import type { Course, Person, SourceRecord, Team } from "./types";

export const FIXTURE_NOW = "2027-02-24T12:00:00Z";

export const SENTINEL_EXCLUDED = "SENTINEL-EXCLUDED-PERSONAL-CHAT";
export const SENTINEL_REDACTED_MESSAGE = "SENTINEL-REDACTED-MESSAGE";
export const SENTINEL_REDACTED_SOURCE = "SENTINEL-REDACTED-SOURCE";
export const SENTINELS = [SENTINEL_EXCLUDED, SENTINEL_REDACTED_MESSAGE, SENTINEL_REDACTED_SOURCE];

export interface RawMessage {
  id: string;
  role: "student" | "claude";
  at: string;
  text: string;
  redactedAt: string | null;
  /** Set when the message came from claude.ai with its own id (capture paths), with the sha256 of its text as recorded. */
  claudeMessageId?: string;
  contentHash?: string;
}
export interface RawPart {
  capturedAt: string;
  via: CaptureSource;
  messages: RawMessage[];
}
export interface RawChat {
  id: string;
  teamId: string;
  authorId: string;
  title: string;
  /** The student's decision. Only "include" ever reaches a view. */
  decision: "include" | "exclude" | "undecided";
  summary?: string;
  short?: string;
  sourceIds: string[];
  parts: RawPart[];
  claudeUrl?: string;
  /** False simulates a recorded copy that no longer verifies. */
  verifies: boolean;
  /** claude.ai's conversation id, for chats recorded through a capture path. */
  claudeConversationId?: string;
}
export interface RawSource {
  id: string;
  teamId: string;
  byId: string;
  at: string;
  kind: "source" | "evidence";
  record?: SourceRecord;
  title?: string;
  summary?: string;
  short?: string;
  fileName?: string;
  sha256?: string;
  redacted: boolean;
}
export interface RawMilestone {
  id: string;
  teamId: string;
  deliverable: DeliverableType;
  title: string;
  due?: string;
  doneAt: string | null;
  summary?: string;
  claim?: string;
  /** For a milestone the team hands something in for: who submitted the newest version (a roster id). */
  byId?: string;
  related: string[];
  /**
   * The course plan's milestone this is the team's copy of. Each team has its
   * own row here; the plan is the set sharing a planId (or, for the demo's own
   * rows, the same deliverable and title).
   */
  planId?: string;
  /** Set when the team handed work in (a claim counts too): the milestone can no longer be deleted. */
  handedIn?: boolean;
}
export interface RawStore {
  courses: Course[];
  teams: (Team & { courseId: string })[];
  /** courseIds: the courses they teach. ownerOf: those they run (and so plan); the rest they are a TF on. */
  staff: (Person & { courseIds: string[]; ownerOf?: string[] })[];
  chats: RawChat[];
  sources: RawSource[];
  milestones: RawMilestone[];
  insights: { teamId: string; entryId: string; text: string }[];
  lastScanAt: Record<string, string | null>;
  /** Conversations a student said no to: ids only, never content. */
  excludedConversations?: { studentId: string; claudeConversationId: string }[];
}

const P = {
  ba: { id: "ba", name: "Bilal A.", initials: "BA", tint: "#1f66a3" },
  ml: { id: "ml", name: "Mei L.", initials: "ML", tint: "#0e7c57" },
  so: { id: "so", name: "Sam O.", initials: "SO", tint: "#b45309" },
  jt: { id: "jt", name: "Jo T.", initials: "JT" },
  rk: { id: "rk", name: "Ravi K.", initials: "RK" },
} satisfies Record<string, Person>;

const cap = (capturedAt: string, messages: RawMessage[]): RawPart => ({ capturedAt, via: "capture_extension", messages });
const m = (id: string, role: "student" | "claude", at: string, text: string, redactedAt: string | null = null): RawMessage => ({
  id,
  role,
  at,
  text,
  redactedAt,
});

export function fixtureStore(): RawStore {
  return {
    courses: [
      { id: "mg486", code: "MG486", title: "Digital Innovation: Strategy in the Age of AI", weekOneMonday: "2027-01-11", targets: { ownEvidenceShare: 0.25 } },
      { id: "other", code: "MG401", title: "Another course", weekOneMonday: "2027-01-11" },
    ],
    teams: [
      { id: "alpha", courseId: "mg486", name: "Team Alpha", project: "Zendesk: seats or resolutions?", members: [P.ba, P.ml, P.so] },
      { id: "beta", courseId: "mg486", name: "Team Beta", project: "Klarna: build or buy support AI?", members: [P.jt] },
      { id: "gamma", courseId: "other", name: "Team Gamma", project: "Not MG486", members: [P.rk] },
    ],
    staff: [{ id: "staff1", name: "Teaching team", initials: "TT", courseIds: ["mg486"], ownerOf: ["mg486"] }],
    lastScanAt: { alpha: "2027-02-24T07:00:00Z", beta: null, gamma: null },
    sources: [
      src("s1", "ba", "2027-01-15T10:00:00Z", { recorded: "Goldfarb & Tucker (2019). Digital economics. Journal of Economic Literature 57(1), 3–43.", doi: "10.1257/jel.20171452" }),
      src("s2", "ba", "2027-01-21T10:00:00Z", { recorded: "Brynjolfsson, Li & Raymond (2025). Generative AI at work. Quarterly Journal of Economics 140(2), 889–942.", doi: "10.1093/qje/qjae044" }),
      src("s3", "ml", "2027-01-28T10:00:00Z", { recorded: "Parker, Van Alstyne & Jiang (2017). Platform ecosystems: How developers invert the firm. MIS Quarterly 41(1), 255–266.", doi: "10.25300/MISQ/2017/41.1.13" }),
      src("s6", "so", "2027-02-03T10:00:00Z", { recorded: "Schluntz & Zhang (2024). Building effective agents. Anthropic.", url: "https://www.anthropic.com/engineering/building-effective-agents" }),
      src("s4", "ba", "2027-02-12T10:00:00Z", { recorded: "Acemoglu & Restrepo (2019). Automation and new tasks: How technology displaces and reinstates labor. Journal of Economic Perspectives 33(2), 3–30.", doi: "10.1257/jep.33.2.3" }),
      src("s7", "ba", "2027-02-18T10:00:00Z", { recorded: "Brynjolfsson, Rock & Syverson (2021). The productivity J-curve: How intangibles complement general purpose technologies. American Economic Journal: Macroeconomics 13(1), 333–372.", doi: "10.1257/mac.20180386" }),
      src("s5", "ba", "2027-02-23T10:00:00Z", { recorded: "Eloundou, Manning, Mishkin & Rock (2024). GPTs are GPTs: Labor market impact potential of LLMs. Science 384(6702), 1306–1308.", doi: "10.1126/science.adj0998" }),
      {
        id: "s8", teamId: "alpha", byId: "so", at: "2027-02-19T10:00:00Z", kind: "source", redacted: true,
        record: { recorded: `Nobody (2026). ${SENTINEL_REDACTED_SOURCE}. Journal 1(1), 1–2.` }, title: SENTINEL_REDACTED_SOURCE,
      },
      {
        id: "e1", teamId: "alpha", byId: "ml", at: "2027-02-05T16:00:00Z", kind: "evidence", redacted: false,
        title: "Interview: support lead, UK fintech", short: "Interview",
        summary: "40-minute interview with a Zendesk customer. Notes only.",
        fileName: "interview-notes.pdf", sha256: "4f2a9c0d1e7b6a3f8c5d2e9b0a1f7c6d3e8b5a2f9c0d7e4b1a6f3c8d5e2b9a0f",
      },
    ],
    milestones: [
      {
        id: "m1", teamId: "alpha", deliverable: "claim", title: "Claim registered", due: "2027-01-25T23:59:00Z", doneAt: "2027-01-25T15:00:00Z", byId: "ba",
        claim: "“Zendesk should price AI-resolved tickets per resolution, and keep seats for human agents until at least 2028.”",
        summary: "Unchanged since.", related: ["c2", "c4"],
      },
      { id: "m2", teamId: "alpha", deliverable: "dossier", title: "Dossier started", due: "2027-01-27T23:59:00Z", doneAt: "2027-01-27T12:00:00Z", summary: "2 sources by the deadline; 8 now.", related: ["s1", "s2"] },
      { id: "m3", teamId: "alpha", deliverable: "artifact_version", title: "Artifact v0", due: "2027-02-12T23:59:00Z", doneAt: "2027-02-12T17:00:00Z", related: ["c4"] },
      { id: "m4", teamId: "alpha", deliverable: "red_team_findings", title: "Red-team findings", due: "2027-03-05T23:59:00Z", doneAt: null, summary: "Record what the other team found.", related: [] },
      { id: "m5", teamId: "alpha", deliverable: "red_team_fixes", title: "Red-team fixes", due: "2027-03-12T23:59:00Z", doneAt: null, summary: "For each finding: what you changed, or why not.", related: [] },
      { id: "m6", teamId: "alpha", deliverable: "demo_day", title: "Demo Day", due: "2027-03-24T14:00:00Z", doneAt: null, summary: "Judges question your artifact.", related: [] },
      { id: "b1", teamId: "beta", deliverable: "claim", title: "Claim registered", due: "2027-01-25T23:59:00Z", doneAt: null, related: [] },
    ],
    chats: [
      chat("c1", "ba", "Framing the decision: seats or resolutions?", ["s1"], { short: "Framing the decision", summary: "Seats price the agent; resolutions price the outcome." }, [
        cap("2027-01-14T11:00:00Z", [
          m("c1a", "student", "2027-01-14T10:30:00Z", "Help us frame Zendesk's pricing choice as one decision."),
          m("c1b", "claude", "2027-01-14T10:31:00Z", "Seats price the agent; resolutions price the outcome. Your decision is which one Zendesk should charge for."),
        ]),
      ]),
      chat("c2", "ba", "What counts as a “resolution”?", ["s2"], { short: "What counts as a resolution?", summary: "How to define and audit a resolution." }, [
        cap("2027-01-19T15:00:00Z", [
          m("c2a", "student", "2027-01-19T14:00:00Z", "What should count as a resolved ticket?"),
          m("c2b", "claude", "2027-01-19T14:01:00Z", "Three options: closed by the bot, not reopened within a week, or confirmed by the customer."),
        ]),
      ]),
      chat("c3", "ba", "Who captures the value?", ["s1", "s3"], { summary: "Who gains when AI closes tickets: Zendesk, customers or model providers." }, [
        cap("2027-02-02T12:00:00Z", [
          m("c3a", "student", "2027-02-02T11:20:00Z", "When an AI agent closes a ticket, who gets the value: Zendesk, the customer or the model provider?"),
          m("c3b", "claude", "2027-02-02T11:21:00Z", "All three, in different shares. Parker, Van Alstyne and Jiang (2017) is useful on how value moves outside the firm in a platform."),
        ]),
      ]),
      chat("c4", "ba", "Drafting artifact v0", ["s2", "e1"], { summary: "Turned the claim into a decision tree, tested against the interview." }, [
        cap("2027-02-09T16:00:00Z", [
          m("c4a", "student", "2027-02-09T15:02:00Z", "Help me turn our claim into a decision tree for artifact v0."),
          m("c4b", "claude", "2027-02-09T15:03:00Z", "Start from the ticket: does it need a person? If not, price per resolution. If it does, keep the seat."),
        ]),
        cap("2027-02-11T10:00:00Z", [
          m("c4e", "student", "2027-02-11T09:15:00Z", "What would support 2028?"),
          m("c4f", "claude", "2027-02-11T09:16:00Z", "Evidence on how fast AI is taking on harder tickets. Until you find more, present 2028 as an assumption you'll test."),
        ]),
      ]),
      chat("c5", "ba", "Stress-testing the claim", ["s4", "s7"], { summary: "AI may create support work, so seats may not fall." }, [
        cap("2027-02-17T14:00:00Z", [
          m("c5a", "student", "2027-02-17T13:00:00Z", "Play devil's advocate. What's the strongest case against our claim?"),
          m("c5b", "claude", "2027-02-17T13:01:00Z", "That AI creates support work as well as removing it. Acemoglu and Restrepo (2019) argue that automation also creates new tasks."),
        ]),
      ]),
      chat("c6", "ba", "Red-team prep", ["s5"], { summary: "Three likely Team Beta attacks, each with an answer." }, [
        cap("2027-02-22T11:00:00Z", [
          m("c6a", "student", "2027-02-22T10:14:00Z", "Team Beta red-teams us on 5 March. What will they attack?"),
          m("c6b", "claude", "2027-02-22T10:15:00Z", "Three likely attacks: you never define a resolution; nothing supports 2028; AI may add support work."),
          m("c6c", "student", "2027-02-22T10:21:00Z", `${SENTINEL_REDACTED_MESSAGE} something the student chose to redact`, "2027-02-22T18:00:00Z"),
          m("c6d", "claude", "2027-02-22T10:22:00Z", "Then lead with the one you're weakest on: the definition."),
        ]),
        cap("2027-02-23T10:00:00Z", [
          m("c6e", "student", "2027-02-23T09:40:00Z", "Is there evidence on which jobs AI exposes most?"),
          m("c6f", "claude", "2027-02-23T09:41:00Z", "Eloundou et al. (2024) estimate which tasks large language models could affect."),
        ]),
      ]),
      chat("cm1", "ml", "Interview notes: three findings", ["e1"], { summary: "Three findings from the support lead interview." }, [
        cap("2027-02-05T18:00:00Z", [
          m("cm1a", "student", "2027-02-05T17:30:00Z", "Here are my notes from the support lead interview. Pull out three findings for our claim."),
          m("cm1b", "claude", "2027-02-05T17:31:00Z", "The bot closes only simple tickets; resolved means not reopened within a week; they'd pay per resolution only with a monthly cap."),
        ]),
      ]),
      {
        ...chat("cx", "ba", SENTINEL_EXCLUDED, [], { summary: SENTINEL_EXCLUDED }, [
          cap("2027-02-20T20:00:00Z", [m("cxa", "student", "2027-02-20T19:00:00Z", `${SENTINEL_EXCLUDED}: flat hunting in Camden`)]),
        ]),
        decision: "exclude",
      },
      { ...chat("cu", "ml", "Undecided chat", [], {}, [cap("2027-02-21T20:00:00Z", [m("cua", "student", "2027-02-21T19:00:00Z", "Not decided yet")])]), decision: "undecided" },
      { ...chat("cb1", "jt", "Klarna support costs", [], {}, [cap("2027-02-10T10:00:00Z", [m("cb1a", "student", "2027-02-10T09:00:00Z", "What does Klarna spend on support?")])]), teamId: "beta" },
      { ...chat("cg1", "rk", "Other course chat", [], {}, [cap("2027-02-10T10:00:00Z", [m("cg1a", "student", "2027-02-10T09:00:00Z", "Other course")])]), teamId: "gamma" },
    ],
    insights: [
      { teamId: "alpha", entryId: "c1", text: "Solid framing, but “outcome” is never defined." },
      { teamId: "alpha", entryId: "c2", text: "You drafted three definitions and never picked one." },
      { teamId: "alpha", entryId: "m1", text: "Specific and clear. Nothing yet supports 2028." },
      { teamId: "alpha", entryId: "m2", text: "Add a source on how buyers react to outcome pricing." },
      { teamId: "alpha", entryId: "c3", text: "Your capture argument. A source on platform ecosystems would strengthen it." },
      { teamId: "alpha", entryId: "e1", text: "Your only own evidence. A second interview would help." },
      { teamId: "alpha", entryId: "c4", text: "Coherent. The 2028 cut-off is the weakest branch." },
      { teamId: "alpha", entryId: "m3", text: "On time, but missing the week 6 counter-argument." },
      { teamId: "alpha", entryId: "c5", text: "Add this counter-argument to v0 before the red team." },
      { teamId: "alpha", entryId: "c6", text: "Two of the three attacks match gaps from weeks 2 and 6." },
      { teamId: "alpha", entryId: "m4", text: "Pick a resolution definition, back 2028 or drop it, add week 6." },
      { teamId: "alpha", entryId: "m5", text: "Keep each fix in its own chat." },
      { teamId: "alpha", entryId: "m6", text: "Your timeline shows how the claim held up." },
      // An insight about a redacted entry must not survive into a view.
      { teamId: "alpha", entryId: "s8", text: `${SENTINEL_REDACTED_SOURCE} was a weak source` },
    ],
  };
}

function src(id: string, byId: string, at: string, record: SourceRecord): RawSource {
  return { id, teamId: "alpha", byId, at, kind: "source", record, redacted: false };
}

function chat(
  id: string,
  authorId: string,
  title: string,
  sourceIds: string[],
  extra: { short?: string; summary?: string },
  parts: RawPart[],
): RawChat {
  return { id, teamId: "alpha", authorId, title, decision: "include", sourceIds, parts, verifies: true, ...extra };
}
