// The AI drafts a grader's browser starts on its own (0065). Each one sends a
// whole video to the model, so what's pinned is restraint: one request per
// team however many screens ask, a budget per ten minutes, a full stop when
// the route says the AI is off or not for this account, a queue that drafts
// one team at a time and starts nothing once the grader has left, and a video
// the route refused never sent again by the queue on its own.
// requestReview is a fake whose answers each test hands out by hand.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectAiReview } from "./video";

type Pending = { teamId: string; resolve: (r: ProjectAiReview) => void; reject: (e: unknown) => void };
let pending: Pending[];

const requestReview = vi.fn(
  (_projectId: string, teamId: string) =>
    new Promise<ProjectAiReview>((resolve, reject) => pending.push({ teamId, resolve, reject })),
);

vi.mock("./videoData", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./videoData")>()),
  requestReview,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { ReviewRefused } = await import("./videoData");
const {
  DRAFT_BUDGET,
  DRAFT_WINDOW_MS,
  canStartDraft,
  resetDraftsForTests,
  startDraft,
  useAiOn,
  useDraftQueue,
  useDraftsRunning,
} = await import("./drafts");

const P = "p1";
const review = (teamId: string): ProjectAiReview => ({
  project_id: P,
  team_id: teamId,
  video_path: `${P}/${teamId}/1-demo.mp4`,
  model: "m",
  created_at: "",
  transcript: [],
  moments: [],
  suggestions: [],
  notes: "",
});
const asked = () => requestReview.mock.calls.map((c) => c[1]);
const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
/** The answer for the oldest request still open for `teamId`. */
async function answer(teamId: string, with_: ProjectAiReview | Error) {
  const i = pending.findIndex((p) => p.teamId === teamId);
  const [p] = pending.splice(i, 1);
  if (with_ instanceof Error) p.reject(with_);
  else p.resolve(with_);
  await flush();
}

let roots: Root[];
const mount = () => {
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  return root;
};

beforeEach(() => {
  pending = [];
  roots = [];
  requestReview.mockClear();
  resetDraftsForTests();
  window.localStorage.clear();
});

afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("starting a draft", () => {
  it("asks once for a team however many times it's started, and everyone gets the same draft", async () => {
    const first = startDraft(P, "t1");
    const second = startDraft(P, "t1");
    expect(asked()).toEqual(["t1"]);
    await answer("t1", review("t1"));
    expect(await first).toEqual(review("t1"));
    expect(await second).toBe(await first);
  });

  it("asks again once the earlier draft has landed", async () => {
    void startDraft(P, "t1");
    await answer("t1", review("t1"));
    void startDraft(P, "t1");
    expect(asked()).toEqual(["t1", "t1"]);
  });

  it("is null, not an error, when the draft fails, and the next team can still go", async () => {
    const failed = startDraft(P, "t1");
    await answer("t1", new Error("The review could not be reached."));
    expect(await failed).toBeNull();
    expect(canStartDraft()).toBe(true);
  });

  it(`starts at most ${DRAFT_BUDGET} in ten minutes`, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    for (let i = 0; i < DRAFT_BUDGET; i++) void startDraft(P, `t${i}`);
    expect(asked()).toHaveLength(DRAFT_BUDGET);
    expect(canStartDraft()).toBe(false);
    expect(await startDraft(P, "one-more")).toBeNull();
    expect(asked()).toHaveLength(DRAFT_BUDGET);

    vi.setSystemTime(new Date(Date.now() + DRAFT_WINDOW_MS));
    expect(canStartDraft()).toBe(true);
    void startDraft(P, "one-more");
    expect(asked()).toHaveLength(DRAFT_BUDGET + 1);
  });

  it.each([
    [503, "AI drafts from video are not switched on for this site yet."],
    [403, "AI drafts are not switched on for your account."],
  ])("stops every draft for the rest of the page load after a %i", async (status, error) => {
    const refused = startDraft(P, "t1");
    await answer("t1", new ReviewRefused(error, status));
    expect(await refused).toBeNull();
    expect(canStartDraft()).toBe(false);
    expect(await startDraft(P, "t2")).toBeNull();
    expect(asked()).toEqual(["t1"]);
  });

  it("spends the budget after a 429, until the window has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    void startDraft(P, "t1");
    await answer("t1", new ReviewRefused("That is a lot of AI drafts in a short time.", 429));
    expect(canStartDraft()).toBe(false);
    vi.setSystemTime(new Date(Date.now() + DRAFT_WINDOW_MS));
    expect(canStartDraft()).toBe(true);
  });
});

/** Renders a hook on a page of its own and keeps what it last returned. */
function probe<T>(use: () => T): { current: T | undefined } {
  const out: { current: T | undefined } = { current: undefined };
  function Probe() {
    out.current = use();
    return null;
  }
  act(() => mount().render(createElement(Probe)));
  return out;
}

describe("which drafts are running", () => {
  it("lists a team while its draft is on its way, on its own project only", async () => {
    const mine = probe(() => useDraftsRunning(P));
    const other = probe(() => useDraftsRunning("p2"));
    expect([...(mine.current ?? [])]).toEqual([]);
    await act(async () => {
      void startDraft(P, "t1");
    });
    expect([...(mine.current ?? [])]).toEqual(["t1"]);
    expect([...(other.current ?? [])]).toEqual([]);
    await answer("t1", review("t1"));
    expect([...(mine.current ?? [])]).toEqual([]);
  });
});

describe("whether the AI is on", () => {
  const route = (respond: () => Promise<Response>) => {
    const fetch = vi.fn((_url: string, _init?: RequestInit) => respond());
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  it("asks the route once per page load, and is null until it answers", async () => {
    const fetch = route(async () => Response.json({ on: true }));
    const on = probe(() => useAiOn(true));
    expect(on.current).toBeNull();
    await flush();
    expect(on.current).toBe(true);
    probe(() => useAiOn(true));
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe("/api/project-review");
  });

  it("is off when the route says so, or can't be reached", async () => {
    route(async () => Response.json({ on: false }));
    const off = probe(() => useAiOn(true));
    await flush();
    expect(off.current).toBe(false);

    act(() => resetDraftsForTests());
    route(async () => {
      throw new TypeError("Failed to fetch");
    });
    const unreachable = probe(() => useAiOn(true));
    await flush();
    expect(unreachable.current).toBe(false);
  });

  it("never asks for a screen that doesn't need it", async () => {
    const fetch = route(async () => Response.json({ on: true }));
    const on = probe(() => useAiOn(false));
    await flush();
    expect(on.current).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("the team list's queue", () => {
  const onDrafted = vi.fn();
  /** Each team's video: "t1" is t1's first; "t1@2" is the one it replaced that with. */
  const videoOf = (id: string) => {
    const [teamId, take = "1"] = id.split("@");
    return { teamId, path: `${P}/${teamId}/${take}-demo.mp4` };
  };
  function Queue({ teamIds, enabled }: { teamIds: string[]; enabled: boolean }) {
    useDraftQueue(P, teamIds.map(videoOf), enabled, onDrafted);
    return null;
  }
  let page: Root;
  beforeEach(() => {
    onDrafted.mockClear();
    page = mount();
  });
  /** The team list, on screen with these teams needing a draft. */
  const queue = (teamIds: string[], enabled = true) =>
    act(() => page.render(createElement(Queue, { teamIds, enabled })));
  const leave = () => act(() => page.unmount());

  it("drafts its teams one at a time, in order, and says when each lands", async () => {
    await queue(["t1", "t2", "t3"]);
    expect(asked()).toEqual(["t1"]);
    // Another team hands a video in while t1 is being drafted: it waits its turn.
    await queue(["t1", "t2", "t3", "t4"]);
    expect(asked()).toEqual(["t1"]);
    await queue(["t1", "t2", "t3"]);
    await answer("t1", review("t1"));
    expect(onDrafted).toHaveBeenCalledWith("t1", review("t1"));
    expect(asked()).toEqual(["t1", "t2"]);
    await answer("t2", review("t2"));
    await answer("t3", review("t3"));
    expect(asked()).toEqual(["t1", "t2", "t3"]);
    expect(onDrafted.mock.calls.map((c) => c[0])).toEqual(["t1", "t2", "t3"]);
  });

  it("tries each team once while it's on screen, and moves past one that fails", async () => {
    await queue(["t1", "t2"]);
    await answer("t1", new Error("The review could not be reached."));
    expect(asked()).toEqual(["t1", "t2"]);
    await answer("t2", review("t2"));
    // The list still says t1 needs a draft: it isn't asked for again.
    await queue(["t1"]);
    await flush();
    expect(asked()).toEqual(["t1", "t2"]);
    expect(onDrafted.mock.calls.map((c) => c[0])).toEqual(["t2"]);

    // Opened again, it tries again.
    leave();
    page = mount();
    await queue(["t1"]);
    expect(asked()).toEqual(["t1", "t2", "t1"]);
  });

  it("never sends a video the route refused again by itself, even on a later visit, but tries the team's next video", async () => {
    await queue(["t1", "t2"]);
    await answer("t1", new ReviewRefused("That video is too long to review in one go.", 422));
    expect(asked()).toEqual(["t1", "t2"]);
    await answer("t2", review("t2"));

    // A page load later, the list still says t1 needs a draft.
    leave();
    resetDraftsForTests();
    page = mount();
    await queue(["t1"]);
    await flush();
    expect(asked()).toEqual(["t1", "t2"]);

    // Opening the team asks by hand, and that still goes.
    void startDraft(P, "t1");
    expect(asked()).toEqual(["t1", "t2", "t1"]);
    await answer("t1", new ReviewRefused("That video is too long to review in one go.", 422));

    // The team hands in a new video: that one is tried.
    await queue(["t1@2"]);
    expect(asked()).toEqual(["t1", "t2", "t1", "t1"]);
  });

  it.each([
    [401, "Your sign-in has expired."],
    [502, "That video could not be fetched just now. Try again."],
  ])("tries a video again on a later visit after a %i, which says nothing about the video", async (status, error) => {
    await queue(["t1"]);
    await answer("t1", new ReviewRefused(error, status));
    leave();
    resetDraftsForTests();
    page = mount();
    await queue(["t1"]);
    expect(asked()).toEqual(["t1", "t1"]);
  });

  it("starts nothing new once the grader leaves, though the draft on its way still lands", async () => {
    await queue(["t1", "t2"]);
    leave();
    await answer("t1", review("t1"));
    expect(onDrafted).toHaveBeenCalledWith("t1", review("t1"));
    expect(asked()).toEqual(["t1"]);
  });

  it("starts nothing while it's switched off", async () => {
    await queue(["t1", "t2"], false);
    expect(asked()).toEqual([]);
    await queue(["t1", "t2"], true);
    expect(asked()).toEqual(["t1"]);
  });

  it("stops when the route says the AI is off", async () => {
    await queue(["t1", "t2"]);
    await answer("t1", new ReviewRefused("AI drafts from video are not switched on for this site yet.", 503));
    expect(asked()).toEqual(["t1"]);
  });

  it("doesn't start a team whose draft is already on its way, and still hears when it lands", async () => {
    void startDraft(P, "t2");
    await queue(["t1", "t2", "t3"]);
    expect(asked()).toEqual(["t2", "t1"]);
    await answer("t2", review("t2"));
    expect(onDrafted).toHaveBeenCalledWith("t2", review("t2"));
    await answer("t1", review("t1"));
    expect(asked()).toEqual(["t2", "t1", "t3"]);
  });
});
