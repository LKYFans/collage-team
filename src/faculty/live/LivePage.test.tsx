// Who gets the controls that run a live session (0065): the Live questions
// switch, not the check-in one.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity, Student, TeamWithMembers } from "@/checkins/types";
import { buildLiveModel } from "@/live/model";
import type { LiveSnapshot } from "@/live/types";
import type { Capabilities, FacultyData } from "../FacultyApp";

vi.mock("@/live/figure", () => ({ Figure: () => null }));
vi.mock("@/checkins/data", () => ({
  deleteActivity: vi.fn(),
  updateActivity: vi.fn(),
  initials: (name: string) => name.slice(0, 2),
  tintFor: () => "#888",
}));
vi.mock("@/checkins/storage", () => ({ remove: vi.fn() }));
vi.mock("@/live/data", () => ({
  closeLive: vi.fn(),
  loadLive: vi.fn(),
  printOldKeys: vi.fn(),
  scoreLive: vi.fn(),
  startTeamMode: vi.fn(),
}));
vi.mock("../FacultyApp", () => ({ linkToActivity: () => "" }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { LivePage } = await import("./LivePage");

const student = (id: string, name: string) => ({ id, name, avatar_tint: null }) as unknown as Student;
const PEOPLE = [student("s1", "Ana Lee"), student("s2", "Bo Ng")];
const TEAM = { id: "t1", name: "Team Helix", members: PEOPLE } as unknown as TeamWithMembers;

const m = buildLiveModel({
  snapshot: {
    state: { activity_id: "a", phase: "individual", lock_rule: "any", show_answers: "close", grading: "both", team_started_at: null, closed_at: null, scored_at: null, updated_at: "" },
    questions: [{ id: "q1", activity_id: "a", position: 0, kind: "mc", stem: "Which?", options: ["x", "y"], unit: null, figure_path: null, created_at: "" }],
    keys: [],
    responses: [],
    votes: [],
    locks: [],
    attempts: [],
    teamSetup: true,
    leaderVotes: [],
    setups: [],
    absences: [],
    roster: [],
    explanations: [],
  } as LiveSnapshot,
  students: PEOPLE,
  teams: [TEAM],
  now: 0,
});

const activity = {
  id: "a",
  course_id: "c1",
  title: "Forces",
  type: "live",
  week: 1,
  opens_at: null,
  due_at: null,
  individual_due_at: null,
  points_total: 10,
  source_text: null,
} as unknown as Activity;

// A TF who can't grade or author: only the run switches differ.
const tf = (over: Partial<Capabilities>): FacultyData =>
  ({
    can: {
      isOwner: false,
      author: false,
      grade: false,
      rubric: false,
      release: false,
      runCheckIns: false,
      runLive: false,
      manageRoster: false,
      manageTFs: false,
      ...over,
    },
  }) as unknown as FacultyData;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function mount(data: FacultyData) {
  act(() =>
    root.render(
      <LivePage
        data={data}
        activity={activity}
        m={m}
        justPublished={false}
        onDismissPublished={() => {}}
        onBack={() => {}}
        onEdit={() => {}}
        onEditDetails={() => {}}
        reload={async () => {}}
        onChanged={() => {}}
        onError={() => {}}
      />,
    ),
  );
  // The Team half is where a session runs.
  const teamHalf = [...host.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith("Team"));
  act(() => teamHalf!.click());
}

const startButton = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Start team mode"));

describe("running a live session", () => {
  it("is offered to a TF with the Live questions switch", () => {
    mount(tf({ runLive: true }));
    expect(startButton()).toBeDefined();
  });

  it("isn't offered to a TF with only the check-in switch", () => {
    mount(tf({ runCheckIns: true }));
    expect(startButton()).toBeUndefined();
  });
});
