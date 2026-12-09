// The StudentRecord and CoursePlanning contract, as tests every adapter must
// pass.
//
//   runTraceRecordContract("supabase", setup)   // in the adapter's own *.test.ts
//
// What a team adds to its record besides chats (sources, own evidence, which
// chat used which, the project's name, work handed in for a milestone) and
// the plan a course's instructor sets for every team (week 1, the
// own-evidence target, milestones and deadlines). The fixture adapters pass it
// (src/trace/record.test.ts); the Supabase adapters pass the same suite on a
// seeded local database (src/trace/supabase/record.db.test.ts). Add a rule
// here, not in one adapter's tests.
//
// A world backed by one database is reused across tests, so every test makes
// its own words and puts back what it changes on the course.

import { describe, expect, it } from "vitest";
import { traceBibliography } from "../bibliography";
import type { TraceData } from "../data";
import type { CoursePlanning, StudentRecord } from "../record";
import type { MilestoneEntry, StudentProgressView, TimelineEntry } from "../types";

export interface RecordWorld {
  /** A student on `teamId`, and the same person's reads. */
  record: StudentRecord;
  student: TraceData;
  /** Another member of the same team. */
  teammateRecord: StudentRecord;
  teammate: TraceData;
  /** A student on `otherTeamId`, in the same course. */
  otherRecord: StudentRecord;
  other: TraceData;
  /** The course's instructor: reads, and plans. */
  staff: TraceData;
  planning: CoursePlanning;
  /** The instructor, asking to add to a team's record: refused. */
  staffRecord: StudentRecord;
  /** A TF on the course: reads the plan, can't change it. */
  tfPlanning: CoursePlanning;
  /** Another course's instructor, and a student, asking for this course's plan: refused. */
  outsiderPlanning: CoursePlanning;
  studentPlanning: CoursePlanning;
}

export interface RecordSetup {
  world(): RecordWorld | Promise<RecordWorld>;
  courseId: string;
  teamId: string;
  otherTeamId: string;
}

const tag = () => globalThis.crypto.randomUUID().slice(0, 8);
const sha = (c: string) => c.repeat(64);
const byId = (v: { entries: TimelineEntry[] }, id: string) => v.entries.find((e) => e.id === id);
const milestones = (v: { entries: TimelineEntry[] }) => v.entries.filter((e): e is MilestoneEntry => e.kind === "milestone");
const DAY = 86_400_000;

/** A chat of the student's own on the record, to link sources to. */
async function myChatId(w: TraceData): Promise<string> {
  const chats = await w.studentChats();
  expect(chats.length, "the student has a chat on the record").toBeGreaterThan(0);
  return chats[0].id;
}

export function runTraceRecordContract(name: string, s: RecordSetup): void {
  describe(`Team record contract: ${name}`, () => {
    // ------------------------------------------------------------ sources

    it("a source the student adds is on the team's timeline, in the reference list, and on the chat that used it", async () => {
      const w = await s.world();
      const chatId = await myChatId(w.student);
      const t = tag();
      const recorded = `Rivera & Okafor (2026). Outcome pricing in support software ${t}. Journal of Pricing 4(2), 10–31.`;
      const id = await w.record.addSource({ kind: "source", recorded: `  ${recorded} `, doi: "10.1000/jp.2026.4", chatIds: [chatId] });

      const v = await w.student.studentProgress();
      const e = byId(v, id);
      expect(e?.kind).toBe("source");
      expect(e?.byId).toBe(v.me.id);
      expect(e?.kind === "source" && e.source).toMatchObject({ recorded, doi: "10.1000/jp.2026.4" });
      expect(byId(v, chatId)?.related).toContain(id);
      expect((await w.student.studentChats()).find((c) => c.id === chatId)?.sourceIds).toContain(id);
      expect(traceBibliography(v.entries, "apa").entries.flatMap((b) => b.refs)).toContain(id);

      expect(byId(await w.teammate.studentProgress(), id)?.kind, "a teammate sees it").toBe("source");
      expect(byId(await w.staff.staffTeamProgress(s.teamId), id)?.kind, "the teaching team sees it").toBe("source");
      expect(byId(await w.other.studentProgress(), id), "another team doesn't").toBeUndefined();
    });

    it("own evidence keeps a file's name and fingerprint, and counts as the team's own evidence", async () => {
      const w = await s.world();
      const before = (await w.staff.staffCourseProgress(s.courseId)).teams.find((x) => x.team.id === s.teamId)!.counts.evidence;
      const t = tag();
      const id = await w.teammateRecord.addSource({
        kind: "evidence", recorded: `Interview: head of support, Berlin ${t}`, short: "Interview",
        summary: "35 minutes, notes only.", file: { name: `interview-${t}.pdf`, sha256: sha("A") },
      });
      const e = byId(await w.student.studentProgress(), id);
      expect(e).toMatchObject({ kind: "evidence", title: `Interview: head of support, Berlin ${t}`, short: "Interview", fileName: `interview-${t}.pdf`, sha256: sha("a") });
      const after = (await w.staff.staffCourseProgress(s.courseId)).teams.find((x) => x.team.id === s.teamId)!.counts.evidence;
      expect(after).toBe(before + 1);
      expect(traceBibliography((await w.student.studentProgress()).entries, "apa").entries.flatMap((b) => b.refs), "own evidence isn't in the reference list").not.toContain(id);
    });

    it("refuses a source that says nothing, a file without a fingerprint, a file on a source, and a teammate's chat; none of them adds anything", async () => {
      const w = await s.world();
      const count = async () => (await w.student.studentProgress()).entries.filter((e) => e.kind === "source" || e.kind === "evidence").length;
      const before = await count();
      const theirs = (await w.teammate.studentChats())[0]?.id;
      await expect(w.record.addSource({ kind: "source", recorded: "   " })).rejects.toThrow(/cite|say what/i);
      await expect(w.record.addSource({ kind: "evidence", recorded: "Survey", file: { name: "survey.csv", sha256: "" } })).rejects.toThrow(/fingerprint/i);
      await expect(w.record.addSource({ kind: "source", recorded: "A paper", file: { name: "a.pdf", sha256: sha("b") } })).rejects.toThrow(/own evidence/i);
      if (theirs) await expect(w.record.addSource({ kind: "source", recorded: `A paper ${tag()}`, chatIds: [theirs] })).rejects.toThrow(/own chats/i);
      await expect(w.staffRecord.addSource({ kind: "source", recorded: `Planted ${tag()}` })).rejects.toThrow();
      expect(await count()).toBe(before);
    });

    it("a student links the team's sources to their own chats only, and taking a link back leaves the source", async () => {
      const w = await s.world();
      const mine = await myChatId(w.student);
      const theirs = await myChatId(w.teammate);
      const id = await w.teammateRecord.addSource({ kind: "source", recorded: `Teammate source ${tag()} (2025). A report. Publisher.` });

      await w.record.linkSource(mine, id);
      await w.record.linkSource(mine, id);
      const linked = byId(await w.student.studentProgress(), mine)?.related ?? [];
      expect(linked.filter((x) => x === id)).toHaveLength(1);

      await expect(w.record.linkSource(theirs, id), "not to a teammate's chat").rejects.toThrow(/own chats/i);
      await expect(w.teammateRecord.unlinkSource(mine, id), "nor take back a teammate's link").rejects.toThrow(/own chats/i);
      const otherChat = (await w.other.studentChats())[0]?.id;
      if (otherChat) await expect(w.otherRecord.linkSource(otherChat, id), "another team can't use it").rejects.toThrow(/team's record/i);

      await w.record.unlinkSource(mine, id);
      const v = await w.student.studentProgress();
      expect(byId(v, mine)?.related).not.toContain(id);
      expect(byId(v, id)?.kind, "the source stays on the record").toBe("source");
    });

    // ------------------------------------------------------------ project

    it("a team names its project; everyone on it and the teaching team see the name, and an empty name is refused", async () => {
      const w = await s.world();
      const was = (await w.student.studentProgress()).team.project;
      const name = `Zendesk: seats or resolutions? ${tag()}`;
      await w.record.nameProject(`  ${name}  `);
      expect((await w.teammate.studentProgress()).team.project).toBe(name);
      expect((await w.staff.staffCourseProgress(s.courseId)).teams.find((x) => x.team.id === s.teamId)?.team.project).toBe(name);
      expect((await w.other.studentProgress()).team.project).not.toBe(name);
      await expect(w.record.nameProject("   ")).rejects.toThrow(/name/i);
      if (was) await w.teammateRecord.nameProject(was);
    });

    // ------------------------------------------------------------ hand in

    it("handing work in marks the milestone done with the team's words and who handed it in; then it can't be deleted from the plan", async () => {
      const w = await s.world();
      const open = milestones(await w.student.studentProgress()).find((m) => m.status !== "done" && m.status !== "late");
      expect(open, "an open milestone to hand in for").toBeDefined();
      const words = `We claim per-resolution pricing wins by 2028. ${tag()}`;
      await w.record.handIn(open!.id, words);

      const v = await w.teammate.studentProgress();
      const m = milestones(v).find((x) => x.id === open!.id)!;
      expect(["done", "late"]).toContain(m.status);
      expect(m.claim).toBe(words);
      expect(m.byId).toBe((await w.student.studentProgress()).me.id);
      await expect(w.record.handIn(open!.id, "  ")).rejects.toThrow(/handing in/i);

      const plan = await w.planning.coursePlan(s.courseId);
      const p = plan.milestones.find((x) => x.title === open!.title)!;
      expect(p.handedIn).toBeGreaterThan(0);
      await expect(w.planning.deleteMilestone(s.courseId, p.id)).rejects.toThrow(/handed work in/i);
      expect((await w.planning.coursePlan(s.courseId)).milestones.some((x) => x.id === p.id)).toBe(true);
    });

    // ------------------------------------------------------------ the plan

    it("the plan lists the milestones every team's timeline shows; the instructor may change it, a TF only reads it, and nobody else sees it", async () => {
      const w = await s.world();
      const plan = await w.planning.coursePlan(s.courseId);
      expect(plan.canEdit).toBe(true);
      expect(plan.milestones.map((m) => m.title).sort()).toEqual(milestones(await w.student.studentProgress()).map((m) => m.title).sort());

      const tf = await w.tfPlanning.coursePlan(s.courseId);
      expect(tf.canEdit).toBe(false);
      expect(tf.milestones.map((m) => m.id)).toEqual(plan.milestones.map((m) => m.id));
      await expect(w.tfPlanning.saveMilestone(s.courseId, { deliverable: "checkpoint", title: `TF ${tag()}`, due: null })).rejects.toThrow(/instructor/i);
      await expect(w.tfPlanning.saveTerm(s.courseId, { weekOneMonday: plan.weekOneMonday ?? "2027-01-11", ownEvidenceShare: 0.9 })).rejects.toThrow(/instructor/i);
      await expect(w.outsiderPlanning.coursePlan(s.courseId)).rejects.toThrow(/teach/i);
      await expect(w.studentPlanning.coursePlan(s.courseId)).rejects.toThrow();
      expect((await w.planning.coursePlan(s.courseId)).milestones.length).toBe(plan.milestones.length);
    });

    it("a milestone the instructor adds shows on every team's timeline with its deadline; changing it changes it everywhere; deleting it takes it off", async () => {
      const w = await s.world();
      const view = await w.student.studentProgress();
      const due = new Date(Date.parse(view.asOf) + 21 * DAY).toISOString().replace(/\.\d{3}Z$/, "Z");
      const title = `Week 9 memo ${tag()}`;
      const id = await w.planning.saveMilestone(s.courseId, { deliverable: "checkpoint", title, asks: "One page on what changed.", due });

      const find = async (d: TraceData, staffTeam?: string) =>
        milestones(staffTeam ? await d.staffTeamProgress(staffTeam) : await d.studentProgress()).find((m) => m.title === title);
      const mine = await find(w.student);
      expect(mine).toMatchObject({ deliverable: "checkpoint", due, status: "upcoming", summary: "One page on what changed." });
      expect(await find(w.other), "on the other team's timeline too").toBeDefined();
      expect((await w.staff.staffCourseProgress(s.courseId)).teams.every((t) => t.milestones.some((m) => m.title === title))).toBe(true);

      const renamed = `${title} (revised)`;
      expect(await w.planning.saveMilestone(s.courseId, { id, deliverable: "artifact_version", title: renamed, due: null })).toBe(id);
      const changed = milestones(await w.teammate.studentProgress()).find((m) => m.title === renamed);
      expect(changed?.deliverable).toBe("artifact_version");
      expect(changed?.due).toBeUndefined();
      expect(milestones(await w.teammate.studentProgress()).some((m) => m.title === title)).toBe(false);

      await w.planning.deleteMilestone(s.courseId, id);
      expect(milestones(await w.student.studentProgress()).some((m) => m.title === renamed)).toBe(false);
      expect((await w.planning.coursePlan(s.courseId)).milestones.some((m) => m.id === id)).toBe(false);
    });

    it("week 1 sets every week number and the own-evidence target is what the course asks; week 1 must be a Monday", async () => {
      const w = await s.world();
      const plan = await w.planning.coursePlan(s.courseId);
      const before = await w.student.studentProgress();
      const monday = before.course.weekOneMonday;
      const earlier = new Date(Date.parse(`${monday}T00:00:00Z`) - 7 * DAY).toISOString().slice(0, 10);
      try {
        await w.planning.saveTerm(s.courseId, { weekOneMonday: earlier, ownEvidenceShare: 0.4 });
        const after: StudentProgressView = await w.student.studentProgress();
        expect(after.course.weekOneMonday).toBe(earlier);
        expect(after.course.targets?.ownEvidenceShare).toBe(0.4);
        for (const e of after.entries) expect(e.week, e.id).toBe((before.entries.find((x) => x.id === e.id)?.week ?? e.week - 1) + 1);
        expect((await w.planning.coursePlan(s.courseId))).toMatchObject({ weekOneMonday: earlier, ownEvidenceShare: 0.4 });

        await w.planning.saveTerm(s.courseId, { weekOneMonday: earlier, ownEvidenceShare: null });
        expect((await w.staff.staffCourseProgress(s.courseId)).course.targets?.ownEvidenceShare).toBeUndefined();

        const tuesday = new Date(Date.parse(`${monday}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
        await expect(w.planning.saveTerm(s.courseId, { weekOneMonday: tuesday, ownEvidenceShare: null })).rejects.toThrow(/Monday/);
        await expect(w.planning.saveTerm(s.courseId, { weekOneMonday: monday, ownEvidenceShare: 1.5 })).rejects.toThrow(/between/);
      } finally {
        await w.planning.saveTerm(s.courseId, { weekOneMonday: plan.weekOneMonday ?? monday, ownEvidenceShare: plan.ownEvidenceShare });
      }
    });
  });
}
