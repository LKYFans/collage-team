// The demo team from the Progress designs: Team Alpha on "Zendesk: seats or
// resolutions?", seven teaching weeks in. Used by the tests and by
// scripts/dev-seed-progress.ts, which writes it into a DEV database only.
//
// Times are written as (week, day, "HH:MM") so the same story can be laid over
// any term: the seed picks week 1 so that today lands in week 7. No imports but
// types, so Node can run the seed straight from this file.

import type { MessageRole, SourceAuthor, SourceKind, UploadVia } from "./types";

/** Teaching week (1 = the week starting week1_starts_on), day (0 = Monday … 6 = Sunday), time. */
export type When = [week: number, day: number, time: string];

export interface DemoSource {
  key: string;
  kind: SourceKind;
  authors: SourceAuthor[];
  year: number | null;
  title: string;
  container?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  url?: string;
  note?: string;
  added: When;
  /** Roster key of whoever added it. */
  by: string;
}

export interface DemoMessage {
  role: MessageRole;
  at: When;
  /** Absent for a message redacted before the demo starts. */
  text?: string;
  redacted?: When;
}

export interface DemoChat {
  key: string;
  /** Roster key of whose chat it is. */
  owner: string;
  title: string;
  started: When;
  sources: string[];
  uploads: { at: When; via: UploadVia; messages: DemoMessage[] }[];
}

export interface DemoMilestone {
  key: string;
  title: string;
  asks: string;
  due: When;
  done?: { at: When; claim?: string; note?: string };
}

export interface DemoStudent {
  key: string;
  name: string;
  email: string;
  team: "alpha" | "beta";
}

export const DEMO_COURSE = { name: "MG486 (dev copy)", code: "MG486", term: "Michaelmas 2026" };
export const DEMO_INSTRUCTOR = { name: "Demo Instructor", email: "instructor@dev.collage.test" };

export const DEMO_STUDENTS: DemoStudent[] = [
  { key: "a1", name: "Ada Park", email: "ada@dev.collage.test", team: "alpha" },
  { key: "a2", name: "Bea Moreau", email: "bea@dev.collage.test", team: "alpha" },
  { key: "a3", name: "Chidi Okafor", email: "chidi@dev.collage.test", team: "alpha" },
  { key: "a4", name: "Dev Rao", email: "dev@dev.collage.test", team: "alpha" },
  { key: "b1", name: "Eli Novak", email: "eli@dev.collage.test", team: "beta" },
  { key: "b2", name: "Fen Liu", email: "fen@dev.collage.test", team: "beta" },
];

export const DEMO_TEAMS = {
  alpha: { name: "Team Alpha", project: "Zendesk: seats or resolutions?" },
  beta: { name: "Team Beta", project: "Spotify: bundles or tiers?" },
};

export const DEMO_MILESTONES: DemoMilestone[] = [
  {
    key: "m1",
    title: "Claim registered",
    asks: "Register the one-sentence claim your team will defend.",
    due: [3, 4, "17:00"],
    done: {
      at: [3, 0, "10:02"],
      claim:
        "“Zendesk should price AI-resolved tickets per resolution, and keep seats for human agents until at least 2028.”",
      note: "Unchanged since.",
    },
  },
  {
    key: "m2",
    title: "Dossier started",
    asks: "At least two sources in your dossier.",
    due: [3, 4, "17:00"],
    done: { at: [3, 2, "14:20"], note: "Two sources by the deadline." },
  },
  {
    key: "m3",
    title: "Artifact v0",
    asks: "A first version of your artifact, however rough.",
    due: [5, 4, "17:00"],
    done: { at: [5, 4, "15:31"], note: "A decision tree for pricing a ticket, tested against the interview." },
  },
  { key: "m4", title: "Red-team findings", asks: "Record what the other team found.", due: [8, 4, "17:00"] },
  { key: "m5", title: "Red-team fixes", asks: "For each finding: what you changed, or why not.", due: [9, 4, "17:00"] },
  { key: "m6", title: "Demo Day", asks: "Judges question your artifact.", due: [11, 2, "14:00"] },
];

const A = (family: string, initials: string): SourceAuthor => ({ family, initials });

export const DEMO_SOURCES: DemoSource[] = [
  {
    key: "s1", kind: "source", authors: [A("Goldfarb", "A."), A("Tucker", "C.")], year: 2019,
    title: "Digital economics", container: "Journal of Economic Literature", volume: "57", issue: "1", pages: "3–43",
    doi: "10.1257/jel.20171452", added: [1, 4, "11:12"], by: "a1",
  },
  {
    key: "s2", kind: "source", authors: [A("Brynjolfsson", "E."), A("Li", "D."), A("Raymond", "L.")], year: 2025,
    title: "Generative AI at work", container: "The Quarterly Journal of Economics", volume: "140", issue: "2", pages: "889–942",
    doi: "10.1093/qje/qjae044", added: [2, 3, "16:40"], by: "a1",
  },
  {
    key: "s3", kind: "source", authors: [A("Parker", "G."), A("Van Alstyne", "M."), A("Jiang", "X.")], year: 2017,
    title: "Platform ecosystems: How developers invert the firm", container: "MIS Quarterly", volume: "41", issue: "1", pages: "255–266",
    added: [3, 3, "09:05"], by: "a2",
  },
  {
    key: "s6", kind: "source", authors: [A("Schluntz", "E."), A("Zhang", "B.")], year: 2024,
    title: "Building effective agents", container: "Anthropic", url: "https://www.anthropic.com/engineering/building-effective-agents",
    added: [4, 2, "13:30"], by: "a3",
  },
  {
    key: "e1", kind: "evidence", authors: [], year: 2026, title: "Interview: support lead, UK fintech",
    note: "40-minute interview with a Zendesk customer. Notes only.", added: [4, 4, "17:45"], by: "a1",
  },
  {
    key: "s4", kind: "source", authors: [A("Acemoglu", "D."), A("Restrepo", "P.")], year: 2019,
    title: "Automation and new tasks: How technology displaces and reinstates labor", container: "Journal of Economic Perspectives",
    volume: "33", issue: "2", pages: "3–30", doi: "10.1257/jep.33.2.3", added: [5, 4, "10:15"], by: "a1",
  },
  {
    key: "s7", kind: "source", authors: [A("Brynjolfsson", "E."), A("Rock", "D."), A("Syverson", "C.")], year: 2021,
    title: "The productivity J-curve: How intangibles complement general purpose technologies",
    container: "American Economic Journal: Macroeconomics", volume: "13", issue: "1", pages: "333–372",
    doi: "10.1257/mac.20180386", added: [6, 3, "12:00"], by: "a4",
  },
  {
    key: "s5", kind: "source", authors: [A("Eloundou", "T."), A("Manning", "S."), A("Mishkin", "P."), A("Rock", "D.")], year: 2024,
    title: "GPTs are GPTs: Labor market impact potential of LLMs", container: "Science", volume: "384", issue: "6702", pages: "1306–1308",
    doi: "10.1126/science.adj0998", added: [7, 1, "09:52"], by: "a1",
  },
];

export const DEMO_CHATS: DemoChat[] = [
  {
    key: "c1", owner: "a1", title: "Framing the decision: seats or resolutions?", started: [1, 3, "16:05"], sources: ["s1"],
    uploads: [{
      at: [1, 5, "10:30"], via: "export", messages: [
        { role: "student", at: [1, 3, "16:05"], text: "Our team is looking at Zendesk’s pricing. They charge per agent seat, but AI agents now close tickets without a person. What decision do they actually face?" },
        { role: "claude", at: [1, 3, "16:06"], text: "What unit to charge for. A seat prices access for a person; a resolution prices an outcome. As AI closes more tickets, seat counts can fall even while Zendesk delivers more, so seat revenue and value drift apart." },
        { role: "student", at: [1, 3, "16:09"], text: "So the question is whether to switch to per-resolution pricing?" },
        { role: "claude", at: [1, 3, "16:10"], text: "Or to mix them: resolutions for AI work, seats for human agents. Either way you’ll need to say what counts as an outcome. Goldfarb and Tucker (2019) is a good start on how falling digital costs change pricing." },
      ],
    }],
  },
  {
    key: "c2", owner: "a1", title: "What counts as a “resolution”?", started: [2, 1, "14:30"], sources: ["s2"],
    uploads: [{
      at: [2, 5, "11:00"], via: "export", messages: [
        { role: "student", at: [2, 1, "14:30"], text: "If Zendesk charges per resolution, who decides a ticket was resolved?" },
        { role: "claude", at: [2, 1, "14:31"], text: "That’s the hard part. Three common definitions:\n1. The customer confirms it.\n2. The ticket isn’t reopened within a set window.\n3. The AI closes it without handing off to a person.\nEach is easy to game in a different way." },
        { role: "student", at: [2, 1, "14:38"], redacted: [2, 6, "20:14"] },
        { role: "claude", at: [2, 1, "14:39"], text: "A reopen window is the easiest to audit, since both sides can see the ticket history. Customer confirmation is the most honest, but many customers never reply." },
        { role: "student", at: [2, 1, "14:45"], text: "Let me think about which one we’d defend." },
      ],
    }],
  },
  {
    key: "c3", owner: "a2", title: "Who captures the value?", started: [4, 1, "11:20"], sources: ["s1", "s3"],
    uploads: [{
      at: [4, 1, "15:00"], via: "extension", messages: [
        { role: "student", at: [4, 1, "11:20"], text: "When an AI agent closes a ticket, who gets the value: Zendesk, the customer or the model provider?" },
        { role: "claude", at: [4, 1, "11:21"], text: "All three, in different shares. The customer saves agent time, Zendesk can charge for the outcome, and the model provider earns on every call, so Zendesk’s margin depends on its model costs. Parker, Van Alstyne and Jiang (2017) is useful on how value moves outside the firm in a platform." },
        { role: "student", at: [4, 1, "11:26"], text: "Does per-resolution pricing protect Zendesk’s margin?" },
        { role: "claude", at: [4, 1, "11:27"], text: "Only if the price per resolution stays above the model cost per resolution. If model prices fall, Zendesk keeps more. If customers can buy the same AI directly, Zendesk keeps less." },
      ],
    }],
  },
  {
    key: "c4", owner: "a1", title: "Drafting artifact v0", started: [5, 1, "15:02"], sources: ["s2", "e1"],
    uploads: [
      {
        at: [5, 1, "20:00"], via: "extension", messages: [
          { role: "student", at: [5, 1, "15:02"], text: "Help me turn our claim into a decision tree for artifact v0." },
          { role: "claude", at: [5, 1, "15:03"], text: "Start from the ticket: does it need a person? If not, price per resolution. If it does, keep the seat. Then add a timing branch: when do AI resolutions pass half of all tickets? Your 2028 date has to come from there." },
          { role: "student", at: [5, 1, "15:10"], text: "Our interview said only easy tickets go to the bot today." },
          { role: "claude", at: [5, 1, "15:11"], text: "Then put that under the “needs a person” branch. It supports keeping seats now, but it doesn’t yet support 2028." },
        ],
      },
      {
        at: [5, 3, "12:00"], via: "extension", messages: [
          { role: "student", at: [5, 3, "09:15"], text: "What would support 2028?" },
          { role: "claude", at: [5, 3, "09:16"], text: "Evidence on how fast AI is taking on harder tickets. Brynjolfsson, Li and Raymond (2025) studied an AI assistant used by support agents, which is a start. Until you find more, present 2028 as an assumption you’ll test." },
        ],
      },
    ],
  },
  {
    key: "c5", owner: "a1", title: "Stress-testing the claim", started: [6, 2, "13:00"], sources: ["s4", "s7"],
    uploads: [{
      at: [6, 2, "18:00"], via: "extension", messages: [
        { role: "student", at: [6, 2, "13:00"], text: "Play devil’s advocate. What’s the strongest case against our claim?" },
        { role: "claude", at: [6, 2, "13:01"], text: "That AI creates support work as well as removing it: new products, harder tickets, AI mistakes to fix. Then human seats don’t fall, and a resolution price adds cost without replacing seats. Acemoglu and Restrepo (2019) argue that automation also creates new tasks." },
        { role: "student", at: [6, 2, "13:07"], text: "How do we answer that?" },
        { role: "claude", at: [6, 2, "13:08"], text: "You don’t have to dismiss it. Say which tickets it applies to, and show your pricing still works if seat numbers stay flat. Brynjolfsson, Rock and Syverson (2021) explain why gains from a new technology can show up late." },
      ],
    }],
  },
  {
    key: "c6", owner: "a1", title: "Red-team prep", started: [7, 0, "10:14"], sources: ["s5"],
    uploads: [
      {
        at: [7, 0, "11:40"], via: "extension", messages: [
          { role: "student", at: [7, 0, "10:14"], text: "Team Beta red-teams us in week 8. What will they attack?" },
          { role: "claude", at: [7, 0, "10:15"], text: "Three likely attacks:\n1. You never define a resolution.\n2. Nothing supports 2028.\n3. AI may add support work, so seats may not fall.\nEach has an answer in your earlier chats." },
          { role: "student", at: [7, 0, "10:21"], redacted: [7, 0, "10:30"] },
          { role: "claude", at: [7, 0, "10:22"], text: "Then lead with the one you’re weakest on: the definition. Pick the reopen window and say why." },
        ],
      },
      {
        at: [7, 1, "09:45"], via: "extension", messages: [
          { role: "student", at: [7, 1, "09:40"], text: "Is there evidence on which jobs AI exposes most?" },
          { role: "claude", at: [7, 1, "09:41"], text: "Eloundou et al. (2024) estimate which tasks large language models could affect. Use it to argue that support work is exposed. It measures exposure, not timing, so it still doesn’t pin down 2028." },
        ],
      },
    ],
  },
];

/** Team Beta: just enough to prove Team Alpha can't see it. */
export const DEMO_BETA = {
  sources: [
    {
      key: "bs1", kind: "source" as SourceKind, authors: [A("Shapiro", "C."), A("Varian", "H. R.")], year: 1998,
      title: "Versioning: The smart way to sell information", container: "Harvard Business Review", volume: "76", issue: "6", pages: "106–114",
      added: [2, 2, "10:00"] as When, by: "b1",
    },
  ],
  chats: [
    {
      key: "bc1", owner: "b1", title: "Bundles or tiers for a music service?", started: [3, 1, "12:00"] as When, sources: ["bs1"],
      uploads: [{
        at: [3, 1, "13:00"] as When, via: "extension" as UploadVia, messages: [
          { role: "student" as MessageRole, at: [3, 1, "12:00"] as When, text: "Should a music service sell bundles or tiers? This is Team Beta’s private chat." },
          { role: "claude" as MessageRole, at: [3, 1, "12:01"] as When, text: "It depends on how differently your customers value the parts. Versioning helps when they differ a lot." },
        ],
      }],
    },
  ] as DemoChat[],
};

/** The instant a When names, given the Monday of week 1 ("2026-10-26"), in local time. */
export function whenToDate(w: When, week1StartsOn: string): Date {
  const [y, m, d] = week1StartsOn.split("-").map(Number);
  const [hh, mm] = w[2].split(":").map(Number);
  return new Date(y, m - 1, d + (w[0] - 1) * 7 + w[1], hh, mm);
}
