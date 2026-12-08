// collage-trace's answer checks (engine/quality.ts, synced) over Trace's read
// model, so A4 here measures what collage-trace's student eval measures. Its
// wording says "trail"; Trace says "timeline", so gap phrases are read with
// that word swapped. Tests and evals only: screens never import this.

import type { SourceFact } from "../engine/facts";
import * as q from "../engine/quality";
import type { TimelineEntry } from "../types";

export { actionLines, citationsIn, isActionable, leaks, wordCount } from "../engine/quality";

/** The asker's source and evidence entries in the shape the engine checks against. */
export function sourceFactsOf(entries: TimelineEntry[]): SourceFact[] {
  return entries.flatMap((e, i): SourceFact[] =>
    e.kind === "source" || e.kind === "evidence"
      ? [
          {
            ref: e.id,
            id: i,
            type: e.kind,
            userId: e.byId ?? "",
            by: e.byId ?? "",
            at: e.at,
            week: e.week,
            redacted: e.redacted,
            title: e.kind === "source" ? (e.source?.recorded ?? e.title) : e.title,
            url: e.kind === "source" ? (e.source?.url ?? null) : null,
            doi: e.kind === "source" ? (e.source?.doi ?? null) : null,
            kind: e.kind === "evidence" ? "own_evidence" : "published",
            note: null,
          },
        ]
      : [],
  );
}

/** Author–year citations in `text` that match no unredacted source on the asker's timeline, e.g. "Jacobides et al. (2018)". */
export function inventedCitations(text: string, entries: TimelineEntry[]): string[] {
  return q.inventedCitations(text, sourceFactsOf(entries)).map((c) => c.text);
}

/** The answer says plainly that the timeline doesn't show something, instead of filling the gap. */
export function admitsGap(text: string): boolean {
  return q.admitsGap(text.replace(/\btimeline\b/gi, "trail"));
}
