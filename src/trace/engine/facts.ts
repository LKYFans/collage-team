// The types the engine files share. Shapes began as collage-trace's
// web/lib/progress/facts.ts; since 9 Dec they are collage-team's own.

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
