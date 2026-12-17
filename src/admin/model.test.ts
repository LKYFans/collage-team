// The admin page's rules: picking buckets with what they need, what a switch
// would leave unusable, rules that need rules, and the class list's search.

import { describe, expect, it } from "vitest";
import { BUCKETS } from "@/buckets/registry";
import { RULES } from "@/classRules/registry";
import {
  addedFor,
  BUCKET_GROUPS,
  dependents,
  filterClasses,
  itemLabel,
  looksLikeAiEntry,
  looksLikeEmail,
  missingNeeds,
  PLANNED,
  ruleCounts,
  ruleDependents,
  rulesBySet,
  termsOf,
  withNeeds,
  type AdminClass,
} from "./model";

const cls = (over: Partial<AdminClass>): AdminClass => ({
  id: "c",
  name: "Class",
  code: null,
  term: null,
  created_at: "",
  instructor_email: null,
  instructor_name: null,
  waiting_for_instructor: false,
  students: 0,
  tfs: 0,
  buckets: [],
  rules: [],
  student_code: null,
  ...over,
});

describe("picking buckets", () => {
  it("adds what a bucket needs, and what that needs", () => {
    expect([...withNeeds(["projects"])].sort()).toEqual(["projects", "teams"]);
    expect([...withNeeds(["live_discussion"])].sort()).toEqual(["assignments", "live_discussion", "teams"]);
    expect([...withNeeds([])]).toEqual([]);
  });

  it("says which bucket each added one is for, and not the ones picked", () => {
    expect([...addedFor(new Set(["projects"]))]).toEqual([["teams", "projects"]]);
    expect([...addedFor(new Set(["projects", "teams"]))]).toEqual([]);
    expect(Object.fromEntries(addedFor(new Set(["live_discussion"])))).toEqual({
      teams: "live_discussion",
      assignments: "live_discussion",
    });
  });

  it("knows which buckets that are on need one", () => {
    expect(dependents("teams", new Set(["teams", "projects", "peer_eval"])).sort()).toEqual(["peer_eval", "projects"]);
    expect(dependents("teams", new Set(["teams"]))).toEqual([]);
    expect(dependents("assignments", new Set(["assignments", "teams", "live_discussion"]))).toEqual(["live_discussion"]);
  });

  it("groups every built bucket exactly once", () => {
    const grouped = BUCKET_GROUPS.flatMap((g) => g.ids);
    expect([...grouped].sort()).toEqual(BUCKETS.map((b) => b.id).sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it("shows planned buckets in those groups, never with a built bucket's id", () => {
    const groups = new Set(BUCKET_GROUPS.map((g) => g.label));
    for (const p of PLANNED) {
      expect(groups.has(p.group)).toBe(true);
      expect(BUCKETS.some((b) => b.id === p.id)).toBe(false);
    }
  });
});

describe("class rules on the admin page", () => {
  it("lists every rule once, AP 50's first", () => {
    const sets = rulesBySet();
    expect(sets.map((s) => s.set)).toEqual(["ap50", "common"]);
    expect(sets.flatMap((s) => s.rules.map((r) => r.id)).sort()).toEqual(RULES.map((r) => r.id).sort());
  });

  it("won't switch a rule on without the rules it needs", () => {
    expect(missingNeeds("ap50.amplify_elsewhere", new Set())).toEqual(["ap50.activity_kinds"]);
    expect(missingNeeds("ap50.amplify_elsewhere", new Set(["ap50.activity_kinds"]))).toEqual([]);
    expect(missingNeeds("common.handins_close", new Set())).toEqual([]);
  });

  it("won't switch a rule off while a rule that's on needs it", () => {
    expect(ruleDependents("ap50.activity_kinds", new Set(["ap50.activity_kinds", "ap50.amplify_elsewhere"]))).toContain(
      "ap50.amplify_elsewhere",
    );
    expect(ruleDependents("ap50.activity_kinds", new Set(["ap50.activity_kinds"]))).toEqual([]);
  });

  it("counts a class's rules by set", () => {
    expect(ruleCounts(RULES.map((r) => r.id))).toEqual(["AP 50 · 7", "Common · 1"]);
    expect(ruleCounts(["common.handins_close"])).toEqual(["Common · 1"]);
    expect(ruleCounts([])).toEqual([]);
  });

  it("names a change by its label, or its id when the code doesn't know it", () => {
    expect(itemLabel("bucket", "projects")).toBe("Project grading");
    expect(itemLabel("rule", "common.handins_close")).toBe(RULES.find((r) => r.id === "common.handins_close")!.label);
    expect(itemLabel("bucket", "someday")).toBe("someday");
  });
});

describe("the class list", () => {
  const list = [
    cls({ id: "a", name: "Applied Physics 50", code: "AP50A", term: "Fall 2026", instructor_name: "Kelly Miller" }),
    cls({ id: "b", name: "Biology", term: "Spring 2027", instructor_email: "mark@college.edu" }),
    cls({ id: "c", name: "Chemistry", term: "Spring 2027" }),
  ];

  it("searches name, code and instructor, ignoring case", () => {
    expect(filterClasses(list, "ap50a", null).map((c) => c.id)).toEqual(["a"]);
    expect(filterClasses(list, "KELLY", null).map((c) => c.id)).toEqual(["a"]);
    expect(filterClasses(list, "mark@", null).map((c) => c.id)).toEqual(["b"]);
    expect(filterClasses(list, "  ", null)).toHaveLength(3);
  });

  it("narrows to a term", () => {
    expect(filterClasses(list, "", "Spring 2027").map((c) => c.id)).toEqual(["b", "c"]);
    expect(filterClasses(list, "bio", "Spring 2027").map((c) => c.id)).toEqual(["b"]);
    expect(termsOf(list)).toEqual(["Spring 2027", "Fall 2026"]);
  });
});

describe("what the forms accept", () => {
  it("an email", () => {
    expect(looksLikeEmail(" a@b.edu ")).toBe(true);
    expect(looksLikeEmail("a@b")).toBe(false);
    expect(looksLikeEmail("not an email")).toBe(false);
  });

  it("an AI list entry: an address or a domain", () => {
    expect(looksLikeAiEntry("Name@School.edu")).toBe(true);
    expect(looksLikeAiEntry("@school.edu")).toBe(true);
    expect(looksLikeAiEntry("@school")).toBe(false);
    expect(looksLikeAiEntry("school.edu")).toBe(false);
  });
});
