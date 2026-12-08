// Local shim for the collage-trace types the synced engine files import.
// Shapes copied from collage-trace web/lib/progress/facts.ts; keep them in step
// when re-syncing (typecheck fails if a synced file needs more).

export interface Entry {
  ref: string;
  id: number;
  type: string;
  userId: string;
  by: string;
  at: string;
  week: number | null;
  redacted: boolean;
}

export type SourceKind = "published" | "own_evidence" | "data";

export interface SourceFact extends Entry {
  title: string;
  url: string | null;
  doi: string | null;
  kind: SourceKind;
  note: string | null;
}
