// Where you are inside the Progress tab, on the URL beside FacultyApp's own
// ?s=progress: which team, which of its two views, and which chat. A link to
// one chat can be sent to the TF who should read it.
//
// The keys are prefixed because the Projects tab already owns `team`, and
// FacultyApp drops each tab's keys on every other screen.

export type ProgressView = "progress" | "chats" | "board";

export interface ProgressWhere {
  team: string | null;
  view: ProgressView;
  /** The open chat, on the Chats view. */
  chat: string | null;
  /** The course plan, instead of the teams (no team open). */
  plan?: true;
  /** On the Idea board view: whose steps the replay walks through (a roster id). */
  who?: string;
}

export const PROGRESS_PARAMS = ["pteam", "pview", "pchat", "pplan", "pwho"] as const;

export const AT_COURSE: ProgressWhere = { team: null, view: "progress", chat: null };

export function readProgressWhere(search: string): ProgressWhere {
  const q = new URLSearchParams(search);
  const team = q.get("pteam") || null;
  const asked = q.get("pview");
  const view: ProgressView = team && (asked === "chats" || asked === "board") ? asked : "progress";
  const chat = view === "chats" ? q.get("pchat") || null : null;
  const who = view === "board" ? q.get("pwho") || null : null;
  return { team, view, chat, ...(!team && q.get("pplan") === "1" ? { plan: true as const } : {}), ...(who ? { who } : {}) };
}

/** The query string for `w`, keeping every key this tab doesn't own. */
export function progressSearch(search: string, w: ProgressWhere): string {
  const q = new URLSearchParams(search);
  for (const k of PROGRESS_PARAMS) q.delete(k);
  if (w.team) {
    q.set("pteam", w.team);
    if (w.view === "chats") {
      q.set("pview", "chats");
      if (w.chat) q.set("pchat", w.chat);
    } else if (w.view === "board") {
      q.set("pview", "board");
      if (w.who) q.set("pwho", w.who);
    }
  } else if (w.plan) {
    q.set("pplan", "1");
  }
  const qs = q.toString();
  return qs ? `?${qs}` : "";
}

export function writeProgressWhere(w: ProgressWhere, mode: "push" | "replace"): void {
  const url = window.location.pathname + progressSearch(window.location.search, w) + window.location.hash;
  const state: unknown = window.history.state;
  if (mode === "push") window.history.pushState(state, "", url);
  else window.history.replaceState(state, "", url);
}
