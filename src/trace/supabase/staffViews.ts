// The teaching team's views, built from 0064 rows. Pure: no reads, and `now`
// is passed in, so every number the course overview shows can be pinned by a
// test. staff.ts does the reading and the access checks.
//
// Only what a student included ever reaches these tables (0064 has no
// excluded chats), and a redacted message arrives with its body already NULL,
// so nothing here has text to hide; the mapping still never copies a body
// whose redacted_at is set.

import { sourceShortName, sourceTitle } from "../bibliography";
import { checkpointStatus, sortEntries, weekOf } from "../model";
import type { CaptureSource } from "../registry";
import type {
  ChatMessage,
  ChatPart,
  ChatSummary,
  ChatThread,
  Course,
  IsoDate,
  IsoTime,
  MilestoneMark,
  Person,
  SourceRecord,
  StaffTeamProgressView,
  StaffTeamSummary,
  Team,
  TimelineEntry,
} from "../types";
import type { CourseRows, ProgressMessage, ProgressSource, ProgressUpload, RosterRow, TeamRows } from "./rows";

const DAY_MS = 86_400_000;

const VIA: Record<ProgressUpload["via"], CaptureSource> = {
  extension: "capture_extension",
  export: "export_upload",
};

// ------------------------------------------------------------------ people

/** "Bilal Ahmed" → "Bilal A." and "BA", the way the Trace screens show people. */
export function personOf(r: RosterRow): Person {
  const parts = r.name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  return {
    id: r.id,
    name: last ? `${first} ${last[0]}.` : first || r.name,
    initials: ((first[0] ?? "") + (last[0] ?? "")).toUpperCase() || "?",
    ...(r.avatar_tint ? { tint: r.avatar_tint } : {}),
  };
}

// ------------------------------------------------------------------ course

function mondayOf(at: number): IsoDate {
  const d = new Date(at);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

/**
 * The course as the screens know it. Week 1 is the course's own setting
 * (progress_terms); a course without one counts weeks from the Monday of its
 * first deadline, or this week, so the timeline still groups.
 */
export function courseOf(c: CourseRows, now: IsoTime): Course {
  const firstDue = c.milestones.map((m) => Date.parse(m.due_at)).sort((a, b) => a - b)[0];
  return {
    id: c.course.id,
    code: c.course.code ?? "",
    title: c.course.name,
    weekOneMonday: c.term?.week1_starts_on ?? mondayOf(firstDue ?? Date.parse(now)),
  };
}

export function teamOf(t: TeamRows, roster: RosterRow[]): Team {
  const byId = new Map(roster.map((r) => [r.id, r]));
  return {
    id: t.team.id,
    name: t.team.name,
    project: t.project ?? "",
    members: t.team.memberIds.flatMap((id) => {
      const r = byId.get(id);
      return r ? [personOf(r)] : [];
    }),
  };
}

// ------------------------------------------------------------------ sources

/**
 * A source as recorded text, the shape the engine formats:
 * "Goldfarb & Tucker (2019). Digital economics. Journal of Economic Literature 57(1), 3–43."
 */
export function recordedSource(s: ProgressSource): SourceRecord {
  const fam = s.authors.map((a) => a.family.trim()).filter(Boolean);
  const who = fam.length <= 1 ? fam.join("") : `${fam.slice(0, -1).join(", ")} & ${fam[fam.length - 1]}`;
  const lead = [who, s.year ? `(${s.year})` : ""].filter(Boolean).join(" ");
  const vol = [s.volume, s.issue ? `(${s.issue})` : ""].join("");
  const where = [[s.container, vol].filter(Boolean).join(" "), s.pages].filter(Boolean).join(", ");
  const recorded = [lead, s.title.trim(), where].filter(Boolean).join(". ") + ".";
  return {
    recorded,
    ...(s.doi ? { doi: s.doi } : {}),
    ...(s.url ? { url: s.url } : {}),
    ...(s.note ? { note: s.note } : {}),
  };
}

// ------------------------------------------------------------------- chats

function messagesOf(t: TeamRows, chatId: string): ProgressMessage[] {
  return t.messages.filter((m) => m.chat_id === chatId).sort((a, b) => a.position - b.position);
}

function asMessage(m: ProgressMessage): ChatMessage {
  // A redacted message never carries text, whatever the row holds.
  return { id: m.id, role: m.role, at: m.sent_at, text: m.redacted_at ? null : m.body, redactedAt: m.redacted_at };
}

/** Each upload that brought messages, in the order they arrived. A re-scan that found nothing new is not a part. */
function partsOf(t: TeamRows, chatId: string): ChatPart[] {
  const msgs = messagesOf(t, chatId);
  return t.uploads
    .filter((u) => u.chat_id === chatId)
    .sort((a, b) => a.captured_at.localeCompare(b.captured_at) || a.id.localeCompare(b.id))
    .map((u) => ({ capturedAt: u.captured_at, via: VIA[u.via], messages: msgs.filter((m) => m.upload_id === u.id).map(asMessage) }))
    .filter((p) => p.messages.length > 0);
}

function summaryOf(t: TeamRows, chatId: string): ChatSummary | null {
  const chat = t.chats.find((c) => c.id === chatId);
  if (!chat) return null;
  const msgs = messagesOf(t, chatId);
  const parts = partsOf(t, chatId);
  const sourceIds = new Set(t.sources.map((s) => s.id));
  const startedAt = msgs[0]?.sent_at ?? chat.started_at;
  return {
    id: chat.id,
    title: chat.title,
    authorId: chat.student_id,
    startedAt,
    lastMessageAt: msgs[msgs.length - 1]?.sent_at ?? startedAt,
    messageCount: msgs.length,
    redactedCount: msgs.filter((m) => m.redacted_at).length,
    captureCount: parts.length,
    sourceIds: t.links.filter((l) => l.chat_id === chatId && sourceIds.has(l.source_id)).map((l) => l.source_id),
  };
}

/** The team's chats, newest first (by their last message). */
export function chatSummaries(t: TeamRows): ChatSummary[] {
  return t.chats
    .flatMap((c) => summaryOf(t, c.id) ?? [])
    .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt) || a.id.localeCompare(b.id));
}

/**
 * One chat in full. 0064 keeps no fingerprint of what was recorded, so the
 * teaching team can't be told it is unchanged: "unchecked", and the screen says
 * how and when it was recorded instead.
 */
export function chatThread(t: TeamRows, chatId: string): ChatThread | null {
  const s = summaryOf(t, chatId);
  if (!s) return null;
  const chat = t.chats.find((c) => c.id === chatId)!;
  return {
    ...s,
    parts: partsOf(t, chatId),
    ...(chat.claude_url ? { claudeUrl: chat.claude_url } : {}),
    integrity: "unchecked",
  };
}

// ---------------------------------------------------------------- timeline

const oneLine = (text: string, n = 160): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n - 1).trimEnd()}…` : flat;
};

/**
 * One team's trail, oldest first: each chat (at its first message), each
 * source and piece of own evidence, and each of the course's milestones (done
 * ones when they were done, the rest at their deadline).
 */
export function teamEntries(c: CourseRows, t: TeamRows, now: IsoTime): TimelineEntry[] {
  const course = courseOf(c, now);
  const wk = (at: IsoTime) => weekOf(course.weekOneMonday, at);
  const out: TimelineEntry[] = [];

  for (const s of chatSummaries(t)) {
    const chat = t.chats.find((x) => x.id === s.id)!;
    const opener = messagesOf(t, s.id).find((m) => m.role === "student" && !m.redacted_at && m.body);
    out.push({
      id: s.id,
      kind: "chat",
      week: wk(s.startedAt),
      at: s.startedAt,
      title: s.title,
      ...(opener?.body ? { summary: `Opens with: “${oneLine(opener.body)}”` } : {}),
      byId: s.authorId,
      redacted: false,
      related: s.sourceIds,
      chatId: s.id,
      ...(chat.claude_url ? { claudeUrl: chat.claude_url } : {}),
    });
  }

  for (const s of t.sources) {
    const base = { id: s.id, week: wk(s.added_at), at: s.added_at, redacted: false, related: [] as string[], ...(s.added_by ? { byId: s.added_by } : {}) };
    if (s.kind === "evidence") {
      out.push({ ...base, kind: "evidence", title: s.title, ...(s.note ? { summary: s.note } : {}) });
    } else {
      const r = recordedSource(s);
      out.push({ ...base, kind: "source", title: sourceTitle(r), short: sourceShortName(r), source: r });
    }
  }

  const marks = new Map(t.marks.filter((k) => k.team_id === t.team.id).map((k) => [k.milestone_id, k]));
  for (const m of c.milestones) {
    const mark = marks.get(m.id);
    const at = mark?.done_at ?? m.due_at;
    const summary = mark?.note.trim() || m.asks.trim();
    const claim = mark?.claim.trim();
    out.push({
      id: m.id,
      kind: "milestone",
      week: wk(at),
      at,
      title: m.title,
      ...(summary ? { summary } : {}),
      redacted: false,
      related: [],
      deliverable: "checkpoint",
      due: m.due_at,
      status: checkpointStatus(m.due_at, mark?.done_at ?? null, now),
      ...(claim ? { claim } : {}),
    });
  }

  return sortEntries(out);
}

export function teamProgressView(c: CourseRows, t: TeamRows, now: IsoTime): StaffTeamProgressView {
  const lastScan = t.uploads.filter((u) => u.via === "extension").map((u) => u.captured_at).sort().at(-1) ?? null;
  return { course: courseOf(c, now), team: teamOf(t, c.roster), entries: teamEntries(c, t, now), insights: [], lastScanAt: lastScan, asOf: now };
}

// ---------------------------------------------------------- course overview

/**
 * One row of the course overview. Counts agree with the team's own views by
 * construction: they are read off the same entries and summaries.
 */
export function teamSummary(c: CourseRows, t: TeamRows, now: IsoTime): StaffTeamSummary {
  const entries = teamEntries(c, t, now);
  const chats = chatSummaries(t);
  const nowMs = Date.parse(now);
  const milestones: MilestoneMark[] = entries.flatMap((e) =>
    e.kind === "milestone" ? [{ id: e.id, title: e.title, deliverable: e.deliverable, due: e.due, status: e.status }] : [],
  );
  // The newest thing the team did: an entry, or a later upload or message on an older chat.
  const happened = [
    ...entries.filter((e) => e.kind !== "milestone" || e.status === "done" || e.status === "late").map((e) => e.at),
    ...t.uploads.filter((u) => t.chats.some((ch) => ch.id === u.chat_id)).map((u) => u.captured_at),
    ...chats.map((ch) => ch.lastMessageAt),
  ].filter((at) => Date.parse(at) <= nowMs);
  const lastActivityAt = happened.length ? happened.reduce((a, b) => (Date.parse(a) >= Date.parse(b) ? a : b)) : null;
  return {
    team: teamOf(t, c.roster),
    counts: {
      chats: chats.length,
      messages: chats.reduce((n, ch) => n + ch.messageCount, 0),
      redacted: chats.reduce((n, ch) => n + ch.redactedCount, 0),
      sources: entries.filter((e) => e.kind === "source").length,
      evidence: entries.filter((e) => e.kind === "evidence").length,
    },
    lastActivityAt,
    quietDays: lastActivityAt ? Math.floor((nowMs - Date.parse(lastActivityAt)) / DAY_MS) : null,
    milestones,
    next: milestones.find((m) => m.status !== "done" && m.status !== "late"),
  };
}
