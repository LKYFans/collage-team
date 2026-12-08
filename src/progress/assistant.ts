// The Progress tab's assistant, answering from the team's own record and
// nothing else. Every sentence here is a fact read off the trail — counts,
// dates, which source a chat drew on — never a judgement of the work's
// quality. The design's per-entry "takes" ("Nothing yet supports 2028") need a
// model reading the chats, and that is a later step behind a server route;
// until then the assistant says what it can see and stops there.

import { bibliography } from "./bibliography";
import { daysFrom, fmtDay, plural, relDays, type Entry, type Timeline } from "./model";
import type { Trail } from "./types";

export interface Reply {
  text: string;
  /** Entry keys, shown as chips that open the entry. */
  chips: string[];
  /** Show the reference list card under the text. */
  bibliography?: boolean;
}

export type Question = "status" | "weak" | "bibliography";

const list = (items: string[]): string =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

function milestonesSoFar(tl: Timeline, now: Date) {
  const all = [...tl.byKey.values()].filter((e) => e.kind === "milestone");
  const due = all.filter((e) => e.dueAt && new Date(e.dueAt).getTime() <= now.getTime());
  const done = all.filter((e) => !e.upcoming);
  const overdue = all.filter((e) => e.overdue);
  const late = done.filter((e) => e.timing === "late");
  const next = all
    .filter((e) => e.upcoming && !e.overdue)
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  return { all, due, done, overdue, late, next };
}

/** "How am I doing?": milestones against their deadlines, then what's next. */
export function statusReply(tl: Timeline, trail: Trail, now: Date): Reply {
  const m = milestonesSoFar(tl, now);
  const lines: string[] = [];
  const chips: string[] = [];

  if (m.all.length === 0) {
    lines.push("Your course hasn’t set any milestones here yet, so there’s nothing to be on or off track against.");
  } else if (m.overdue.length) {
    lines.push(
      `Behind: ${plural(m.overdue.length, "milestone")} past ${m.overdue.length === 1 ? "its" : "their"} deadline and not marked done: ${list(m.overdue.map((e) => e.title))}.`,
    );
    chips.push(...m.overdue.map((e) => e.key));
  } else if (m.done.length) {
    const onTime = m.late.length === 0 ? "all on time" : `${m.late.length} late`;
    lines.push(`On track: ${m.done.length} of ${m.all.length} milestones done, ${onTime}.`);
  } else {
    lines.push(`Nothing due yet: ${plural(m.all.length, "milestone")} ahead.`);
  }

  if (m.next) {
    lines.push(`Next: ${m.next.title}, due ${fmtDay(m.next.at)} (${relDays(daysFrom(now, m.next.at))}).`);
    chips.push(m.next.key);
  }

  const chats = trail.chats.length;
  const sources = trail.sources.filter((s) => s.kind === "source").length;
  const evidence = trail.sources.filter((s) => s.kind === "evidence").length;
  lines.push(
    `On record: ${plural(chats, "chat")}, ${plural(sources, "source")} and ${plural(evidence, "piece", "pieces")} of your own evidence.`,
  );
  const latest = [...tl.byKey.values()].filter((e) => e.kind === "chat").sort((a, b) => b.at.localeCompare(a.at))[0];
  if (latest) chips.push(latest.key);

  return { text: lines.join("\n\n"), chips: [...new Set(chips)].slice(0, 3) };
}

/** "What's weak?": gaps the record itself shows, most pressing first. */
export function weakReply(tl: Timeline, trail: Trail, now: Date): Reply {
  const points: { text: string; chips: string[] }[] = [];
  const m = milestonesSoFar(tl, now);
  const entries = [...tl.byKey.values()];

  for (const e of m.overdue) {
    points.push({ text: `${e.title} was due ${fmtDay(e.dueAt ?? e.at)} and isn’t marked done.`, chips: [e.key] });
  }
  if (m.next && daysFrom(now, m.next.at) <= 7) {
    points.push({ text: `${m.next.title} is due ${relDays(daysFrom(now, m.next.at))}. ${m.next.summary}`.trim(), chips: [m.next.key] });
  }

  const evidence = entries.filter((e) => e.kind === "evidence");
  if (evidence.length < 2) {
    points.push({
      text:
        evidence.length === 0
          ? "No evidence of your own yet (an interview, a test, data you collected)."
          : "Only one piece of your own evidence. A second would give the claim more than one leg to stand on.",
      chips: evidence.map((e) => e.key),
    });
  }

  const unused = entries.filter((e) => e.kind === "source" && e.links.length === 0);
  if (unused.length) {
    points.push({
      text: `${plural(unused.length, "source")} not used in any chat yet: ${list(unused.map((e) => e.short))}.`,
      chips: unused.slice(0, 3).map((e) => e.key),
    });
  }

  const bare = entries.filter((e) => e.kind === "chat" && e.links.length === 0);
  if (bare.length) {
    points.push({
      text: `${plural(bare.length, "chat")} with no source linked, so nothing shows what ${bare.length === 1 ? "it" : "they"} drew on.`,
      chips: bare.slice(0, 3).map((e) => e.key),
    });
  }

  const incomplete = bibliography(trail.sources, "apa").references.filter((r) => r.problems.some((p) => p.severity === "fix"));
  if (incomplete.length) {
    points.push({
      text: `${plural(incomplete.length, "reference")} missing a year, the authors or a link.`,
      chips: incomplete.slice(0, 3).map((r) => `source:${r.source.id}`),
    });
  }

  const lastChat = entries.filter((e) => e.kind === "chat").sort((a, b) => b.at.localeCompare(a.at))[0];
  if (lastChat && daysFrom(now, lastChat.at) < -7) {
    points.push({ text: `No new chat recorded in ${-daysFrom(now, lastChat.at)} days.`, chips: [lastChat.key] });
  }

  if (points.length === 0) {
    return {
      text: "Nothing stands out from the record: milestones are on time, every source is used, and every chat names its sources. Judging the argument itself needs the full assistant, which isn’t switched on yet.",
      chips: [],
    };
  }
  const top = points.slice(0, 3);
  return {
    text: [`${top.length === 1 ? "One gap" : `${top.length} gaps`} in the record:`, ...top.map((p, i) => `${i + 1}. ${p.text}`)].join("\n"),
    chips: [...new Set(top.flatMap((p) => p.chips))].slice(0, 4),
  };
}

export function bibliographyReply(trail: Trail): Reply {
  const n = trail.sources.filter((s) => s.kind === "source").length;
  const own = trail.sources.filter((s) => s.kind === "evidence").length;
  if (n === 0) return { text: "There are no sources in your dossier yet, so there’s nothing to list.", chips: [] };
  return {
    text: `Your ${plural(n, "source")}.${own ? ` Cite your own evidence in the text only; it isn’t listed.` : ""}`,
    chips: [],
    bibliography: true,
  };
}

/** The Ask button on one entry: what the record says about it. */
export function entryReply(e: Entry, tl: Timeline, now: Date): Reply {
  const names = (keys: string[]) => keys.map((k) => tl.byKey.get(k)?.short).filter(Boolean) as string[];
  if (e.kind === "chat") {
    const st = e.stats;
    const parts = [
      `${e.by ? `${e.by}’s chat` : "Your chat"} from ${fmtDay(e.at)}: ${st ? plural(st.messages, "message") : "no messages"} over ${st ? plural(st.uploads, "upload") : "no uploads"}.`,
      e.links.length ? `It draws on ${list(names(e.links))}.` : "No source is linked to it yet.",
      st && st.redacted ? `${plural(st.redacted, "message")} redacted.` : "",
    ];
    return { text: parts.filter(Boolean).join(" "), chips: e.links.slice(0, 3) };
  }
  if (e.kind === "source" || e.kind === "evidence") {
    const what = e.kind === "evidence" ? "This evidence" : "This source";
    return {
      text: e.links.length
        ? `${what} is used in ${plural(e.links.length, "chat")}: ${list(names(e.links))}.`
        : `${what} isn’t used in any chat yet. Say where it fits in the argument, or drop it.`,
      chips: e.links.slice(0, 3),
    };
  }
  if (e.upcoming) {
    const when = e.overdue ? `was due ${fmtDay(e.dueAt ?? e.at)}` : `is due ${fmtDay(e.at)} (${relDays(daysFrom(now, e.at))})`;
    return { text: `${e.title} ${when}. ${e.summary}`.trim(), chips: [] };
  }
  const timing = e.timing === "late" && e.dueAt ? `, after the deadline of ${fmtDay(e.dueAt)}` : ", on time";
  return { text: `${e.title}: done ${fmtDay(e.at)}${timing}.${e.claim ? ` Your claim: ${e.claim}` : ""}`, chips: [] };
}

/** A question in the student's own words. Only the three it can answer from the record get an answer. */
export function routeQuestion(text: string): Question | null {
  const t = text.toLowerCase();
  if (/bibliograph|reference|citation|cite/.test(t)) return "bibliography";
  if (/weak|thin|gap|missing|improve|wrong/.test(t)) return "weak";
  if (/how am i|how are we|doing|on track|progress|status|behind/.test(t)) return "status";
  return null;
}

export const CANT_ANSWER: Reply = {
  text: "For now I can answer from your record: how you’re doing, what’s weak, and your bibliography. Questions in your own words need the full assistant, which isn’t switched on yet.",
  chips: [],
};
