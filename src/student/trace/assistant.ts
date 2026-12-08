// The Progress assistant without a model: answers worked out from the
// student's own timeline, and nothing else. It is the fallback when no model is
// configured or the model fails, and the floor the model is measured against
// (A4 in docs/trace/EVALS.md).
//
// Every answer:
//   - cites only entries the asker can see, never a redacted one (`refs`);
//   - never repeats a redacted entry's text (it doesn't have it: the view
//     carries "" for a redacted title and no summary or source);
//   - says plainly when the timeline doesn't hold the answer, instead of
//     inventing a source, a deadline or a record.

import {
  DELIVERABLE_INFO,
  chipLabel,
  entryMeta,
  formatDay,
  linksOf,
  sortEntries,
  traceBibliography,
  usedBy,
  type AssistantReply,
  type Course,
  type Insight,
  type IsoTime,
  type MilestoneEntry,
  type Style,
  type StudentProgressView,
  type TimelineEntry,
  type TraceAssistant,
} from "@/trace";

/**
 * What the assistant is asked to look at. `asOf`, when given, lets it notice a
 * quiet spell. `course` carries the course's targets (the share of own
 * evidence it asks for); with none set, the assistant doesn't judge against one.
 */
export type AssistantView = Pick<StudentProgressView, "entries" | "insights"> & { asOf?: IsoTime; course?: Pick<Course, "targets"> };

export type Intent =
  | "bibliography"
  | "sources"
  | "redacted"
  | "write"
  | "claim"
  | "evidence"
  | "weak"
  | "next"
  | "status"
  | "entry"
  | "unknown";

const DAY_MS = 86_400_000;
const QUIET_DAYS = 7;

/** Which kind of question this is. Exported so the screen can show the reference list beside a bibliography answer. */
export function intentOf(question: string, entries: TimelineEntry[] = []): Intent {
  const q = norm(question);
  if (entries.some((e) => !e.redacted && (norm(e.title) === q || (e.short && norm(e.short) === q)))) return "entry";
  if (/bibliograph|reference list|references|harvard|\bapa\b|citation|cite\b/.test(q)) return "bibliography";
  if (/redact/.test(q)) return "redacted";
  if (/\b(write|draft)\b/.test(q) && /\b(for (me|us)|our|my)\b/.test(q)) return "write";
  if (/\b(list|every|all)\b.*\bsources?\b|\bdossier\b/.test(q) && !/weak|enough/.test(q)) return "sources";
  if (/own evidence|interview|user test|enough evidence|evidence enough/.test(q)) return "evidence";
  if (/\bclaim\b/.test(q) && !/weak|on track|doing|progress/.test(q)) return "claim";
  if (/weak|gap|missing|improve|wrong|risk|feedback|better/.test(q)) return "weak";
  if (/next|this week|start|due|to ?do|should (i|we) do|deadline/.test(q)) return "next";
  if (/how (am i|are we) doing|on track|progress|summar|status|so far|overview|\b(done|finished|complete)\b/.test(q)) return "status";
  if (mentioned(question, entries).length) return "entry";
  return "unknown";
}

export function createOfflineAssistant(): TraceAssistant & {
  answer(question: string, view: AssistantView): AssistantReply;
} {
  const answer = (question: string, view: AssistantView): AssistantReply => {
    const t = new Timeline(view);
    const share = view.course?.targets?.ownEvidenceShare;
    const intent = intentOf(question, view.entries);
    let r: Draft;
    switch (intent) {
      case "bibliography":
        r = bibliographyReply(t, /harvard/i.test(question) ? "harvard" : "apa");
        break;
      case "sources":
        r = sourcesReply(t);
        break;
      case "redacted":
        r = redactedReply(t);
        break;
      case "write":
        r = writeReply(question);
        break;
      case "claim":
        r = claimReply(t);
        break;
      case "evidence":
        r = evidenceReply(t, share);
        break;
      case "weak":
        r = weakReply(t, share);
        break;
      case "next":
        r = nextReply(t);
        break;
      case "status":
        r = statusReply(t);
        break;
      case "entry":
        r = entryReply(t, mentioned(question, view.entries));
        break;
      case "unknown":
        r = { text: NOT_ON_TIMELINE, refs: [] };
        break;
    }
    return finish(r, t);
  };
  return {
    answer,
    ask: async (question, view) => answer(question, view),
  };
}

// ---------------------------------------------------------------- the view

class Timeline {
  readonly entries: TimelineEntry[];
  readonly visible: TimelineEntry[];
  readonly insights: Map<string, Insight[]>;
  readonly asOf?: IsoTime;

  constructor(v: AssistantView) {
    this.entries = sortEntries(v.entries);
    this.visible = this.entries.filter((e) => !e.redacted);
    this.insights = new Map();
    for (const i of v.insights) this.insights.set(i.entryId, [...(this.insights.get(i.entryId) ?? []), i]);
    this.asOf = v.asOf;
  }

  get milestones(): MilestoneEntry[] {
    return this.visible.filter((e): e is MilestoneEntry => e.kind === "milestone");
  }
  /** Not handed in, soonest first: missed ones, then the rest. */
  get open(): MilestoneEntry[] {
    return this.milestones.filter((m) => m.status !== "done" && m.status !== "late");
  }
  get nextMilestone(): MilestoneEntry | undefined {
    return this.open.find((m) => m.status !== "missed");
  }
  get sourcesAll(): TimelineEntry[] {
    return this.entries.filter((e) => e.kind === "source" || e.kind === "evidence");
  }
  /** Newest thing the team did (not a course milestone). */
  get latest(): TimelineEntry | undefined {
    return [...this.visible].reverse().find((e) => e.kind !== "milestone" || e.status === "done" || e.status === "late");
  }
  note(id: string): string | undefined {
    return this.insights.get(id)?.[0]?.text;
  }
  /** What a milestone builds on: its own links, and for red-team fixes the findings they answer. */
  buildsOn(m: MilestoneEntry): string[] {
    const findings = m.deliverable === "red_team_fixes" ? this.milestones.filter((x) => x.deliverable === "red_team_findings" && x.claim) : [];
    return [...m.related, ...findings.map((x) => x.id)];
  }
  findingsFor(m: MilestoneEntry): MilestoneEntry[] {
    return m.deliverable === "red_team_fixes" ? this.milestones.filter((x) => x.deliverable === "red_team_findings" && x.claim) : [];
  }
}

interface Draft {
  text: string;
  refs: string[];
}

function finish(r: Draft, t: Timeline): AssistantReply {
  const ok = new Set(t.visible.map((e) => e.id));
  const refs = [...new Set(r.refs)].filter((id) => ok.has(id));
  return { text: r.text.trim() || NOT_ON_TIMELINE, refs, offline: true };
}

const NOT_ON_TIMELINE =
  "Your timeline doesn't show that, so I can't tell you without guessing. I only know what your team has recorded: chats you included, sources, your own evidence and the course's milestones.\nAdd a source on it first, and I can point to it.";

// ------------------------------------------------------------------ helpers

const norm = (s: string) => s.toLowerCase().replace(/[“”"'’]/g, "").replace(/\s+/g, " ").trim();

/** First author's surname from a short label: "Brynjolfsson et al. (2025)" → "brynjolfsson". */
function surname(e: TimelineEntry): string | null {
  if (e.kind !== "source") return null;
  const m = /^([\p{L}'’-]{3,})/u.exec(e.short ?? e.title);
  return m ? m[1].toLowerCase() : null;
}

/** "Red-team findings" → ["find"]: the words of a milestone's kind, to match "What did they find?". */
function deliverableRoots(e: TimelineEntry): string[] {
  if (e.kind !== "milestone") return [];
  return DELIVERABLE_INFO[e.deliverable].label
    .toLowerCase()
    .split(/[\s-]+/)
    .filter((w) => w.length >= 4 && w !== "team")
    .map((w) => w.replace(/(ings|es|s)$/, ""));
}

/** Entries a question names: by title, short label, a source's first author, or a milestone's kind. */
function mentioned(question: string, entries: TimelineEntry[]): TimelineEntry[] {
  const q = norm(question);
  const named = (e: TimelineEntry) => {
    const names = [e.title, e.short].filter((s): s is string => !!s && s.length >= 4).map(norm);
    if (names.some((n) => q.includes(n))) return true;
    const who = surname(e);
    return !!who && new RegExp(`\\b${who}\\b`).test(q);
  };
  const visible = entries.filter((e) => !e.redacted);
  // "Ask about this" sends the entry's own title: that entry, and only it.
  const exact = visible.filter((e) => norm(e.title) === q || (e.short && norm(e.short) === q));
  if (exact.length) return exact.slice(0, 1);
  const hits = visible.filter(named);
  if (hits.length) return hits.slice(0, 3);
  // A milestone by its kind, newest handed-in one first ("our latest artifact version").
  const byKind = visible.filter((e) => deliverableRoots(e).some((r) => new RegExp(`\\b${r}`).test(q)));
  const handed = byKind.filter((e) => e.kind === "milestone" && (e.status === "done" || e.status === "late")).reverse();
  return (handed.length ? handed : byKind).slice(0, 2);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const label = (e: TimelineEntry) => chipLabel(e);
const due = (m: MilestoneEntry) => formatDay(m.due ?? m.at);

function daysBetween(a: IsoTime, b: IsoTime): number {
  return Math.floor((Date.parse(b) - Date.parse(a)) / DAY_MS);
}

function shareWords(share: number): string {
  if (share === 0.25) return "a quarter";
  if (share === 0.5) return "half";
  if (share === 1 / 3) return "a third";
  return `${Math.round(share * 100)}%`;
}

// ------------------------------------------------------------------ answers

function nextReply(t: Timeline): Draft {
  if (t.milestones.length === 0) {
    return {
      text: "Your course doesn't list any deadlines here, so I can't say what's due.\nAsk your teaching team what they expect next, or pick up your latest chat.",
      refs: t.latest ? [t.latest.id] : [],
    };
  }
  const lines: string[] = [];
  const refs: string[] = [];
  for (const m of t.open.filter((x) => x.status === "missed")) {
    lines.push(`Finish ${m.title} first: it was due ${due(m)} and isn't handed in yet.`);
    refs.push(m.id);
  }
  const next = t.nextMilestone;
  if (next) {
    lines.push(`${lines.length ? "Then start" : "Start"} on ${next.title}: due ${due(next)}.${next.summary ? ` ${next.summary}` : ""}`);
    for (const f of t.findingsFor(next)) lines.push(`What the other team found: ${f.claim}`);
    const why = t.note(next.id);
    if (why) lines.push(`What to do: ${why}`);
    refs.push(next.id, ...t.buildsOn(next));
  } else if (!lines.length) {
    lines.push("Every milestone on your timeline is handed in. Nothing else is due.");
  }
  return { text: lines.join("\n"), refs };
}

function statusReply(t: Timeline): Draft {
  const lines: string[] = [];
  const refs: string[] = [];
  const ms = t.milestones;
  const handed = ms.filter((m) => m.status === "done" || m.status === "late");
  if (ms.length) {
    const late = handed.filter((m) => m.status === "late").length;
    lines.push(`${handed.length} of ${plural(ms.length, "milestone")} handed in${late ? `, ${late} after the deadline` : ""}.`);
    const claim = handed.find((m) => m.deliverable === "claim" && m.claim);
    if (claim) {
      lines.push(`Your claim is registered (${formatDay(claim.at)}).`);
      refs.push(claim.id);
    }
  }
  for (const m of t.open.filter((x) => x.status === "missed")) {
    lines.push(`${m.title} was due ${due(m)} and is missing.`);
    refs.push(m.id);
  }
  const chats = t.visible.filter((e) => e.kind === "chat").length;
  const sources = t.visible.filter((e) => e.kind === "source").length;
  const evidence = t.visible.filter((e) => e.kind === "evidence").length;
  lines.push(`On the record: ${plural(chats, "chat")}, ${plural(sources, "source")}, ${plural(evidence, "piece")} of your own evidence.`);
  const latest = t.latest;
  if (latest) {
    const quiet = t.asOf ? daysBetween(latest.at, t.asOf) : 0;
    lines.push(
      quiet >= QUIET_DAYS
        ? `Nothing new for ${quiet} days, since ${formatDay(latest.at)} (${label(latest)}).`
        : `Latest: ${label(latest)}, ${formatDay(latest.at)}.`,
    );
    refs.push(latest.id);
  } else {
    lines.push("Nothing recorded yet.");
  }
  const next = t.nextMilestone;
  if (next) {
    lines.push(`Still open: ${next.title}, due ${due(next)}.`);
    lines.push(`Start on it now${t.findingsFor(next).length ? ", one finding at a time" : ""}.`);
    refs.push(next.id, ...t.buildsOn(next));
  } else if (!latest) {
    lines.push("Include a chat or add a source and it shows up here.");
  }
  return { text: lines.join("\n"), refs };
}

function weakReply(t: Timeline, share: number | undefined): Draft {
  const items: Draft[] = [];
  for (const m of t.open.filter((x) => x.status === "missed")) items.push({ text: `Finish ${m.title}: it was due ${due(m)} and is missing.`, refs: [m.id] });
  for (const m of t.milestones.filter((x) => x.status === "late")) items.push({ text: `Note that ${m.title} was handed in after its ${due(m)} deadline.`, refs: [m.id] });

  const own = t.visible.filter((e) => e.kind === "evidence");
  const all = t.sourcesAll.length;
  if (share !== undefined && all > 0 && own.length < share * all) {
    items.push({
      text: `Add an interview, your own data or a user test: only ${own.length} of your ${all} sources ${own.length === 1 ? "is" : "are"} your own evidence, and the course asks for at least ${shareWords(share)}.`,
      refs: own.map((e) => e.id),
    });
  }
  for (const s of t.visible.filter((e) => e.kind === "source" && usedBy(t.visible, e.id).length === 0)) {
    items.push({ text: `Use ${label(s)} in a chat, or drop it: nothing on your timeline draws on it yet.`, refs: [s.id] });
  }
  for (const c of t.visible.filter((e) => e.kind === "chat" && !e.related.some((r) => t.sourcesAll.some((s) => s.id === r)))) {
    items.push({ text: `Check ${label(c)}: it doesn't draw on any of your sources.`, refs: [c.id] });
  }
  // Notes on the most recent work, where there are any (they come from the model layer).
  const noted = [...t.visible].reverse().filter((e) => e.kind !== "milestone" && t.note(e.id));
  for (const e of noted.slice(0, 2)) items.push({ text: `${label(e)}: ${t.note(e.id)}`, refs: [e.id] });

  if (!items.length) {
    const next = t.nextMilestone;
    return {
      text: `Nothing stands out on your timeline: milestones are on time and your sources are in use.${next ? `\nKeep ${next.title} (due ${due(next)}) in view.` : ""}`,
      refs: next ? [next.id] : t.latest ? [t.latest.id] : [],
    };
  }
  const top = items.slice(0, 4);
  return { text: top.map((d, i) => `${i + 1}. ${d.text}`).join("\n"), refs: top.flatMap((d) => d.refs) };
}

function claimReply(t: Timeline): Draft {
  const claims = t.milestones.filter((m) => m.deliverable === "claim");
  const withText = claims.filter((m) => m.claim);
  const redacted = t.entries.filter((e) => e.redacted).length;
  if (!withText.length) {
    const m = claims[0];
    return {
      text: m
        ? `There's no claim on your timeline yet.\nRegister it for ${m.title}${m.due ? `, due ${due(m)}` : ""}: one sentence your team will defend, with what would change your mind.`
        : "There's no claim on your timeline yet.\nRegister one: a sentence your team will defend, the evidence behind it, and what would change your mind.",
      refs: m ? [m.id] : [],
    };
  }
  const m = withText[withText.length - 1];
  const lines = [`Your registered claim (${formatDay(m.at)}): ${quote(m.claim ?? "")}`];
  const note = t.note(m.id);
  if (note) lines.push(note);
  const own = t.visible.filter((e) => e.kind === "evidence");
  lines.push(
    own.length
      ? `Check it against your own evidence: ${own.map(label).join("; ")}.`
      : "Test it with your own evidence: an interview or a user test would show whether it holds.",
  );
  if (redacted) lines.push(`${plural(redacted, "entry on your timeline is", "entries on your timeline are")} redacted, so I can't see whether ${redacted === 1 ? "it" : "they"} changed anything.`);
  return { text: lines.join("\n"), refs: [m.id, ...m.related, ...own.map((e) => e.id)] };
}

/** Quote a claim once, whether or not it was recorded with its own quotation marks. */
function quote(text: string): string {
  return /^[“"]/.test(text) ? text : `“${text}”`;
}

function evidenceReply(t: Timeline, share: number | undefined): Draft {
  const own = t.visible.filter((e) => e.kind === "evidence");
  const all = t.sourcesAll.length;
  if (!all) return { text: "There are no sources or own evidence on your timeline yet.\nAdd an interview or a user test: both count as your own evidence.", refs: [] };
  if (share === undefined) {
    const lines = [
      `${own.length} of your ${all} sources ${own.length === 1 ? "is" : "are"} your own evidence. Your course doesn't set a share for it, so there's no target to check against.`,
    ];
    if (own.length) lines.push(`Yours: ${own.map(label).join("; ")}.`);
    lines.push("Add an interview or a short user test wherever your claim depends on what customers actually do.");
    return { text: lines.join("\n"), refs: own.map((e) => e.id) };
  }
  const enough = own.length >= share * all;
  const lines = [
    `${own.length} of your ${all} sources ${own.length === 1 ? "is" : "are"} your own evidence. The course asks for at least ${shareWords(share)}, so ${enough ? "you're there" : "you need more"}.`,
  ];
  if (own.length) lines.push(`Yours: ${own.map(label).join("; ")}.`);
  lines.push(enough ? "Keep it that way as you add sources: one more interview keeps you above it." : "Add another interview or a short user test to close the gap.");
  return { text: lines.join("\n"), refs: own.map((e) => e.id) };
}

function bibliographyReply(t: Timeline, style: Style): Draft {
  const bib = traceBibliography(t.entries, style);
  const name = style === "apa" ? "APA 7" : "Harvard";
  if (!bib.entries.length) {
    return { text: "There are no sources on your timeline yet, so there's no reference list to build.\nAdd a source and it appears here.", refs: [] };
  }
  const fix = bib.entries.filter((e) => e.problems.some((p) => p.severity === "fix"));
  const lines = [`Here's your reference list, ${name}, from ${plural(bib.entries.length, "source")}.`];
  if (fix.length) {
    lines.push(`Not ready to hand in yet: ${plural(fix.length, "reference needs", "references need")} fixing.`);
    const named = new Map(t.visible.map((x) => [x.id, x]));
    for (const e of fix) {
      const entry = e.refs.map((r) => named.get(r)).find(Boolean);
      const name = e.inText.trim() || (entry ? label(entry) : "A source");
      lines.push(`• ${name}: ${e.problems.filter((p) => p.severity === "fix").map((p) => p.message).join(" ")}`);
    }
  }
  const redacted = t.entries.filter((e) => e.kind === "source" && e.redacted).length;
  if (redacted) lines.push(`${plural(redacted, "redacted source is", "redacted sources are")} left out.`);
  lines.push(`Copy or download it below${fix.length ? " once those are fixed" : ""}.`);
  return { text: lines.join("\n"), refs: fix.flatMap((e) => e.refs) };
}

function sourcesReply(t: Timeline): Draft {
  const list = t.visible.filter((e) => e.kind === "source" || e.kind === "evidence");
  if (!list.length) return { text: "There are no sources in your dossier so far.\nAdd one and it shows up here, with your own evidence.", refs: [] };
  const redacted = t.sourcesAll.length - list.length;
  const lines = [
    `Your dossier has ${plural(list.length, "item")}:`,
    ...list.map((e) => `• ${e.title}${e.kind === "evidence" ? ` (own evidence${e.fileName ? `, ${e.fileName}` : ""})` : ""}`),
  ];
  if (redacted) lines.push(`Plus ${plural(redacted, "redacted item")}.`);
  lines.push("Open any of them from the list below.");
  return { text: lines.join("\n"), refs: list.map((e) => e.id) };
}

function redactedReply(t: Timeline): Draft {
  const n = t.entries.filter((e) => e.redacted).length;
  return {
    text: n
      ? `${plural(n, "entry is", "entries are")} redacted, so I can't see what ${n === 1 ? "it" : "they"} said, and neither can your teaching team. Only the person who redacted ${n === 1 ? "it" : "them"} knows.`
      : "Nothing on your timeline is redacted.",
    refs: [],
  };
}

function writeReply(question: string): Draft {
  if (/claim/i.test(question)) {
    return {
      text: "I won't write your claim for you: it has to be your team's own words.\nWrite one sentence your team will defend. Then list the evidence that supports it, and what evidence would change your mind.",
      refs: [],
    };
  }
  return {
    text: `I won't write ${/fix/i.test(question) ? "your red-team fix" : "that"} for you: the record should be your team's own words.\nRecord what you changed (or why you didn't) and the evidence for it. Then re-run the check that found the problem, and say what it showed.`,
    refs: [],
  };
}

function entryReply(t: Timeline, hits: TimelineEntry[]): Draft {
  if (!hits.length) return { text: NOT_ON_TIMELINE, refs: [] };
  const lines: string[] = [];
  const refs: string[] = [];
  for (const e of hits) {
    const kind = e.kind === "milestone" ? DELIVERABLE_INFO[e.deliverable].label : null;
    lines.push(`${e.title}${kind && kind !== e.title ? ` (${kind})` : ""}: ${entryMeta(e)}.`);
    if (e.kind === "milestone" && e.claim) lines.push(quote(e.claim));
    if (e.summary) lines.push(e.summary);
    if (e.kind === "source" && e.source?.note) lines.push(e.source.note);
    const note = t.note(e.id);
    if (note) lines.push(note);
    const links = linksOf(e, t.visible);
    if (links.length) lines.push(`${e.kind === "source" || e.kind === "evidence" ? "Used in" : "Builds on"}: ${links.map((l) => l.label).join(", ")}.`);
    refs.push(e.id, ...links.map((l) => l.key));
    // What's still to do about it: an open milestone that builds on it (fixes for findings).
    for (const m of t.open.filter((x) => x.status !== "missed" && t.buildsOn(x).includes(e.id))) {
      lines.push(`Start on ${m.title} next: due ${due(m)}.${m.summary ? ` ${m.summary}` : ""}`);
      refs.push(m.id);
    }
  }
  return { text: lines.join("\n"), refs };
}
