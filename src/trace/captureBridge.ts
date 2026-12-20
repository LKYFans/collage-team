// Talking to the Collage Capture extension from a Collage page, in the
// student's own browser (ported from collage-trace's web/lib/capture/bridge-client.ts).
// The extension's bridge runs only on the Collage address it was linked to and
// answers window messages on the "collage-capture" channel; it hands waiting
// chats only to the account that linked it. Browser-only.

import type { NormalizedConversation } from "./engine/capture/normalize";

const CHANNEL = "collage-capture";

export interface ExtensionStatus {
  version: string;
  linked: boolean;
  /** The Collage account it is linked to. */
  userId: string | null;
  email: string | null;
  lastScan: { at: string; trigger: string; counts: Record<string, number> | null; problem: string | null } | null;
  scanning: boolean;
  /** Chats it found that wait for the student to decide. */
  waitingCount: number;
  /** Of those, chats in the team's Claude Project it didn't record on its own because they look personal. */
  heldPersonal: number;
  needsCheck?: number;
  /** Waiting chats that look like they are about the team's project; null or missing when it had no project text to compare with. */
  aboutProject?: number | null;
  nextScanAt: string | null;
  settings: { auto_include_project: boolean; claude_project_id: string | null; claude_project_name: string | null };
}

/**
 * Collage Capture's guess, made in the student's browser by word matching,
 * whether a chat is about the team's project as the professor described it
 * (collage-trace web/lib/capture/project-match.ts). `terms` are project words
 * the chat uses, for "Mentions …".
 */
export interface ProjectMatch {
  about: boolean;
  terms: string[];
}

export interface WaitingChats {
  user_id: string;
  conversations: {
    conversation: NormalizedConversation;
    held_personal: boolean;
    needs_check?: { reason: string; message: string } | null;
    /** Null or missing: it had no project text to compare with, or it is an older version. */
    about_project?: ProjectMatch | null;
    found_at: string;
  }[];
  projects: { claude_project_id: string; name: string }[];
  claude_project_id: string | null;
}

export type BridgeRequest =
  | { type: "status"; payload?: undefined }
  | { type: "scan"; payload?: undefined }
  | { type: "waiting"; payload: { user_id: string } }
  | { type: "decided"; payload: { ids: string[] } };

export class ExtensionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtensionError";
  }
}

let counter = 0;

/** Send one request to the extension; rejects with ExtensionError if it is absent (timeout) or refuses. */
export function callExtension<T>(req: BridgeRequest, timeoutMs = 1200): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (typeof window === "undefined") return reject(new ExtensionError("Not in a browser."));
    const id = `${Date.now()}-${counter++}`;
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new ExtensionError("Collage Capture is not installed in this browser, or not linked to this site."));
    }, timeoutMs);
    function onMessage(event: MessageEvent) {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data as { channel?: string; direction?: string; id?: string; answer?: { ok: boolean; data?: T; error?: string } } | null;
      if (!msg || msg.channel !== CHANNEL || msg.direction !== "to-page" || msg.id !== id) return;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      if (msg.answer?.ok) resolve(msg.answer.data as T);
      else reject(new ExtensionError(msg.answer?.error ?? "Collage Capture did not answer."));
    }
    window.addEventListener("message", onMessage);
    window.postMessage({ channel: CHANNEL, direction: "to-extension", id, type: req.type, payload: req.payload }, window.location.origin);
  });
}

/** The extension's status if it is installed in this browser and linked to this site, else null. */
export async function detectExtension(): Promise<ExtensionStatus | null> {
  try {
    const s = await callExtension<ExtensionStatus>({ type: "status" });
    return s.linked ? s : null;
  } catch {
    return null;
  }
}

/**
 * The extension's "Review" link lands on /s/import, which sends the student to
 * Add chats with ?from=capture. Read once when the page first loads, before
 * the app tidies the address bar.
 */
const arrived = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("from") === "capture";
let arrivedUnused = arrived;

/** True the first time it is asked after arriving from the extension's Review link. */
export function takeArrivedFromCapture(): boolean {
  const was = arrivedUnused;
  arrivedUnused = false;
  if (was) {
    // Used: a reload shouldn't open the waiting chats again.
    const u = new URL(window.location.href);
    u.searchParams.delete("from");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  }
  return was;
}
