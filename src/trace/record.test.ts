import { describe, expect, it } from "vitest";
import { fixtureStore } from "./fixture";
import { createFixtureTraceData } from "./fixtureAdapter";
import { createFixtureCoursePlanning, createFixtureRecord } from "./fixtureRecord";
import { RecordError, cleanMilestone, cleanSource, cleanTerm, planOrder } from "./record";
import { runTraceRecordContract } from "./testing/recordContract";

runTraceRecordContract("fixture", {
  courseId: "mg486",
  teamId: "alpha",
  otherTeamId: "beta",
  world() {
    const store = fixtureStore();
    const student = (personId: string) => ({ role: "student" as const, personId });
    const staff = (personId: string) => ({ role: "staff" as const, personId });
    store.staff.push(
      { id: "tf1", name: "Dan (TF)", initials: "DT", courseIds: ["mg486"] },
      { id: "other-prof", name: "Another instructor", initials: "AI", courseIds: ["other"], ownerOf: ["other"] },
    );
    return {
      record: createFixtureRecord(student("ba"), { store }),
      student: createFixtureTraceData(student("ba"), { store }),
      teammateRecord: createFixtureRecord(student("ml"), { store }),
      teammate: createFixtureTraceData(student("ml"), { store }),
      otherRecord: createFixtureRecord(student("jt"), { store }),
      other: createFixtureTraceData(student("jt"), { store }),
      staff: createFixtureTraceData(staff("staff1"), { store }),
      planning: createFixtureCoursePlanning(staff("staff1"), { store }),
      staffRecord: createFixtureRecord(staff("staff1"), { store }),
      tfPlanning: createFixtureCoursePlanning(staff("tf1"), { store }),
      outsiderPlanning: createFixtureCoursePlanning(staff("other-prof"), { store }),
      studentPlanning: createFixtureCoursePlanning(student("ba"), { store }),
    };
  },
});

describe("the record's shared rules", () => {
  it("cleans a source: trimmed, empty parts left out, a fingerprint lowercased, chats once each", () => {
    expect(cleanSource({ kind: "evidence", recorded: " Interview ", doi: " ", file: { name: " notes.pdf ", sha256: "A".repeat(64) }, chatIds: ["c1", "c1"] })).toEqual({
      kind: "evidence", recorded: "Interview", chatIds: ["c1"], file: { name: "notes.pdf", sha256: "a".repeat(64) },
    });
    expect(() => cleanSource({ kind: "evidence", recorded: "Survey", file: { name: "s.csv", sha256: "abc" } })).toThrow(RecordError);
  });

  it("week 1 is a real Monday, the share is 0 to 1", () => {
    expect(cleanTerm({ weekOneMonday: "2027-01-11", ownEvidenceShare: 0.25 })).toEqual({ weekOneMonday: "2027-01-11", ownEvidenceShare: 0.25 });
    expect(() => cleanTerm({ weekOneMonday: "2027-01-12", ownEvidenceShare: null })).toThrow(/Monday/);
    expect(() => cleanTerm({ weekOneMonday: "2027-02-30", ownEvidenceShare: null })).toThrow(/date/);
    expect(() => cleanTerm({ weekOneMonday: "2027-01-11", ownEvidenceShare: -0.1 })).toThrow(/between/);
  });

  it("a milestone needs a title; its deadline is stored as UTC", () => {
    expect(cleanMilestone({ deliverable: "claim", title: " Claim ", due: "2027-01-25T23:59:00+01:00" })).toEqual({
      deliverable: "claim", title: "Claim", asks: "", due: "2027-01-25T22:59:00Z",
    });
    expect(() => cleanMilestone({ deliverable: "claim", title: " ", due: null })).toThrow(/title/);
  });

  it("a plan lists milestones by deadline, those without one last", () => {
    const ms = [{ id: "c", due: null }, { id: "b", due: "2027-02-01T00:00:00Z" }, { id: "a", due: "2027-01-01T00:00:00Z" }, { id: "d", due: null }];
    expect(planOrder(ms).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
  });
});
