// Trace registries: the ONE place a new kind of thing is added.
//
// A new timeline kind (a reading, a weekly memo, a panel question…), a new
// deliverable (a paper stage, a cross-examination report…) or a new capture
// path is one entry in a table below. TypeScript then refuses to compile any
// screen that handles kinds with a switch until it handles the new one, and
// registry.test.ts fails if an entry is missing a label or colour. Screens look
// labels and colours up here instead of hard-coding them, so renaming
// "Red-team findings" is a one-line change.
//
// docs/trace/ORCHESTRATION.md lists the planned additions and where each plugs in.

export const ENTRY_KINDS = ["chat", "source", "evidence", "milestone"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export interface EntryKindInfo {
  /** Plain label for a person, e.g. in a filter or a screen reader. */
  label: string;
  /** Icon colour and its background (design: Main.dc.html). */
  fg: string;
  bg: string;
  /** A source-like entry lists the chats that used it, not what it relates to. */
  sourceLike: boolean;
}

export const ENTRY_KIND_INFO: Record<EntryKind, EntryKindInfo> = {
  chat: { label: "Claude chat", fg: "#6d28d9", bg: "#f3e8ff", sourceLike: false },
  source: { label: "Source", fg: "#0369a1", bg: "#e0f2fe", sourceLike: true },
  evidence: { label: "Own evidence", fg: "#b45309", bg: "#fff4e5", sourceLike: true },
  milestone: { label: "Milestone", fg: "#0e7c57", bg: "#e7f5ef", sourceLike: false },
};

/**
 * What a milestone is a checkpoint of. MG486's are below; another course adds
 * its own (an individual paper's approval / draft / revision, a weekly memo).
 */
export const DELIVERABLE_TYPES = [
  "claim",
  "dossier",
  "artifact_version",
  "red_team_findings",
  "red_team_fixes",
  "demo_day",
  // A milestone the course set without saying which deliverable it is: the
  // dev database's progress_milestones (0064) has a title and a deadline only.
  "checkpoint",
] as const;
export type DeliverableType = (typeof DELIVERABLE_TYPES)[number];

export interface DeliverableInfo {
  label: string;
  /** Team work or one student's. */
  scope: "team" | "individual";
  /** Graded by the teaching team, or feedback only. */
  graded: boolean;
}

export const DELIVERABLE_INFO: Record<DeliverableType, DeliverableInfo> = {
  claim: { label: "Claim", scope: "team", graded: false },
  dossier: { label: "Dossier", scope: "team", graded: false },
  artifact_version: { label: "Artifact version", scope: "team", graded: false },
  red_team_findings: { label: "Red-team findings", scope: "team", graded: false },
  red_team_fixes: { label: "Red-team fixes", scope: "team", graded: false },
  demo_day: { label: "Demo Day", scope: "team", graded: true },
  checkpoint: { label: "Milestone", scope: "team", graded: false },
};

/** How a chat reached the record. */
export const CAPTURE_SOURCES = ["capture_extension", "export_upload", "compliance_api", "claude_code"] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

export const CAPTURE_SOURCE_LABEL: Record<CaptureSource, string> = {
  capture_extension: "Collage Capture",
  export_upload: "Claude export",
  compliance_api: "Claude for Education",
  claude_code: "Claude Code",
};

/** Exhaustiveness helper for switches over a registry union. */
export function unreachable(x: never): never {
  throw new Error(`Unhandled trace kind: ${String(x)}`);
}
