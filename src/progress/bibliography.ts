// A team's reference list in APA 7 or Harvard (Cite Them Right), built from the
// parts each source was recorded with. Ported from collage-trace's
// web/lib/progress/bibliography.ts, which parses free text; here the parts are
// already separate columns, so nothing is parsed and nothing is guessed.
//
// It never invents anything. A part that wasn't recorded (initials, a year, a
// link, an access date) is left out and named as a problem the student can fix:
// a reference list that guesses would teach the opposite habit.

import type { Source, SourceAuthor } from "./types";

export type CiteStyle = "apa" | "harvard";

export interface Part {
  text: string;
  italic?: boolean;
}

export interface Problem {
  /** 'fix': the reference can't be found or checked as it stands. 'style': the style wants a part that wasn't recorded. */
  severity: "fix" | "style";
  message: string;
}

export interface Reference {
  source: Source;
  parts: Part[];
  plain: string;
  problems: Problem[];
}

export interface Bibliography {
  style: CiteStyle;
  references: Reference[];
  /** Interviews and other own evidence: cited in the text only, never in the list. */
  ownEvidence: Source[];
}

type Shape = "article" | "web" | "other";

function shapeOf(s: Source): Shape {
  if (s.container && s.volume) return "article";
  if (s.url && !s.doi) return "web";
  return "other";
}

/** "L.R." or "L. R." → "L. R." (APA) or "L.R." (Harvard). */
function initials(raw: string, spaced: boolean): string {
  const letters = raw.match(/\p{Lu}/gu) ?? [];
  return letters.map((l) => `${l}.`).join(spaced ? " " : "");
}

function nameOf(a: SourceAuthor, spaced: boolean): string {
  return a.initials ? `${a.family}, ${initials(a.initials, spaced)}` : a.family;
}

const endWith = (s: string): string => (/[.?!]$/.test(s) ? s : `${s}.`);

function authorsApa(authors: SourceAuthor[]): string {
  const names = authors.map((a) => nameOf(a, true));
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
}

function authorsHarvard(authors: SourceAuthor[]): string {
  const names = authors.map((a) => nameOf(a, false));
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function linkOf(s: Source): string {
  if (s.doi) return /^https?:\/\//.test(s.doi) ? s.doi : `https://doi.org/${s.doi}`;
  return s.url;
}

/** An italic title with its full stop outside the italics ("?" and "!" stay inside). */
function italicTitle(title: string): Part[] {
  return /[?!]$/.test(title) ? [{ text: title, italic: true }] : [{ text: title, italic: true }, { text: "." }];
}

function apaParts(s: Source): Part[] {
  const who = authorsApa(s.authors);
  const year = s.year ?? "n.d.";
  // With no authors, APA moves the title into the author's place.
  const out: Part[] = who
    ? [{ text: `${who} (${year}). ` }]
    : [{ text: s.title, italic: true }, { text: `. (${year}). ` }];
  const shape = shapeOf(s);
  if (shape === "article") {
    if (who) out.push({ text: `${endWith(s.title)} ` });
    out.push({ text: `${s.container}, ${s.volume}`, italic: true });
    out.push({ text: `${s.issue ? `(${s.issue})` : ""}${s.pages ? `, ${s.pages}` : ""}.` });
  } else {
    if (who) out.push(...italicTitle(s.title));
    if (s.container) out.push({ text: ` ${endWith(s.container)}` });
  }
  const link = linkOf(s);
  if (link) out.push({ text: ` ${link}` });
  return out;
}

function harvardParts(s: Source): Part[] {
  const who = authorsHarvard(s.authors);
  const year = s.year ?? "no date";
  const out: Part[] = [{ text: `${who || s.title} (${year}) ` }];
  const shape = shapeOf(s);
  if (shape === "article") {
    const pages = s.pages ? `, ${/[–-]/.test(s.pages) ? "pp." : "p."} ${s.pages}` : "";
    if (who) out.push({ text: `‘${s.title}’, ` });
    out.push({ text: s.container, italic: true });
    out.push({ text: `, ${s.volume}${s.issue ? `(${s.issue})` : ""}${pages}.` });
  } else {
    if (who) out.push(...italicTitle(s.title));
    if (s.container) out.push({ text: ` ${endWith(s.container)}` });
  }
  const link = linkOf(s);
  if (link) out.push({ text: ` Available at: ${link}.` });
  return out;
}

function problemsOf(s: Source, style: CiteStyle): Problem[] {
  const out: Problem[] = [];
  if (!s.year) out.push({ severity: "fix", message: "Add the year it was published." });
  if (s.authors.length === 0) out.push({ severity: "fix", message: "Add the authors." });
  if (!s.doi && !s.url) out.push({ severity: "fix", message: "Add a DOI or a link." });
  if (s.authors.some((a) => !a.initials)) {
    out.push({
      severity: "style",
      message: `Add each author’s initials: ${style === "apa" ? "APA" : "Harvard"} lists authors as Surname, Initial.`,
    });
  }
  if (style === "harvard" && shapeOf(s) === "web") {
    out.push({
      severity: "style",
      message: "Add the date you looked at the page: Harvard ends a web reference with (Accessed: day month year).",
    });
  }
  return out;
}

const plainOf = (parts: Part[]): string => parts.map((p) => p.text).join("");

/**
 * By every author's surname in order, then year, then title: the same first
 * author with different co-authors goes by the second surname (APA 7, 9.46),
 * and a single-author work comes before multi-author works led by the same
 * person, which the low separators give for free.
 */
const sortKey = (s: Source): string => {
  const names = s.authors.length ? s.authors.map((a) => a.family.toLowerCase()) : [s.title.replace(/^the\s+/i, "").toLowerCase()];
  return `${names.join("\u0002")}\u0001${s.year ?? 9999}\u0001${s.title.toLowerCase()}`;
};

export function bibliography(sources: Source[], style: CiteStyle): Bibliography {
  const refs = sources
    .filter((s) => s.kind === "source")
    .slice()
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
    .map((source) => {
      const parts = style === "apa" ? apaParts(source) : harvardParts(source);
      return { source, parts, plain: plainOf(parts), problems: problemsOf(source, style) };
    });
  return { style, references: refs, ownEvidence: sources.filter((s) => s.kind === "evidence") };
}

/** The list as plain text, one reference per paragraph, for pasting into a document. */
export function bibliographyText(bib: Bibliography): string {
  const heading = bib.style === "apa" ? "References" : "Reference list";
  return [heading, "", ...bib.references.flatMap((r) => [r.plain, ""])].join("\n").trimEnd();
}

/** "Goldfarb & Tucker (2019)", "Brynjolfsson et al. (2025)", or an interview's own title. */
export function shortName(s: Source): string {
  if (s.kind === "evidence" || s.authors.length === 0) {
    const words = s.title.split(/\s+/);
    return words.length > 6 ? `${words.slice(0, 6).join(" ")}…` : s.title;
  }
  const f = s.authors.map((a) => a.family);
  const who = f.length === 1 ? f[0] : f.length === 2 ? `${f[0]} & ${f[1]}` : `${f[0]} et al.`;
  return `${who} (${s.year ?? "n.d."})`;
}
