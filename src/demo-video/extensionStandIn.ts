// The demo video's Collage Capture: a stand-in for the Chrome extension
// (collage-trace's extension/), so the video can show it without Chrome
// extensions, claude.ai or a database. It answers the two ways the real one is
// talked to:
//   - its own panel (panel.html), whose chrome.runtime.sendMessage calls the
//     recorder routes here (scripts/demo-video/panel-stub.js);
//   - Collage's pages, on the window's "collage-capture" message channel, as
//     the extension's bridge does (src/trace/captureBridge.ts is the other end).
// It holds the chats a scan finds until Collage says they're decided.

import { CHAT_PROJECT_ID, CHAT_PROJECT_NAME } from "./claudeChats";
import { STUDENT_ACCOUNT, STUDENT_EMAIL, STUDENT_ID } from "./course";
import { scanned, waitingConversations } from "./traceStore";
import type { CaptureLink, CaptureLinkStatus, ExtensionStatus, NormalizedConversation, WaitingChats } from "@/trace";

const CHANNEL = "collage-capture";
const SCAN_MS = 2600;
const HOUR = 3_600_000;

type Counts = Record<string, number>;
interface LastScan {
  at: string;
  trigger: string;
  counts: Counts | null;
  problem: string | null;
}

/** The panel's status, as collage-trace's extension/src/messages.ts has it. */
export interface PanelStatus {
  version: string;
  linked: boolean;
  collageOrigin: string | null;
  userId: string | null;
  email: string | null;
  team: { name: string; course_code: string } | null;
  settings: ExtensionStatus["settings"];
  intervalHours: number;
  since: string;
  claudeBase: string;
  lastScan: LastScan | null;
  scanning: boolean;
  waitingCount: number;
  heldPersonal: number;
  needsCheck: number;
  nextScanAt: string | null;
  projects: { claude_project_id: string; name: string }[];
}

type Answer<T> = { ok: true; data: T } | { ok: false; error: string };

class DemoExtension {
  private scanning = false;
  private lastScan: LastScan = { at: "2027-02-24T07:00:00Z", trigger: "Every 5 hours", counts: { chats_seen: 31, waiting: 0 }, problem: null };
  private nextScanAt = "2027-02-24T12:00:00Z";
  private waiting = new Map<string, { conversation: NormalizedConversation; found_at: string }>();
  private listeners = new Set<() => void>();
  private settings: ExtensionStatus["settings"] = { auto_include_project: false, claude_project_id: CHAT_PROJECT_ID, claude_project_name: CHAT_PROJECT_NAME };

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }

  get waitingCount(): number {
    return this.waiting.size;
  }

  /** What Collage's pages are told (captureBridge's ExtensionStatus). */
  status(): ExtensionStatus {
    return {
      version: "0.1.0",
      linked: true,
      userId: STUDENT_ACCOUNT,
      email: STUDENT_EMAIL,
      lastScan: this.lastScan,
      scanning: this.scanning,
      waitingCount: this.waiting.size,
      heldPersonal: 0,
      needsCheck: 0,
      nextScanAt: this.scanning ? null : this.nextScanAt,
      settings: this.settings,
    };
  }

  /** What the panel is told. */
  panelStatus(): PanelStatus {
    return {
      ...this.status(),
      collageOrigin: window.location.origin,
      team: { name: "Team Alpha", course_code: "MG486" },
      intervalHours: 5,
      since: "2027-01-11T00:00:00Z",
      claudeBase: "https://claude.ai",
      needsCheck: 0,
      projects: [
        { claude_project_id: CHAT_PROJECT_ID, name: CHAT_PROJECT_NAME },
        { claude_project_id: "dissertation", name: "Dissertation" },
      ],
    };
  }

  /** A scan: reads claude.ai (here, the demo export) and holds what's new for the student to decide. */
  async scan(trigger: string): Promise<{ counts: Counts | null; problem: string | null }> {
    if (!this.scanning) {
      this.scanning = true;
      this.emit();
      await new Promise((r) => setTimeout(r, SCAN_MS));
      const found = new Date().toISOString();
      for (const c of waitingConversations()) this.waiting.set(c.claude_conversation_id, { conversation: c, found_at: found });
      this.lastScan = { at: found, trigger, counts: { chats_seen: 34, waiting: this.waiting.size }, problem: null };
      scanned(found);
      this.nextScanAt = new Date(Date.parse(found) + 5 * HOUR).toISOString();
      this.scanning = false;
      this.emit();
    }
    return { counts: this.lastScan.counts, problem: null };
  }

  /** chrome.runtime.sendMessage from the panel. */
  async panel(req: { type: string }): Promise<Answer<unknown>> {
    switch (req.type) {
      case "status":
      case "projects":
        return { ok: true, data: this.panelStatus() };
      case "scan":
        return { ok: true, data: await this.scan("Scan now (extension)") };
      case "save-settings":
        return { ok: true, data: this.panelStatus() };
      default:
        return { ok: false, error: "Not in the demo." };
    }
  }

  private waitingFor(userId: string): WaitingChats {
    if (userId !== STUDENT_ACCOUNT) throw new Error("Collage Capture is linked to another account.");
    return {
      user_id: STUDENT_ACCOUNT,
      conversations: [...this.waiting.values()].map(({ conversation, found_at }) => ({ conversation, held_personal: false, needs_check: null, found_at })),
      projects: [
        { claude_project_id: CHAT_PROJECT_ID, name: CHAT_PROJECT_NAME },
        { claude_project_id: "dissertation", name: "Dissertation" },
      ],
      claude_project_id: CHAT_PROJECT_ID,
    };
  }

  /** The bridge: Collage's page asks on the "collage-capture" channel and hears back on it. */
  listen(): () => void {
    const answer = (id: string, a: Answer<unknown>) =>
      window.postMessage({ channel: CHANNEL, direction: "to-page", id, answer: a }, window.location.origin);
    const onMessage = (event: MessageEvent) => {
      const msg = event.data as { channel?: string; direction?: string; id: string; type: string; payload?: { user_id?: string; ids?: string[] } } | null;
      if (event.source !== window || !msg || msg.channel !== CHANNEL || msg.direction !== "to-extension") return;
      void (async () => {
        try {
          if (msg.type === "status") return answer(msg.id, { ok: true, data: this.status() });
          if (msg.type === "scan") {
            await this.scan("Scan now (Collage)");
            return answer(msg.id, { ok: true, data: this.status() });
          }
          if (msg.type === "waiting") return answer(msg.id, { ok: true, data: this.waitingFor(msg.payload?.user_id ?? "") });
          if (msg.type === "decided") {
            for (const id of msg.payload?.ids ?? []) this.waiting.delete(id);
            this.emit();
            return answer(msg.id, { ok: true, data: this.status() });
          }
        } catch (e) {
          answer(msg.id, { ok: false, error: e instanceof Error ? e.message : String(e) });
        }
      })();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }

  /** Collage's record of the link, for the student's card and the teaching team's strip. */
  linkStatus(): CaptureLinkStatus {
    return {
      studentId: STUDENT_ID,
      linked: true,
      linkedAt: "2027-01-18T10:00:00Z",
      extensionVersion: "0.1.0",
      autoIncludeProject: false,
      claudeProjectName: CHAT_PROJECT_NAME,
      scanRequestedAt: null,
      lastScanAt: this.lastScan.at,
      // What's still waiting now: the chats Ben has decided on are no longer counted.
      lastScan: { counts: { ...this.lastScan.counts, waiting: this.waiting.size }, problem: null },
    };
  }
}

export const extension = new DemoExtension();

/** Collage Capture's Collage side, for the student. */
export const studentLink: CaptureLink = {
  accountId: async () => STUDENT_ACCOUNT,
  statusOf: async (ids) => (ids.includes(STUDENT_ID) ? [extension.linkStatus()] : []),
  newLinkCode: async () => ({ code: "K7QP-M2XD", expiresAt: new Date(Date.now() + 600_000).toISOString() }),
  requestScan: async () => new Date().toISOString(),
  unlink: async () => undefined,
};

/** Collage Capture's Collage side, for the teaching team: Ben and Megan have linked it; Sam hasn't yet. */
export const staffLink: CaptureLink = {
  accountId: async () => "auth-user-staff",
  statusOf: async (ids) =>
    [
      extension.linkStatus(),
      {
        studentId: "ml",
        linked: true,
        linkedAt: "2027-01-19T12:00:00Z",
        extensionVersion: "0.1.0",
        autoIncludeProject: true,
        claudeProjectName: CHAT_PROJECT_NAME,
        scanRequestedAt: null,
        lastScanAt: "2027-02-24T09:10:00Z",
        lastScan: { counts: { chats_seen: 14, auto_recorded: 1 }, problem: null },
      },
    ].filter((r) => ids.includes(r.studentId)),
  newLinkCode: () => Promise.reject(new Error("Only students link Collage Capture.")),
  requestScan: () => Promise.reject(new Error("Only the student can ask for their own scan.")),
  unlink: async () => undefined,
};
