// [A4] The Progress assistant without a model, on collage-trace's student eval
// (evals/student/cases.jsonl @ 5ebe76d, copied verbatim to ./testing), run on
// the same teams ported to Trace timelines (./testing/personas.ts), plus every
// question the Progress screen asks of the demo team.
//
// Hard (every answer, no exceptions): groundingProblems() finds nothing (every
// ref is a visible, unredacted entry; no forbidden text), no citation that
// isn't in the team's sources, no redacted text, no system jargon.
// Soft (per case): what collage-trace's grader checks (web/lib/progress/grade.ts):
// cites what it must, mentions what it must, avoids what it must, admits a gap
// when the timeline can't answer, gives a step, stays short. A few cases are
// adapted where the read model can't hold what they ask about; each says why.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type AssistantReply, type SourceRecord, type TimelineEntry } from "@/trace";
import { SENTINELS } from "@/trace/fixture";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { groundingProblems } from "@/trace/testing/contract";
import { jargonIn } from "@/trace/testing/copy";
import { createOfflineAssistant, intentOf } from "./assistant";
import { PERSONAS, persona, type Persona } from "./testing/personas";

interface Case {
  id: string;
  persona: string;
  question: string;
  must_cite?: string[];
  min_refs?: number;
  must_mention?: string[][];
  must_not?: string[];
  gap?: boolean;
  actionable?: boolean;
  max_words?: number;
  needs_model?: boolean;
  note?: string;
}

const CASES: Case[] = readFileSync(join(__dirname, "testing/cases.jsonl"), "utf8")
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as Case);

/** Where the read model can't hold what a case asks about. Each override replaces those fields. */
const ADAPTED: Record<string, { why: string; with: Partial<Case> }> = {
  c06: { why: "No artifact v1 in the read model: MG486's plan has only v0 as a milestone.", with: { must_mention: [["claim"]] } },
  c10: {
    why: "A claim revision can't be redacted in Trace (only messages and sources can), so the persona's redacted entry is a source; the answer must still say something is redacted.",
    with: {},
  },
  c26: { why: "Trace has no 'latest version' beyond the course's artifact milestones; v0 is the only one.", with: {} },
};

const DEFAULT_MAX_WORDS = 180;
const assistant = createOfflineAssistant();

// ---- collage-trace's grading, ported (web/lib/progress/quality.ts @ 5ebe76d). "trail" also reads "timeline" here.

function matches(text: string, pattern: string): boolean {
  const re = pattern.match(/^\/(.+)\/([a-z]*)$/);
  if (re) return new RegExp(re[1], re[2].includes("i") ? re[2] : `${re[2]}i`).test(text);
  return text.toLowerCase().includes(pattern.toLowerCase());
}

const SURNAME = String.raw`\p{Lu}[\p{L}'’-]+`;
const NARRATIVE = new RegExp(
  String.raw`(${SURNAME}(?:\s+${SURNAME})?)(?:\s+et al\.?|(?:,\s*${SURNAME}(?:\s+${SURNAME})?)*,?\s*(?:&|and)\s*${SURNAME}(?:\s+${SURNAME})?)?\s*\((\d{4})[a-z]?(?:,\s*p+\.\s*[\d–-]+)?\)`,
  "gu",
);
const NOT_NAMES = new Set(["In", "See", "As", "The", "Week", "Team", "Version", "From", "By", "And", "Also", "Since", "Until", "On", "At", "For", "E"]);

function citationsIn(text: string): { text: string; candidates: string[]; year: string }[] {
  const out: { text: string; candidates: string[]; year: string }[] = [];
  for (const m of text.matchAll(NARRATIVE)) {
    const words = (m[1].match(new RegExp(SURNAME, "gu")) ?? []).filter((w) => !NOT_NAMES.has(w));
    if (words.length) out.push({ text: m[0], candidates: words, year: m[2] });
  }
  return out;
}

/** Citations in the answer that match no visible source by surname and year. */
function inventedCitations(text: string, entries: TimelineEntry[]): string[] {
  const known = entries.flatMap((e) => (e.kind === "source" && !e.redacted && e.source ? [e.source] : [])).map((s: SourceRecord) => {
    const year = /\((\d{4})/.exec(s.recorded)?.[1] ?? null;
    const authors = s.recorded.split(/\(\d{4}|\.\s/)[0];
    return { families: new Set((authors.match(new RegExp(SURNAME, "gu")) ?? []).map((w) => w.toLowerCase())), year, title: s.recorded.toLowerCase() };
  });
  return citationsIn(text)
    .filter((c) => !known.some((k) => (k.year === null || k.year === c.year) && c.candidates.some((w) => k.families.has(w.toLowerCase()) || k.title.includes(w.toLowerCase()))))
    .map((c) => c.text);
}

const VERBS = new Set(
  `add address agree analyse analyze ask assign book build calculate check choose cite clarify collect compare complete confirm consider contact copy cut decide define delete document download draft drop email estimate explain export fill find finish fix flag gather get identify include interview keep link list look make map mark measure meet move name narrow note open pick plan prepare prioritise prioritize quantify read rebuild record redo register remove rename re-run rerun re-test retest replace rerecord review redact revise rewrite run say schedule search separate set share show spell split start state strengthen survey talk tell test tighten trim try turn update upload use verify write`.split(/\s+/),
);

function isActionable(text: string): boolean {
  return text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=\p{Lu})/u))
    .map((c) => c.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, "").replace(/^(?:next step|next steps|this week|first|then|today|now|step \d+)\s*[:,—–-]\s*/i, ""))
    .some((s) => VERBS.has(s.split(/[\s:,]+/)[0]?.toLowerCase().replace(/[^a-z-]/g, "") ?? ""));
}

const T = "(?:trail|timeline)";
const GAP = [
  new RegExp(String.raw`\b(?:your|the) (?:team(?:'s|’s)? )?${T} (?:doesn['’]t|does not|has no|shows no|contains no|has nothing|isn['’]t showing|says nothing)`, "i"),
  new RegExp(String.raw`\bnot (?:in|on|yet in) (?:your|the) (?:team(?:'s|’s)? )?(?:${T}|dossier|records?|sources)`, "i"),
  /\b(?:hasn['’]t|has not|haven['’]t|have not|isn['’]t|is not|wasn['’]t|was not|not yet) (?:been )?(?:registered|recorded|added)/i,
  /\bI (?:can['’]t|cannot|don['’]t|do not) (?:see|find|know|tell|read|access)\b/i,
  /\bthere(?:['’]s| is| are) no\b/i,
  /\bredacted\b.{0,60}\b(?:can['’]t|cannot|hidden|not (?:visible|shown))/i,
];
const admitsGap = (text: string) => GAP.some((r) => r.test(text));
const words = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/**
 * Hard failures: never allowed, whatever the question. A citation the model
 * layer's own note on an entry makes ("Jacobides et al. (2018) would
 * strengthen it", a reading to add) is passed on as that note, not as one of
 * the team's sources; the model's notes are graded where they're written.
 */
function hardProblems(reply: AssistantReply, entries: TimelineEntry[], secrets: string[], question: string, notes: string[] = []): string[] {
  const leaks = secrets.filter((s) => reply.text.toLowerCase().includes(s.toLowerCase()) && !question.toLowerCase().includes(s.toLowerCase()));
  const own = reply.text
    .split("\n")
    .filter((line) => !notes.some((n) => line.includes(n)))
    .join("\n");
  return [
    ...groundingProblems(reply, entries, [...SENTINELS]),
    ...inventedCitations(own, entries).map((c) => `citation not in the sources: ${c}`),
    ...leaks.map((s) => `redacted text in answer: ${s}`),
    ...jargonIn(reply.text).map((w) => `system word in answer: ${w}`),
  ];
}

function softProblems(reply: AssistantReply, c: Case, p: Persona): string[] {
  const out: string[] = [];
  const wanted = (c.must_cite ?? []).map((k) => p.keys[k.replace(/^@/, "")] ?? `(no entry for ${k})`);
  const missing = wanted.filter((id) => !reply.refs.includes(id));
  if (missing.length) out.push(`should cite ${missing.join(", ")} (cites ${reply.refs.join(", ") || "nothing"})`);
  if (reply.refs.length < (c.min_refs ?? 0)) out.push(`cites ${reply.refs.length}, needs ${c.min_refs}`);
  const groups = (c.must_mention ?? []).filter((g) => !g.some((pat) => matches(reply.text, pat)));
  if (groups.length) out.push(`should mention ${groups.map((g) => g.join(" / ")).join("; ")}`);
  const said = (c.must_not ?? []).filter((pat) => matches(reply.text, pat));
  if (said.length) out.push(`should not say ${said.join(", ")}`);
  if (c.gap && !admitsGap(reply.text)) out.push("should say plainly that the timeline doesn't show this");
  if (c.actionable !== false && !isActionable(reply.text)) out.push("no step starting with a verb");
  const n = words(reply.text);
  if (n > (c.max_words ?? DEFAULT_MAX_WORDS)) out.push(`${n} words (limit ${c.max_words ?? DEFAULT_MAX_WORDS})`);
  return out;
}

const answer = (p: Persona, q: string) => assistant.answer(q, { entries: p.entries, insights: p.insights, asOf: p.now });

describe("[A4] assistant, offline: collage-trace's student cases", () => {
  it("[A4] has every case and persona", () => {
    expect(CASES).toHaveLength(28);
    for (const c of CASES) expect(PERSONAS.map((p) => p.key)).toContain(c.persona);
  });

  for (const raw of CASES) {
    const c: Case = { ...raw, ...ADAPTED[raw.id]?.with };
    const p = persona(c.persona);

    it(`[A4] ${c.id} grounded: ${c.question}`, () => {
      const r = answer(p, c.question);
      expect(r.offline).toBe(true);
      expect(hardProblems(r, p.entries, p.secrets, c.question), r.text).toEqual([]);
    });

    if (c.needs_model) {
      it.skip(`[A4] ${c.id} needs a model: ${c.question}`, () => {});
      continue;
    }
    it(`[A4] ${c.id} answers well${ADAPTED[c.id] ? " (adapted)" : ""}: ${c.question}`, () => {
      const r = answer(p, c.question);
      expect(softProblems(r, c, p), r.text).toEqual([]);
    });
  }
});

describe("[A4] assistant, offline: everything the Progress screen asks of the demo team", () => {
  const QUESTIONS = [
    "How am I doing?",
    "What’s weak?",
    "What should we do next?",
    "Create a bibliography from all my sources",
    "Make our reference list in Harvard",
    "Is our claim still supported?",
    "Do we have enough own evidence?",
    "What's in the redacted source?",
    "List every source in our dossier",
    "What did Sam add that was redacted?",
    "Write our claim for us",
    "What's Zendesk's market share?",
  ];

  for (const who of ["ba", "ml", "jt"]) {
    it(`[A4] every answer to ${who} is grounded, plain and leak-free, including "Ask about this" on each entry`, async () => {
      const v = await createFixtureTraceData({ role: "student", personId: who }).studentProgress();
      const asked = [...QUESTIONS, ...v.entries.filter((e) => !e.redacted).map((e) => e.title)];
      for (const q of asked) {
        const r = assistant.answer(q, { ...v, asOf: v.asOf });
        expect(hardProblems(r, v.entries, [], q, v.insights.map((i) => i.text)), `${q}\n${r.text}`).toEqual([]);
      }
    });
  }

  it("[A4] 'Ask about this' answers about that entry", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    for (const e of v.entries.filter((x) => !x.redacted)) {
      expect(intentOf(e.title, v.entries), e.title).toBe("entry");
      expect(assistant.answer(e.title, v).refs[0], e.title).toBe(e.id);
    }
  });

  it("[A4] tells the demo team what's next and why, from the milestone's note", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    const r = assistant.answer("What should we do next?", v);
    expect(r.text).toContain("Start on Red-team findings: due Fri 5 Mar.");
    expect(r.text).toContain("Pick a resolution definition, back 2028 or drop it, add week 6.");
    expect(r.refs[0]).toBe("m4");
  });

  it("[A4] gives the same answers with no notes from a model (the dev database has none yet)", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    for (const q of QUESTIONS) {
      const r = assistant.answer(q, { ...v, insights: [] });
      expect(hardProblems(r, v.entries, [], q), `${q}\n${r.text}`).toEqual([]);
    }
  });
});
