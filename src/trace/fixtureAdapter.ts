// TraceData over the in-memory fixture store. It applies the same rules the
// database must (who sees what, redaction, exclusion, deletion), so it doubles as the
// reference implementation the Supabase adapter is checked against.

import { sourceShortName, sourceTitle } from "./bibliography";
import { TraceAccessError, type TraceData } from "./data";
import { type RawChat, type RawSource, type RawStore, FIXTURE_NOW, fixtureStore } from "./fixture";
import { checkpointStatus, sortEntries, weekOf } from "./model";
import type {
  ChatSummary,
  ChatThread,
  Course,
  Insight,
  MilestoneMark,
  StaffTeamSummary,
  Team,
  TimelineEntry,
} from "./types";

export type TraceIdentity = { role: "student"; personId: string } | { role: "staff"; personId: string };

export interface FixtureOptions {
  now?: string;
  store?: RawStore;
}

export function createFixtureTraceData(as: TraceIdentity, opts: FixtureOptions = {}): TraceData {
  const now = opts.now ?? FIXTURE_NOW;
  // fixtureStore() builds fresh objects on every call, so each adapter has its
  // own state. Pass the same `store` to several adapters (a student and the
  // teaching team) to have them see each other's changes, as with a database.
  const store: RawStore = opts.store ?? fixtureStore();

  const courseOf = (id: string): Course => {
    const c = store.courses.find((x) => x.id === id);
    if (!c) throw new Error(`No course ${id}`);
    return c;
  };
  const teamRow = (id: string) => store.teams.find((t) => t.id === id);
  const publicTeam = (t: Team & { courseId: string }): Team => ({ id: t.id, name: t.name, project: t.project, members: t.members });

  const myTeam = () => {
    if (as.role !== "student") throw new TraceAccessError("Only students have a Progress tab.");
    const t = store.teams.find((x) => x.members.some((p) => p.id === as.personId));
    if (!t) throw new TraceAccessError("You're not on a team yet.");
    return t;
  };
  const staffTeam = (teamId: string) => {
    if (as.role !== "staff") throw new TraceAccessError();
    const me = store.staff.find((s) => s.id === as.personId);
    const t = teamRow(teamId);
    if (!me || !t || !me.courseIds.includes(t.courseId)) throw new TraceAccessError();
    return t;
  };

  const included = (teamId: string): RawChat[] => store.chats.filter((c) => c.teamId === teamId && c.decision === "include");
  const firstAt = (c: RawChat) => c.parts[0]?.messages[0]?.at ?? c.parts[0]?.capturedAt ?? now;
  const lastAt = (c: RawChat) => {
    const msgs = c.parts.flatMap((p) => p.messages);
    return msgs[msgs.length - 1]?.at ?? firstAt(c);
  };

  function entriesFor(teamId: string): TimelineEntry[] {
    const t = teamRow(teamId)!;
    const course = courseOf(t.courseId);
    const wk = (at: string) => weekOf(course.weekOneMonday, at);
    const sources = store.sources.filter((s) => s.teamId === teamId);
    const chats = included(teamId);
    const visible = new Set<string>([...sources.filter((s) => !s.redacted).map((s) => s.id), ...chats.map((c) => c.id)]);
    const milestones = store.milestones.filter((x) => x.teamId === teamId);
    milestones.forEach((x) => visible.add(x.id));
    const keep = (ids: string[]) => ids.filter((id) => visible.has(id));

    const out: TimelineEntry[] = [];
    for (const c of chats) {
      out.push({
        id: c.id, kind: "chat", week: wk(firstAt(c)), at: firstAt(c), title: c.title, short: c.short, summary: c.summary,
        byId: c.authorId, redacted: false, related: keep(c.sourceIds), chatId: c.id, claudeUrl: c.claudeUrl,
      });
    }
    for (const s of sources) out.push(sourceEntry(s, wk(s.at)));
    for (const x of milestones) {
      const at = x.doneAt ?? x.due ?? now;
      out.push({
        id: x.id, kind: "milestone", week: wk(at), at, title: x.title, summary: x.summary, byId: x.byId, redacted: false,
        related: keep(x.related), deliverable: x.deliverable, due: x.due, status: checkpointStatus(x.due, x.doneAt, now), claim: x.claim,
      });
    }
    return sortEntries(out);
  }

  function sourceEntry(s: RawSource, week: number): TimelineEntry {
    const base = { id: s.id, week, at: s.at, byId: s.byId, related: [] as string[] };
    if (s.redacted) return { ...base, kind: s.kind, title: "", redacted: true };
    if (s.kind === "evidence") {
      return { ...base, kind: "evidence", title: s.title ?? "", short: s.short, summary: s.summary, redacted: false, fileName: s.fileName, sha256: s.sha256 };
    }
    const r = s.record!;
    return { ...base, kind: "source", title: sourceTitle(r), short: sourceShortName(r), redacted: false, source: r };
  }

  function insightsFor(teamId: string, entries: TimelineEntry[]): Insight[] {
    const ok = new Set(entries.filter((e) => !e.redacted).map((e) => e.id));
    return store.insights.filter((i) => i.teamId === teamId && ok.has(i.entryId)).map(({ entryId, text }) => ({ entryId, text }));
  }

  function summary(c: RawChat, visibleSources: Set<string>): ChatSummary {
    return {
      id: c.id, title: c.title, authorId: c.authorId, startedAt: firstAt(c), lastMessageAt: lastAt(c),
      messageCount: c.parts.reduce((n, p) => n + p.messages.length, 0),
      redactedCount: c.parts.reduce((n, p) => n + p.messages.filter((x) => x.redactedAt).length, 0),
      captureCount: c.parts.length,
      sourceIds: c.sourceIds.filter((id) => visibleSources.has(id)),
    };
  }
  const visibleSourceIds = (teamId: string) => new Set(store.sources.filter((s) => s.teamId === teamId && !s.redacted).map((s) => s.id));
  const newestFirst = (a: ChatSummary, b: ChatSummary) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt);

  function thread(c: RawChat): ChatThread {
    return {
      ...summary(c, visibleSourceIds(c.teamId)),
      claudeUrl: c.claudeUrl,
      integrity: c.verifies ? "unchanged" : "changed",
      parts: c.parts.map((p) => ({
        capturedAt: p.capturedAt,
        via: p.via,
        messages: p.messages.map((msg) => ({ id: msg.id, role: msg.role, at: msg.at, redactedAt: msg.redactedAt, text: msg.redactedAt ? null : msg.text })),
      })),
    };
  }

  return {
    async studentProgress() {
      const t = myTeam();
      const entries = entriesFor(t.id);
      const me = t.members.find((p) => p.id === as.personId)!;
      return { course: courseOf(t.courseId), team: publicTeam(t), me, entries, insights: insightsFor(t.id, entries), lastScanAt: store.lastScanAt[t.id] ?? null, asOf: now };
    },
    async studentChats() {
      const t = myTeam();
      const vs = visibleSourceIds(t.id);
      return included(t.id).filter((c) => c.authorId === as.personId).map((c) => summary(c, vs)).sort(newestFirst);
    },
    async studentChat(chatId) {
      const t = myTeam();
      const c = included(t.id).find((x) => x.id === chatId && x.authorId === as.personId);
      return c ? thread(c) : null;
    },
    async redactMessage(chatId, messageId) {
      const t = myTeam();
      const c = included(t.id).find((x) => x.id === chatId && x.authorId === as.personId);
      const msg = c?.parts.flatMap((p) => p.messages).find((x) => x.id === messageId);
      if (!c || !msg) throw new TraceAccessError("You can only redact messages in your own chats.");
      if (!msg.redactedAt) {
        msg.redactedAt = now;
        msg.text = "";
      }
    },
    async deleteChat(chatId) {
      const t = myTeam();
      const i = store.chats.findIndex((x) => x.id === chatId && x.teamId === t.id && x.decision === "include" && x.authorId === as.personId);
      if (i < 0) throw new TraceAccessError("You can only delete your own chats.");
      const [c] = store.chats.splice(i, 1);
      // What pointed at it goes with it, as the database's cascade does.
      for (const m of store.milestones) m.related = m.related.filter((id) => id !== chatId);
      store.insights = store.insights.filter((x) => x.entryId !== chatId);
      // Remembered as a no, so a later capture leaves it out unless it's ticked again.
      if (c.claudeConversationId) {
        const excluded = (store.excludedConversations ??= []);
        if (!excluded.some((x) => x.studentId === as.personId && x.claudeConversationId === c.claudeConversationId)) {
          excluded.push({ studentId: as.personId, claudeConversationId: c.claudeConversationId });
        }
      }
    },
    async staffCourseProgress(courseId) {
      if (as.role !== "staff") throw new TraceAccessError();
      const me = store.staff.find((x) => x.id === as.personId);
      if (!me || !me.courseIds.includes(courseId)) throw new TraceAccessError("You don't teach this course.");
      const teams = store.teams
        .filter((t) => t.courseId === courseId)
        .map((t): StaffTeamSummary => {
          const chats = included(t.id);
          const entries = entriesFor(t.id);
          const happened = entries.filter((e) => Date.parse(e.at) <= Date.parse(now) && (e.kind !== "milestone" || e.status === "done" || e.status === "late"));
          const lastActivityAt = happened.at(-1)?.at ?? null;
          const milestones: MilestoneMark[] = entries.flatMap((e) =>
            e.kind === "milestone" ? [{ id: e.id, title: e.title, deliverable: e.deliverable, due: e.due, status: e.status }] : [],
          );
          const msgs = chats.flatMap((c) => c.parts.flatMap((p) => p.messages));
          return {
            team: publicTeam(t),
            counts: {
              chats: chats.length,
              messages: msgs.length,
              redacted: msgs.filter((x) => x.redactedAt).length,
              sources: entries.filter((e) => e.kind === "source").length,
              evidence: entries.filter((e) => e.kind === "evidence").length,
            },
            lastActivityAt,
            quietDays: lastActivityAt ? Math.floor((Date.parse(now) - Date.parse(lastActivityAt)) / 86_400_000) : null,
            milestones,
            next: milestones.find((x) => x.status !== "done" && x.status !== "late"),
          };
        });
      return { course: courseOf(courseId), teams, asOf: now };
    },
    async staffTeamProgress(teamId) {
      const t = staffTeam(teamId);
      const entries = entriesFor(t.id);
      return { course: courseOf(t.courseId), team: publicTeam(t), entries, insights: insightsFor(t.id, entries), lastScanAt: store.lastScanAt[t.id] ?? null, asOf: now };
    },
    async staffTeamChats(teamId) {
      const t = staffTeam(teamId);
      const vs = visibleSourceIds(t.id);
      return included(t.id).map((c) => summary(c, vs)).sort(newestFirst);
    },
    async staffChat(teamId, chatId) {
      const t = staffTeam(teamId);
      const c = included(t.id).find((x) => x.id === chatId);
      return c ? thread(c) : null;
    },
  };
}
