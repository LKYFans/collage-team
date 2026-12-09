// StudentRecord and CoursePlanning over the in-memory fixture store: the
// reference the Supabase adapters are checked against
// (runTraceRecordContract). Pass the same `store` to createFixtureTraceData to
// see a change on the Progress screens, as with one database.

import { TraceAccessError } from "./data";
import { FIXTURE_NOW, fixtureStore, type RawMilestone, type RawStore } from "./fixture";
import type { TraceIdentity } from "./fixtureAdapter";
import {
  RecordError,
  cleanHandIn,
  cleanMilestone,
  cleanProjectTitle,
  cleanSource,
  cleanTerm,
  planOrder,
  type CoursePlan,
  type CoursePlanning,
  type PlanMilestone,
  type StudentRecord,
} from "./record";

export interface FixtureRecordOptions {
  now?: string;
  store?: RawStore;
}

let made = 0;
const freshId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(made++).toString(36)}`;

export function createFixtureRecord(as: TraceIdentity, opts: FixtureRecordOptions = {}): StudentRecord {
  const now = opts.now ?? FIXTURE_NOW;
  const store: RawStore = opts.store ?? fixtureStore();

  const myTeam = () => {
    if (as.role !== "student") throw new TraceAccessError("Only students add to a team's record.");
    const t = store.teams.find((x) => x.members.some((p) => p.id === as.personId));
    if (!t) throw new TraceAccessError("You're not on a team yet.");
    return t;
  };
  /** One of my own chats on the record, or a refusal. */
  const myChat = (chatId: string) => {
    const t = myTeam();
    const c = store.chats.find((x) => x.id === chatId && x.teamId === t.id && x.authorId === as.personId && x.decision === "include");
    if (!c) throw new RecordError("You can only link sources to your own chats.");
    return c;
  };

  return {
    async addSource(input) {
      const t = myTeam();
      const s = cleanSource(input);
      const chats = s.chatIds.map((id) => {
        try {
          return myChat(id);
        } catch {
          throw new RecordError("You can only link your own chats on the record.");
        }
      });
      const id = freshId("added");
      store.sources.push({
        id, teamId: t.id, byId: as.personId, at: now, kind: s.kind, redacted: false,
        record: { recorded: s.recorded, ...(s.doi ? { doi: s.doi } : {}), ...(s.url ? { url: s.url } : {}), ...(s.note ? { note: s.note } : {}) },
        ...(s.kind === "evidence" ? { title: s.recorded } : {}),
        ...(s.short ? { short: s.short } : {}), ...(s.summary ? { summary: s.summary } : {}),
        ...(s.file ? { fileName: s.file.name, sha256: s.file.sha256 } : {}),
      });
      for (const c of chats) if (!c.sourceIds.includes(id)) c.sourceIds.push(id);
      return id;
    },

    async linkSource(chatId, sourceId) {
      const c = myChat(chatId);
      const src = store.sources.find((x) => x.id === sourceId && x.teamId === c.teamId && !x.redacted);
      if (!src) throw new RecordError("That source isn't on your team's record.");
      if (!c.sourceIds.includes(sourceId)) c.sourceIds.push(sourceId);
    },

    async unlinkSource(chatId, sourceId) {
      const c = myChat(chatId);
      c.sourceIds = c.sourceIds.filter((id) => id !== sourceId);
    },

    async nameProject(title) {
      const t = myTeam();
      t.project = cleanProjectTitle(title);
    },

    async handIn(milestoneId, body) {
      const t = myTeam();
      const text = cleanHandIn(body);
      const m = store.milestones.find((x) => x.id === milestoneId && x.teamId === t.id);
      if (!m) throw new RecordError("That milestone isn't on your course.");
      m.doneAt ??= now;
      m.claim = text;
      m.byId = as.personId;
      m.handedIn = true;
    },
  };
}

export function createFixtureCoursePlanning(as: TraceIdentity, opts: FixtureRecordOptions = {}): CoursePlanning {
  const store: RawStore = opts.store ?? fixtureStore();

  /** The course, if the signed-in person teaches it; `edit` also needs them to run it. */
  const course = (courseId: string, edit = false) => {
    const me = as.role === "staff" ? store.staff.find((s) => s.id === as.personId) : undefined;
    const c = store.courses.find((x) => x.id === courseId);
    if (!me || !c || !me.courseIds.includes(courseId)) throw new TraceAccessError("You don't teach this course.");
    const canEdit = (me.ownerOf ?? []).includes(courseId);
    if (edit && !canEdit) throw new RecordError("Only the course's instructor can change its plan.");
    return { c, canEdit };
  };
  const teamsOf = (courseId: string) => store.teams.filter((t) => t.courseId === courseId);
  const rowsOf = (courseId: string) => {
    const teams = new Set(teamsOf(courseId).map((t) => t.id));
    return store.milestones.filter((m) => teams.has(m.teamId));
  };
  /** Which plan milestone a team's row belongs to. */
  const keyOf = (m: RawMilestone) => m.planId ?? `${m.deliverable}|${m.title}`;
  /** The plan's milestones: each team's rows grouped, with the plan's id (the first row's, or its planId). */
  const groups = (courseId: string) => {
    const out = new Map<string, RawMilestone[]>();
    for (const m of rowsOf(courseId)) out.set(keyOf(m), [...(out.get(keyOf(m)) ?? []), m]);
    return [...out.values()].map((rows) => ({ id: rows[0].planId ?? rows[0].id, rows }));
  };
  const groupOf = (courseId: string, id: string) => {
    const g = groups(courseId).find((x) => x.id === id);
    if (!g) throw new RecordError("That milestone isn't on this course.");
    return g;
  };

  return {
    async coursePlan(courseId): Promise<CoursePlan> {
      const { c, canEdit } = course(courseId);
      const milestones: PlanMilestone[] = groups(courseId).map(({ id, rows }) => ({
        id,
        deliverable: rows[0].deliverable,
        title: rows[0].title,
        asks: rows[0].summary ?? "",
        due: rows[0].due ?? null,
        handedIn: rows.filter((r) => r.handedIn || r.claim !== undefined).length,
      }));
      return {
        courseId,
        weekOneMonday: c.weekOneMonday,
        ownEvidenceShare: c.targets?.ownEvidenceShare ?? null,
        milestones: planOrder(milestones),
        canEdit,
      };
    },

    async saveTerm(courseId, term) {
      const { c } = course(courseId, true);
      const t = cleanTerm(term);
      c.weekOneMonday = t.weekOneMonday;
      if (t.ownEvidenceShare === null) delete c.targets;
      else c.targets = { ...c.targets, ownEvidenceShare: t.ownEvidenceShare };
    },

    async saveMilestone(courseId, draft) {
      course(courseId, true);
      const m = cleanMilestone(draft);
      const fields = { deliverable: m.deliverable, title: m.title, summary: m.asks || undefined, due: m.due ?? undefined };
      if (m.id) {
        const g = groupOf(courseId, m.id);
        for (const r of g.rows) Object.assign(r, fields, { planId: g.id });
        return g.id;
      }
      const planId = freshId("plan");
      for (const t of teamsOf(courseId)) {
        store.milestones.push({ id: `${planId}-${t.id}`, planId, teamId: t.id, doneAt: null, related: [], ...fields });
      }
      return planId;
    },

    async deleteMilestone(courseId, milestoneId) {
      course(courseId, true);
      const g = groupOf(courseId, milestoneId);
      if (g.rows.some((r) => r.handedIn || r.claim !== undefined)) {
        throw new RecordError("Teams have handed work in for this milestone, so it can't be deleted.");
      }
      const gone = new Set(g.rows);
      store.milestones = store.milestones.filter((r) => !gone.has(r));
    },
  };
}
