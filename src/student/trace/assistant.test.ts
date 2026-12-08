// [A4] The Progress assistant without a model, on collage-trace's student eval
// (its cases, synced to src/trace/engine/__golden__/assistant.cases.jsonl), run
// on the same teams ported to Trace timelines (./testing/personas.ts), plus
// every question the Progress screen asks of the demo team. Graded with
// collage-trace's own answer checks (engine/quality.ts, through
// @/trace/testing/grading), so this measures what its student eval measures.
//
// Hard (every answer, no exceptions): groundingProblems() finds nothing (every
// ref is a visible, unredacted entry; no forbidden text; no author–year
// citation that isn't a source on the asker's timeline), no redacted text, no
// system jargon.
// Soft (per case): what collage-trace's grader checks: cites what it must,
// mentions what it must, avoids what it must, admits a gap when the timeline
// can't answer, gives a step, stays short. A few cases are adapted where the
// read model can't hold what they ask about; each says why.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type AssistantReply, type TimelineEntry } from "@/trace";
import { SENTINELS } from "@/trace/fixture";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { groundingProblems } from "@/trace/testing/contract";
import { jargonIn } from "@/trace/testing/copy";
import { admitsGap, isActionable, leaks, wordCount } from "@/trace/testing/grading";
import { createOfflineAssistant, intentOf, type AssistantView } from "./assistant";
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

const CASES: Case[] = readFileSync(join(__dirname, "../../trace/engine/__golden__/assistant.cases.jsonl"), "utf8")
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

/** A case's pattern: "/regex/flags" or plain text, either way case-insensitive (collage-trace's grade.ts). */
function matches(text: string, pattern: string): boolean {
  const re = pattern.match(/^\/(.+)\/([a-z]*)$/);
  if (re) return new RegExp(re[1], re[2].includes("i") ? re[2] : `${re[2]}i`).test(text);
  return text.toLowerCase().includes(pattern.toLowerCase());
}

/** Hard failures: never allowed, whatever the question. Notes from the model layer get no exemption. */
function hardProblems(reply: AssistantReply, entries: TimelineEntry[], secrets: string[], question: string): string[] {
  return [
    ...groundingProblems(reply, entries, [...SENTINELS]),
    ...leaks(reply.text, secrets, question).map((s) => `redacted text in answer: ${s}`),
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
  const n = wordCount(reply.text);
  if (n > (c.max_words ?? DEFAULT_MAX_WORDS)) out.push(`${n} words (limit ${c.max_words ?? DEFAULT_MAX_WORDS})`);
  return out;
}

const answer = (p: Persona, q: string) => assistant.answer(q, { entries: p.entries, insights: p.insights, asOf: p.now, course: p.course });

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
        expect(hardProblems(r, v.entries, [], q), `${q}\n${r.text}`).toEqual([]);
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

  it("[A4] checks own evidence against the course's target, and judges nothing when the course sets none", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    expect(v.course.targets?.ownEvidenceShare).toBe(0.25);
    const ask = (q: string, course: AssistantView["course"]) => assistant.answer(q, { ...v, course }).text;

    expect(ask("Do we have enough own evidence?", v.course)).toContain("The course asks for at least a quarter");
    expect(ask("Do we have enough own evidence?", { targets: { ownEvidenceShare: 0.5 } })).toContain("at least half, so you need more");
    expect(ask("What’s weak?", { targets: { ownEvidenceShare: 0.5 } })).toMatch(/your own evidence, and the course asks for at least half/);

    for (const course of [undefined, {}, { targets: {} }]) {
      const evidence = ask("Do we have enough own evidence?", course);
      expect(evidence).toContain("Your course doesn't set a share for it");
      expect(evidence).not.toMatch(/asks for|you need more|you're there/);
      expect(ask("What’s weak?", course)).not.toContain("own evidence, and the course asks");
      expect(isActionable(evidence)).toBe(true);
    }
  });

  it("[A4] gives the same answers with no notes from a model (the dev database has none yet)", async () => {
    const v = await createFixtureTraceData({ role: "student", personId: "ba" }).studentProgress();
    for (const q of QUESTIONS) {
      const r = assistant.answer(q, { ...v, insights: [] });
      expect(hardProblems(r, v.entries, [], q), `${q}\n${r.text}`).toEqual([]);
    }
  });
});
