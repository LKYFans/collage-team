// A video activity's row on a student's Assignments list (0066): "Video",
// a Team badge, its due date, and where the team's hand-in stands, in words,
// until a released grade takes its place. A grade the instructor hid again
// (needs_review) is never shown. The list asks for every video's state in one
// read per table, and a list with no video asks nothing new.
//
// The tables are mocked, not the list: listAssignments runs as it does in the
// app, and the rows are the real ones. RLS is modelled by what each table
// holds: project_videos holds only the student's own team's video.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Rows each table answers with. Filters are not modelled; each test sets only what it reads. */
let tables: Record<string, unknown[]> = {};
/** Tables whose read fails, as a dropped connection would. */
let failing = new Set<string>();
/** selectAll pages until a page comes back empty; answer each table's first page only. */
let paged = new Set<string>();
/** Every table read, in order. */
let reads: string[] = [];

function client() {
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) },
    from(table: string) {
      reads.push(table);
      const answer = () =>
        failing.has(table)
          ? { data: null, error: { message: "network down", code: "" } }
          : { data: tables[table] ?? [], error: null };
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        range: async () => {
          if (paged.has(table)) return { data: [], error: null };
          paged.add(table);
          return answer();
        },
        then: <T,>(resolve: (v: ReturnType<typeof answer>) => T) => Promise.resolve(answer()).then(resolve),
      };
      return chain;
    },
  };
}

vi.mock("@/lib/supabaseClient", () => ({
  requireSupabase: () => client(),
  isSupabaseConfigured: true,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { listAssignments } = await import("@/checkins/studentData");
const { Assignments } = await import("./Assignments");

const me = { id: "s1", course_id: "c1", name: "Ada", user_id: "u1", position: 1, email: null, avatar_tint: null, created_at: "" };
const course = { id: "c1", name: "AP 50", current_team_set_id: "set1" };
const team = { id: "t1", team_set_id: "set1", name: "Team 1", position: 0, created_at: "" };
const enrolment = { student: me, course, team, teammates: [] } as never;

const FUTURE = "2099-05-01T12:00:00Z";
const PAST = "2020-05-01T12:00:00Z";

const video = (id: string, title: string, due_at: string | null = FUTURE) => ({
  id,
  course_id: "c1",
  week: 5,
  title,
  type: "video",
  stage: 1,
  position: 0,
  opens_at: null,
  due_at,
  individual_due_at: null,
  team_due_at: null,
  dates_label: null,
  files: [],
});
/** The video's gradebook column, which release_video makes. */
const column = { id: "ci-v1", activity_id: "v1", kind: "individual", scale: "points", max_points: 15, position: 0 };
const grade = (status: string) => ({
  id: "r-v1",
  check_in_id: "ci-v1",
  subject_type: "student",
  student_id: "s1",
  status,
  score: 13,
  is_ci: false,
  ci_met: true,
  updated_at: "2026-12-01T10:00:00Z",
});

let host: HTMLDivElement;
let root: Root;

async function showList() {
  const list = await listAssignments(enrolment);
  await act(async () => {
    root.render(
      <Assignments
        enrolment={enrolment}
        assignments={list}
        selId={null}
        tab="indiv"
        onSelect={() => undefined}
        onBack={() => undefined}
        onTabChange={() => undefined}
        onOpenWork={() => undefined}
        onOpenSubmit={() => undefined}
        onOpenResources={() => undefined}
      />,
    );
  });
}

const row = (title: string) =>
  [...host.querySelectorAll(".sv-row")].find((r) => r.querySelector(".sv-rowtitle")?.textContent === title) as HTMLElement;
const part = (r: HTMLElement, cls: string) => r.querySelector(cls)?.textContent ?? "";
const tab = (label: string) =>
  [...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.startsWith(label))?.textContent ?? "";

beforeEach(() => {
  paged = new Set();
  failing = new Set();
  reads = [];
  tables = {
    activities: [video("v1", "Bridge demo")],
    projects: [{ id: "p1", activity_id: "v1", released_at: null }],
    project_videos: [],
    check_ins: [],
    check_in_results: [],
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("a video activity on a student's Assignments list", () => {
  it("reads Video, Team and its due date, and asks the team to hand its video in", async () => {
    await showList();
    const r = row("Bridge demo");
    expect(part(r, ".sv-rowtype")).toBe("Video");
    expect(part(r, ".sv-rowscope")).toBe("Team");
    expect(part(r, ".sv-rowdue")).toMatch(/^Due \w{3} May 1, \d/);
    expect(part(r, ".sv-rowstatus")).toBe("Hand in your team's video");
    expect(part(r, ".sv-rowgrade")).toBe("—");
    expect(tab("To do")).toBe("To do · 1");
  });

  it("says Handed in once the team has a video", async () => {
    tables.project_videos = [{ project_id: "p1" }];
    await showList();
    const r = row("Bridge demo");
    expect(part(r, ".sv-rowstatus")).toBe("Handed in");
    expect(part(r, ".sv-rowgrade")).toBe("—");
    expect(tab("To do")).toBe("To do · 0");
    expect(tab("Submitted")).toBe("Submitted · 1");
  });

  it("shows the grade once results are released", async () => {
    tables.projects = [{ id: "p1", activity_id: "v1", released_at: "2026-12-01T10:00:00Z" }];
    tables.project_videos = [{ project_id: "p1" }];
    tables.check_ins = [column];
    tables.check_in_results = [grade("scored")];
    await showList();
    const r = row("Bridge demo");
    expect(part(r, ".sv-rowstatus")).toBe("Graded");
    expect(part(r, ".sv-rowgrade")).toBe("13 / 15");
  });

  it("never shows a grade the instructor has hidden again", async () => {
    tables.project_videos = [{ project_id: "p1" }];
    tables.check_ins = [column];
    tables.check_in_results = [grade("needs_review")];
    await showList();
    const r = row("Bridge demo");
    expect(part(r, ".sv-rowstatus")).toBe("Handed in");
    expect(part(r, ".sv-rowgrade")).toBe("—");
    expect(r.textContent).not.toContain("13");
    expect(r.textContent).not.toContain("Graded");
  });

  it("still asks for the video once it's overdue, as a warning badge", async () => {
    tables.activities = [video("v1", "Bridge demo", PAST)];
    await showList();
    const status = row("Bridge demo").querySelector(".sv-rowstatus") as HTMLElement;
    expect(status.textContent).toBe("Hand in your team's video");
    expect(status.className).toContain("warning");
    expect(tab("To do")).toBe("To do · 1");
  });

  it("says no video was handed in once results are out without one", async () => {
    tables.projects = [{ id: "p1", activity_id: "v1", released_at: "2026-12-01T10:00:00Z" }];
    await showList();
    expect(part(row("Bridge demo"), ".sv-rowstatus")).toBe("No video handed in");
  });

  it("reads every video on the list in one read of each table", async () => {
    tables.activities = [video("v1", "Bridge demo"), video("v2", "Pitch"), video("v3", "Teardown")];
    tables.projects = [
      { id: "p1", activity_id: "v1", released_at: null },
      { id: "p2", activity_id: "v2", released_at: null },
      { id: "p3", activity_id: "v3", released_at: null },
    ];
    tables.project_videos = [{ project_id: "p2" }];
    await showList();
    expect(reads.filter((t) => t === "projects")).toHaveLength(1);
    expect(reads.filter((t) => t === "project_videos")).toHaveLength(1);
    expect(part(row("Bridge demo"), ".sv-rowstatus")).toBe("Hand in your team's video");
    expect(part(row("Pitch"), ".sv-rowstatus")).toBe("Handed in");
    expect(part(row("Teardown"), ".sv-rowstatus")).toBe("Hand in your team's video");
  });

  it("keeps the list when the video read fails", async () => {
    failing = new Set(["projects"]);
    await showList();
    expect(part(row("Bridge demo"), ".sv-rowstatus")).toBe("Hand in your team's video");
  });
});

describe("a list with no video on it", () => {
  it("shows its rows as before and reads nothing about videos", async () => {
    tables = {
      activities: [{ ...video("ch1", "Week 5 challenge"), type: "challenge" }],
      check_ins: [{ id: "ci-ch", activity_id: "ch1", kind: "individual", scale: "points", max_points: 10, position: 0 }],
      check_in_results: [
        { id: "r-ch", check_in_id: "ci-ch", subject_type: "student", student_id: "s1", status: "submitted", is_ci: false },
      ],
    };
    await showList();
    const r = row("Week 5 challenge");
    expect(part(r, ".sv-rowtype")).toBe("Challenge");
    expect(part(r, ".sv-rowscope")).toBe("Individual + team");
    expect(part(r, ".sv-rowstatus")).toBe("Turned in");
    expect(reads).not.toContain("projects");
    expect(reads).not.toContain("project_videos");
  });
});
