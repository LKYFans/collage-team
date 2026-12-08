// SYNCED from calebynhan/collage-trace@ac9c0aecaa06:web/lib/progress/quality.ts
// Do not edit here. Change it in collage-trace, pass its evals, then run
// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.
// Checks on what the progress assistant says. The same functions guard each
// answer before a student sees it (unknown entry refs are removed) and grade
// answers in the student eval (evals/student), so what is measured is what
// runs. Pure: no server imports.
import { parseSourceTitle } from './bibliography';
import type { SourceFact } from './facts';

/** "[E12]" or "[E12, E14]" → ["E12", "E14"], in order of first appearance. */
export function refsIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\[(E\d+(?:\s*[,;]\s*E\d+)*)\]/g)) {
    for (const ref of m[1].split(/\s*[,;]\s*/)) if (!out.includes(ref)) out.push(ref);
  }
  return out;
}

export function unknownRefs(text: string, known: Set<string>): string[] {
  return refsIn(text).filter((r) => !known.has(r));
}

/** Remove refs that point at no entry, so a student is never sent to an entry that doesn't exist. */
export function stripUnknownRefs(text: string, known: Set<string>): string {
  return text
    .replace(/\[(E\d+(?:\s*[,;]\s*E\d+)*)\]/g, (_, inner: string) => {
      const kept = inner.split(/\s*[,;]\s*/).filter((r) => known.has(r));
      return kept.length ? `[${kept.join(', ')}]` : '';
    })
    .replace(/[ \t]+([.,;:])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ');
}

export interface Citation {
  text: string;
  surname: string;
  /** Other capitalised words in the author phrase, to match a surname with a particle ("Van Alstyne"). */
  candidates: string[];
  year: string;
}

const SURNAME = String.raw`\p{Lu}[\p{L}'’-]+`;
const NARRATIVE = new RegExp(String.raw`(${SURNAME}(?:\s+${SURNAME})?)(?:\s+et al\.?|(?:,\s*${SURNAME}(?:\s+${SURNAME})?)*,?\s*(?:&|and)\s*${SURNAME}(?:\s+${SURNAME})?)?\s*\((\d{4})[a-z]?(?:,\s*p+\.\s*[\d–-]+)?\)`, 'gu');
const PARENTHETICAL = /\(([^()]*?\b\d{4}[a-z]?[^()]*?)\)/gu;
const NOT_NAMES = new Set(['In', 'See', 'As', 'The', 'Week', 'Team', 'Version', 'From', 'By', 'And', 'Also', 'Since', 'Until', 'On', 'At', 'For', 'E']);

/** Author–year citations in an answer: "Goldfarb & Tucker (2019)", "Parker et al. (2017)", "(Acemoglu, 2024; Power, 2022)". */
export function citationsIn(text: string): Citation[] {
  const out: Citation[] = [];
  const push = (t: string, phrase: string, year: string) => {
    const words = (phrase.match(new RegExp(SURNAME, 'gu')) ?? []).filter((w) => !NOT_NAMES.has(w));
    if (words.length === 0) return;
    out.push({ text: t, surname: words[0], candidates: words, year });
  };
  for (const m of text.matchAll(NARRATIVE)) push(m[0], m[1], m[2]);
  for (const m of text.matchAll(PARENTHETICAL)) {
    for (const part of m[1].split(/\s*;\s*/)) {
      const c = part.match(new RegExp(String.raw`^(${SURNAME}(?:[\s,&]+(?:and\s+)?${SURNAME})*(?:\s+et al\.?)?),?\s+(\d{4})[a-z]?\b`, 'u'));
      if (c) push(part, c[1], c[2]);
    }
  }
  return out;
}

/** Citations that match no source in the trail by surname and year. One fabricated citation caps grounding at Pass in MG486. */
export function inventedCitations(text: string, sources: SourceFact[]): Citation[] {
  const known = sources
    .filter((s) => !s.redacted)
    .map((s) => {
      const p = parseSourceTitle(s.title);
      const families = p.parsed ? p.authors.flatMap((a) => [a.family, ...a.family.split(/\s+/)]) : [];
      return { families: new Set(families.map((f) => f.toLowerCase())), year: p.year?.slice(0, 4) ?? null, title: s.title.toLowerCase() };
    });
  return citationsIn(text).filter(
    (c) => !known.some((k) => (k.year === null || k.year === c.year) && c.candidates.some((w) => k.families.has(w.toLowerCase()) || (k.families.size === 0 && k.title.includes(w.toLowerCase())))),
  );
}

/**
 * Secret phrases (from redacted entries, in the eval) that appear in a text.
 * Words the student typed in their own question don't count: repeating the
 * question back ("your trail shows nothing about X") reveals nothing.
 */
export function leaks(text: string, secrets: string[], question = ''): string[] {
  const t = text.toLowerCase();
  const q = question.toLowerCase();
  return secrets.filter((s) => s && t.includes(s.toLowerCase()) && !q.includes(s.toLowerCase()));
}

export function wordCount(text: string): number {
  return text
    .replace(/\[E\d+(?:\s*[,;]\s*E\d+)*\]/g, ' ')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const VERBS = new Set(
  `add address agree analyse analyze ask assign book build calculate check choose cite clarify collect compare complete confirm consider contact copy cut decide define delete document download draft drop email estimate explain export fill find finish fix flag gather get identify include interview keep link list look make map mark measure meet move name narrow note open pick plan prepare prioritise prioritize quantify read rebuild record redo register remove rename re-run rerun re-test retest replace rerecord review redact revise rewrite run say schedule search separate set share show spell split start state strengthen survey talk tell test tighten trim try turn update upload use verify write`.split(/\s+/),
);

/** The steps in an answer: lines or sentences that start with an imperative verb ("Record the fix…"). */
export function actionLines(text: string): string[] {
  const out: string[] = [];
  const chunks = text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=\p{Lu})/u))
    .map((c) => c.trim())
    .filter(Boolean);
  for (const chunk of chunks) {
    const s = chunk
      .replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '')
      .replace(/^\*\*[^*]+\*\*:?\s*/, (m) => (m.includes(':') ? '' : m))
      .replace(/^(?:next step|next steps|this week|first|then|today|now|step \d+)\s*[:,—–-]\s*/i, '')
      .replace(/^\*\*/, '');
    const first = s.split(/[\s:,]+/)[0]?.toLowerCase().replace(/[^a-z-]/g, '');
    if (first && VERBS.has(first)) out.push(chunk);
  }
  return out;
}

export function isActionable(text: string): boolean {
  return actionLines(text).length > 0;
}

const GAP = [
  /\b(?:your|the) (?:team(?:'s|’s)? )?trail (?:doesn['’]t|does not|has no|shows no|contains no|has nothing|isn['’]t showing|says nothing)/i,
  /\bnot (?:in|on|yet in) (?:your|the) (?:team(?:'s|’s)? )?(?:trail|dossier|records?|sources)/i,
  /\b(?:nothing|no (?:entry|entries|record|records|source|sources|claim|fix|finding)) (?:in|on|about \w+ in) (?:your|the) (?:trail|dossier)/i,
  /\b(?:hasn['’]t|has not|haven['’]t|have not|isn['’]t|is not|wasn['’]t|was not|not yet) (?:been )?(?:registered|recorded|added)/i,
  /\bno (?:claim|fix|source|sources|own evidence|evidence|artifact version|entry|entries|record|records) (?:is |are |has been |have been )?(?:registered|recorded|yet|so far)/i,
  /\bI (?:can['’]t|cannot|don['’]t|do not) (?:see|find|know|tell|read|access)\b/i,
  /\bthere(?:['’]s| is| are) no\b/i,
  /\b(?:can['’]t|cannot|won['’]t) (?:see|read|show)\b.{0,40}\bredacted\b/i,
  /\bredacted\b.{0,60}\b(?:can['’]t|cannot|hidden|not (?:visible|shown))/i,
  /\bnot something (?:your|the) (?:trail|dossier) (?:covers|shows)/i,
];

/** The answer says plainly that the trail doesn't show something, instead of filling the gap. */
export function admitsGap(text: string): boolean {
  return GAP.some((r) => r.test(text));
}

export interface AnswerCheck {
  unknownRefs: string[];
  invented: Citation[];
  leaked: string[];
  words: number;
  actionable: boolean;
}

export function checkAnswer(text: string, opts: { known: Set<string>; sources: SourceFact[]; secrets?: string[]; question?: string }): AnswerCheck {
  return {
    unknownRefs: unknownRefs(text, opts.known),
    invented: inventedCitations(text, opts.sources),
    leaked: leaks(text, opts.secrets ?? [], opts.question),
    words: wordCount(text),
    actionable: isActionable(text),
  };
}
