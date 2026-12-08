// The team's reference list for the Progress tab (APA 7 or Harvard), from the
// synced collage-trace engine. Screens call this; they never format a citation
// themselves, so a fix to the engine reaches every screen at the next sync.

import { bibliography, parseSourceTitle, shortName as engineShortName, type Bibliography, type Style } from "./engine/bibliography";
import type { SourceFact } from "./engine/facts";
import type { SourceEntry, SourceRecord, TimelineEntry } from "./types";

export type { Bibliography, BibEntry, Problem, Style } from "./engine/bibliography";

function asFact(id: string, at: string, r: SourceRecord, i: number): SourceFact {
  return {
    ref: id, id: i + 1, type: "source_added", userId: "", by: "", at, week: null, redacted: false,
    title: r.recorded, url: r.url ?? null, doi: r.doi ?? null, kind: "published", note: r.note ?? null,
  };
}

/** Every visible (not redacted) source on the timeline, as a reference list. */
export function traceBibliography(entries: TimelineEntry[], style: Style): Bibliography {
  const sources = entries.filter((e): e is SourceEntry & { source: SourceRecord } => e.kind === "source" && !e.redacted && !!e.source);
  return bibliography(sources.map((e, i) => asFact(e.id, e.at, e.source, i)), style);
}

/** "Goldfarb & Tucker (2019)": a source's short label. */
export function sourceShortName(r: SourceRecord): string {
  return engineShortName(asFact("", "", r, 0));
}

/** "Goldfarb & Tucker (2019). Digital economics": a source's timeline title. */
export function sourceTitle(r: SourceRecord): string {
  return `${sourceShortName(r)}. ${parseSourceTitle(r.recorded).title}`;
}
