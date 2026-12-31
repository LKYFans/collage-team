import { describe, expect, it } from "vitest";
import { AT_LIST, projectSearch, readProjectWhere } from "./where";

describe("where the Projects tab is, on the URL", () => {
  it("reads every level", () => {
    expect(readProjectWhere("?s=projects")).toEqual(AT_LIST);
    expect(readProjectWhere("?s=projects&proj=p1")).toEqual({ ...AT_LIST, project: "p1" });
    expect(readProjectWhere("?s=projects&proj=p1&team=t1")).toEqual({ ...AT_LIST, project: "p1", team: "t1" });
    expect(readProjectWhere("?s=projects&proj=p1&team=t1&slot=2")).toEqual({ ...AT_LIST, project: "p1", team: "t1", slot: 2 });
    expect(readProjectWhere("?s=projects&edit=new")).toEqual({ ...AT_LIST, edit: "new" });
    expect(readProjectWhere("?s=projects&proj=p1&edit=edit")).toEqual({ ...AT_LIST, project: "p1", edit: "edit" });
  });

  it("ignores what can't be meant", () => {
    // A team with no project, a slot with no team, a slot that isn't one.
    expect(readProjectWhere("?team=t1&slot=2")).toEqual(AT_LIST);
    expect(readProjectWhere("?proj=p1&slot=2")).toEqual({ ...AT_LIST, project: "p1" });
    expect(readProjectWhere("?proj=p1&team=t1&slot=0")).toEqual({ ...AT_LIST, project: "p1", team: "t1" });
    expect(readProjectWhere("?proj=p1&team=t1&slot=x")).toEqual({ ...AT_LIST, project: "p1", team: "t1" });
    // Editing an existing project needs one, and so does its rubric.
    expect(readProjectWhere("?edit=edit")).toEqual(AT_LIST);
    expect(readProjectWhere("?edit=rubric")).toEqual(AT_LIST);
    expect(readProjectWhere("?proj=p1&edit=sheet")).toEqual({ ...AT_LIST, project: "p1" });
  });

  it("opens a project's Rubric page, and comes back to it on a reload", () => {
    const at = { ...AT_LIST, project: "p1", edit: "rubric" as const };
    expect(projectSearch("?s=projects", at)).toBe("?s=projects&proj=p1&edit=rubric");
    expect(readProjectWhere(projectSearch("?s=projects", at))).toEqual(at);
    // Nothing deeper rides along with it.
    expect(readProjectWhere("?proj=p1&team=t1&slot=2&edit=rubric&board=1")).toEqual(at);
  });

  it("writes its own keys and leaves everyone else's", () => {
    const at = { ...AT_LIST, project: "p1", team: "t1", slot: 2 };
    expect(projectSearch("?s=projects&c=c1&join=ABC", at)).toBe(
      "?s=projects&c=c1&join=ABC&proj=p1&team=t1&slot=2",
    );
    expect(projectSearch("?s=projects&proj=p1&team=t1&slot=2", AT_LIST)).toBe("?s=projects");
    expect(projectSearch("", { ...AT_LIST, edit: "new" })).toBe("?edit=new");
  });

  it("keeps the leaderboard open across a reload, and only on the project's own page", () => {
    expect(readProjectWhere("?proj=p1&board=1")).toEqual({ ...AT_LIST, project: "p1", board: true });
    expect(readProjectWhere("?board=1")).toEqual(AT_LIST);
    expect(readProjectWhere("?proj=p1&team=t1&board=1")).toEqual({ ...AT_LIST, project: "p1", team: "t1" });
    expect(readProjectWhere("?proj=p1&edit=edit&board=1")).toEqual({ ...AT_LIST, project: "p1", edit: "edit" });
    expect(projectSearch("?s=projects", { ...AT_LIST, project: "p1", board: true })).toBe("?s=projects&proj=p1&board=1");
    // Going to a team leaves the board behind.
    expect(projectSearch("?proj=p1&board=1", { ...AT_LIST, project: "p1", team: "t1" })).toBe("?proj=p1&team=t1");
  });

  it("keeps whose ledger is open across a reload", () => {
    const on = { ...AT_LIST, project: "p1" };
    for (const [ledger, param] of [
      ["first", "1"],
      [{ team: "t1" }, "team%3At1"],
      [{ student: "s1" }, "student%3As1"],
      [{ student: "s1", session: "v1" }, "student%3As1%3Av1"],
    ] as const) {
      const search = projectSearch("?s=projects", { ...on, ledger });
      expect(search).toBe(`?s=projects&proj=p1&ledger=${param}`);
      expect(readProjectWhere(search)).toEqual({ ...on, ledger });
    }
    // Of a project that was deleted there is nothing else to open.
    const gone = { ...on, ledger: { student: "s1" }, deleted: true };
    expect(readProjectWhere(projectSearch("", gone))).toEqual(gone);
    expect(readProjectWhere("?proj=p1&team=t1&deleted=1")).toEqual({ ...on, ledger: "first", deleted: true });
    expect(projectSearch("?proj=p1&ledger=1&deleted=1", AT_LIST)).toBe("");
    // It is a page of its own, and needs a project.
    expect(readProjectWhere("?proj=p1&team=t1&slot=2&ledger=1")).toEqual({ ...on, ledger: "first" });
    expect(readProjectWhere("?ledger=1")).toEqual(AT_LIST);
    expect(projectSearch("?proj=p1&ledger=1", { ...on, team: "t1" })).toBe("?proj=p1&team=t1");
  });
});
