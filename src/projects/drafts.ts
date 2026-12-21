"use client";

// The AI drafts this browser has asked for, and whether the site has the AI
// switched on at all (0065). Module state: one owner per page load, shared by
// every screen that starts a draft or shows one running.
//
// A team's own upload sets its draft going where the site has a service key
// (draftOnUpload in videoData.ts). This is the other way, and the net under
// it: from a grader's browser, with the grader's sign-in, the team list drafts
// the teams still waiting on one, one at a time, and opening a team drafts
// that one. Each draft sends a whole video to the model, so this keeps well under
// the route's own limit (40 per 10 minutes), never asks twice for a draft
// already on its way, and stops for the rest of the page load once the route
// says the AI is off or this account may not use it. A failed draft is not the
// grader's problem: they grade without one.
//
// A video the route refused to draft (REFUSALS) is remembered in this
// browser, so the team list never sends that same video again by itself. A
// new video from the team is a new path, and is tried.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ProjectAiReview } from "./video";
import { ReviewRefused, requestReview } from "./videoData";

/** At most this many drafts started in any WINDOW_MS. Half the route's limit, so a second tab has room. */
export const DRAFT_BUDGET = 20;
export const DRAFT_WINDOW_MS = 10 * 60_000;

/** Statuses that mean no draft will work this page load: the AI is off (503), or not for this account (403). */
const STOPS = new Set([503, 403]);
/**
 * Statuses that say this video can't be drafted, however often it is asked:
 * not found (404), too big (413), not a video (415), too long or nothing to
 * draft (422). Not 401, 403, 409 or 429: those are about who is asking, the
 * rubric or the pace, and pass.
 */
const REFUSALS = new Set([404, 413, 415, 422]);

/** One team's video as the queue sees it. */
export interface QueuedVideo {
  teamId: string;
  path: string;
}

/** Where this browser keeps one project's refused videos: team id → the path refused. */
const refusedKey = (projectId: string) => `pj.draftRefused.${projectId}`;

function refusedOn(projectId: string): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(refusedKey(projectId)) ?? "{}");
    return typeof kept === "object" && kept !== null ? (kept as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Whether the route has refused to draft this very video, as far as this browser knows. */
export function wasRefused(projectId: string, { teamId, path }: QueuedVideo): boolean {
  return refusedOn(projectId)[teamId] === path;
}

function rememberRefused(projectId: string, { teamId, path }: QueuedVideo): void {
  try {
    window.localStorage.setItem(refusedKey(projectId), JSON.stringify({ ...refusedOn(projectId), [teamId]: path }));
  } catch {
    // Storage off or full: the queue tries this video again next visit.
  }
}

let started: number[] = [];
let stopped = false;
/** Drafts on their way, by project then team. */
const inFlight = new Map<string, Map<string, Promise<ProjectAiReview | null>>>();
/** What useDraftsRunning hands out: a new set only when that project's drafts change. */
const running = new Map<string, ReadonlySet<string>>();
const NONE: ReadonlySet<string> = new Set();
let aiOn: boolean | null = null;
let askedAiOn = false;

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

function setRunning(projectId: string, teamId: string, on: boolean) {
  const ids = new Set(running.get(projectId) ?? NONE);
  if (on) ids.add(teamId);
  else ids.delete(teamId);
  running.set(projectId, ids);
  changed();
}

/** Whether another draft may start now: under DRAFT_BUDGET started in the last DRAFT_WINDOW_MS, and not stopped. */
export function canStartDraft(now = Date.now()): boolean {
  started = started.filter((t) => now - t < DRAFT_WINDOW_MS);
  return !stopped && started.length < DRAFT_BUDGET;
}

/**
 * Starts the draft for one team, or joins it if this browser already has it
 * on its way. Never throws, and never aborts the request: the route keeps
 * going and saves the draft whoever is still watching. Resolves to the draft,
 * or null when it failed, was refused or the budget is spent. A 503 or 403
 * stops every further draft this page load; a 429 spends the budget. Given the
 * video's path, a refusal of that video is remembered (REFUSALS).
 */
export function startDraft(projectId: string, teamId: string, path?: string): Promise<ProjectAiReview | null> {
  const project = inFlight.get(projectId) ?? new Map<string, Promise<ProjectAiReview | null>>();
  const joined = project.get(teamId);
  if (joined) return joined;
  if (!canStartDraft()) return Promise.resolve(null);

  started.push(Date.now());
  const draft = requestReview(projectId, teamId)
    .catch((e: unknown) => {
      if (e instanceof ReviewRefused && STOPS.has(e.status)) stopped = true;
      if (e instanceof ReviewRefused && REFUSALS.has(e.status) && path) rememberRefused(projectId, { teamId, path });
      if (e instanceof ReviewRefused && e.status === 429) {
        started = Array.from({ length: DRAFT_BUDGET }, () => Date.now());
      }
      return null;
    })
    .finally(() => {
      project.delete(teamId);
      setRunning(projectId, teamId, false);
    });
  project.set(teamId, draft);
  inFlight.set(projectId, project);
  setRunning(projectId, teamId, true);
  return draft;
}

/** Team ids with a draft on its way from this browser, on one project. */
export function useDraftsRunning(projectId: string): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => running.get(projectId) ?? NONE,
    () => NONE,
  );
}

function askAiOn() {
  if (askedAiOn) return;
  askedAiOn = true;
  fetch("/api/project-review", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then(
      (body: unknown) => {
        aiOn = (body as { on?: unknown } | null)?.on === true;
      },
      () => {
        aiOn = false;
      },
    )
    .finally(changed);
}

/**
 * Whether the AI first pass is switched on for this site: asked of
 * GET /api/project-review once per page load. Null while asking, false on any
 * failure. Not enabled: never asks, and is false.
 */
export function useAiOn(enabled: boolean): boolean | null {
  useEffect(() => {
    if (enabled) askAiOn();
  }, [enabled]);
  const on = useSyncExternalStore(
    subscribe,
    () => aiOn,
    () => null,
  );
  return enabled ? on : false;
}

/**
 * The team list's queue: while mounted and enabled, drafts `videos` in order,
 * one at a time, each at most once per mount and never one this browser was
 * refused (wasRefused). A team whose draft is already on its way from this
 * browser isn't started again, but its draft still counts when it lands.
 * Starts nothing new once unmounted, disabled, out of budget or stopped; a
 * draft already on its way finishes, and onDrafted still hears it.
 */
export function useDraftQueue(
  projectId: string,
  videos: QueuedVideo[],
  enabled: boolean,
  onDrafted: (teamId: string, review: ProjectAiReview) => void,
): void {
  const tried = useRef(new Set<string>());
  const busy = useRef(false);
  const mounted = useRef(true);
  const heard = useRef(onDrafted);
  heard.current = onDrafted;
  const [turn, setTurn] = useState(0);
  const waiting = videos.map((v) => `${v.teamId}\t${v.path}`).join("\n");

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled || !mounted.current) return;
    const queued = (waiting ? waiting.split("\n") : [])
      .map((line): QueuedVideo => {
        const [teamId, path] = line.split("\t");
        return { teamId, path };
      })
      .filter((v) => !wasRefused(projectId, v));
    const key = (v: QueuedVideo) => `${projectId}\n${v.teamId}\n${v.path}`;
    const land = (teamId: string) => (review: ProjectAiReview | null) => {
      if (review) heard.current(teamId, review);
    };
    const already = running.get(projectId) ?? NONE;
    for (const v of queued) {
      if (already.has(v.teamId) && !tried.current.has(key(v))) {
        tried.current.add(key(v));
        void startDraft(projectId, v.teamId, v.path).then(land(v.teamId));
      }
    }
    if (busy.current || !canStartDraft()) return;
    const next = queued.find((v) => !tried.current.has(key(v)));
    if (!next) return;
    tried.current.add(key(next));
    busy.current = true;
    void startDraft(projectId, next.teamId, next.path).then((review) => {
      busy.current = false;
      land(next.teamId)(review);
      if (mounted.current) setTurn((n) => n + 1);
    });
  }, [projectId, waiting, enabled, turn]);
}

/** Forget everything above, as a fresh page load would. Tests only. */
export function resetDraftsForTests(): void {
  started = [];
  stopped = false;
  inFlight.clear();
  running.clear();
  aiOn = null;
  askedAiOn = false;
  changed();
}
