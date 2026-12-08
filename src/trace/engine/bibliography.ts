// SYNCED from calebynhan/collage-trace@5ebe76d1bee9:web/lib/progress/bibliography.ts
// Do not edit here. Change it in collage-trace, pass its evals, then run
// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.
// A reference list from the team's dossier, in APA 7 or Harvard (Cite Them
// Right). Sources are recorded as free text ("Authors (Year). Title. Journal
// Volume(Issue), pages."), so each title is parsed into its parts and the list
// is rebuilt from those parts and the recorded DOI or link.
//
// It never invents anything. A part the student did not record (initials, a
// year, an access date) is left out and named as a problem, so the student can
// add it; the syllabus caps grounding at Pass for one fabricated citation, and
// a reference list that guesses would teach the opposite habit.
import type { SourceFact } from './facts';

export type Style = 'apa' | 'harvard';

export interface Author {
  family: string;
  /** "E." or "L. R." as recorded or derived from a recorded given name; null if not recorded. */
  initials: string | null;
}

export type SourceType = 'article' | 'report' | 'web' | 'other';

export interface ParsedSource {
  authors: Author[];
  /** One organisation as author ("Competition and Markets Authority"). */
  corporate: boolean;
  year: string | null;
  title: string;
  container: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  /** Report or working-paper series and number ("NBER Working Paper 32487"). */
  series: string | null;
  type: SourceType;
  /** False when the title isn't in "Authors (Year). Title. Venue" form; then it is shown as recorded. */
  parsed: boolean;
  /** The recorded authors end in "et al.": the rest are unknown, so the entry says so instead of dropping them. */
  etAl: boolean;
}

export type ProblemCode = 'unparsed' | 'no_year' | 'no_authors' | 'no_link' | 'no_initials' | 'no_access_date' | 'et_al' | 'duplicate';

export interface Problem {
  code: ProblemCode;
  /** 'fix': the reference can't be found or checked as it stands. 'style': the style asks for a part that wasn't recorded. */
  severity: 'fix' | 'style';
  message: string;
}

export interface Part {
  text: string;
  italic?: boolean;
}

export interface BibEntry {
  key: string;
  /** Every entry that added this source (two members can add the same paper). */
  refs: string[];
  source: SourceFact;
  parsed: ParsedSource;
  parts: Part[];
  plain: string;
  markdown: string;
  inText: string;
  problems: Problem[];
}

export interface Bibliography {
  style: Style;
  entries: BibEntry[];
  /** Interviews, user tests and other own evidence: cited in the text, listed separately. */
  ownEvidence: SourceFact[];
  /** Sources a student redacted: left out, counted so the list doesn't look complete when it isn't. */
  redacted: number;
}

// ─── Parsing ────────────────────────────────────────────────────────────────

const PARTICLES = new Set(['van', 'von', 'de', 'der', 'den', 'da', 'das', 'do', 'dos', 'del', 'della', 'di', 'du', 'la', 'le', 'ter', 'ten', 'bin', 'al', 'el', 'st.', 'mac']);
const INITIALS = /^(?:\p{Lu}\.(?:\s?-?\p{Lu}\.)*)$/u;
const NAME = /^\p{Lu}[\p{L}'’-]*$/u;
const ORG_WORD = /\b(authority|commission|office|agency|university|council|institute|organi[sz]ation|association|bank|department|ministry|government|foundation|forum|board|group|ltd|inc|plc|llc|oecd|nber|anthropic)\b/i;

function initialsOf(given: string): string {
  return given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((g) => `${g[0].toUpperCase()}.`)
    .join(' ');
}

/** "L.R." → "L. R." (APA) or "L.R." (Harvard). */
function spacedInitials(initials: string, spaced: boolean): string {
  const letters = initials.match(/\p{Lu}/gu) ?? [];
  return letters.map((l) => `${l}.`).join(spaced ? ' ' : '');
}

function parseAuthors(raw: string): { authors: Author[]; corporate: boolean; etAl: boolean } {
  const etAl = /,?\s+et al\.?$/i.test(raw.trim());
  // Drop a closing full stop, but not the one that ends an initial ("Syverson, C.").
  const s = raw.trim().replace(/,?\s+et al\.?$/i, '').replace(/(?<!(?:^|[\s,])\p{Lu})\.$/u, '');
  if (!s) return { authors: [], corporate: false, etAl };
  const pairOfNames = /^\p{Lu}[\p{L}'’-]+ and \p{Lu}[\p{L}'’-]+$/u.test(s);
  if (!s.includes(',') && !s.includes('&') && !pairOfNames && (s.split(/\s+/).length >= 3 || ORG_WORD.test(s))) {
    return { authors: [{ family: s, initials: null }], corporate: true, etAl };
  }
  const parts = s
    .split(/\s*,\s*|\s*&\s*|\s+and\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const authors: Author[] = [];
  for (const part of parts) {
    if (INITIALS.test(part) && authors.length > 0 && !authors[authors.length - 1].initials) {
      authors[authors.length - 1].initials = part;
      continue;
    }
    const words = part.split(/\s+/);
    // "Erik Brynjolfsson" → Brynjolfsson, E. ; "Van Alstyne" stays a surname.
    if (words.length >= 2 && !PARTICLES.has(words[0].toLowerCase()) && words.every((w) => NAME.test(w) || INITIALS.test(w))) {
      const family = words[words.length - 1];
      const given = words.slice(0, -1).join(' ');
      authors.push({ family, initials: INITIALS.test(given.replace(/\s/g, '')) ? given : initialsOf(given) });
      continue;
    }
    authors.push({ family: part, initials: null });
  }
  return { authors, corporate: false, etAl };
}

const ARTICLE = /^(.+?),?\s+(\d+)\s*(?:\(([^)]+)\))?(?:,\s*(?:pp?\.\s*)?([0-9A-Za-z]+(?:\s*[–-]\s*[0-9A-Za-z]+)?))?$/;
const REPORT = /^(.*?)\b((?:working|discussion|policy|research|technical|occasional|white)?\s*(?:paper|report)s?)\s+(?:no\.?\s*)?([0-9][\w./-]*)$/i;

/** "Title (Authors, Year)", optionally followed by the venue: a common way to jot a source down. */
const TRAILING_AUTHORS = /^(.+?)\s*\(([^()\d]*\p{Lu}[^()\d]*?),?\s+(\d{4}[a-z]?)\)\.?\s*(.*)$/u;

function withVenue(out: ParsedSource, venue: string | null): ParsedSource {
  if (!venue) return out;
  const report = venue.match(REPORT);
  if (report) {
    return { ...out, type: 'report', container: report[1].trim().replace(/[,.]$/, '') || null, series: venue };
  }
  const article = venue.match(ARTICLE);
  if (article && !/^\d{4}$/.test(article[2])) {
    return { ...out, type: 'article', container: article[1].trim(), volume: article[2], issue: article[3] ?? null, pages: article[4]?.replace(/\s*-\s*/, '–') ?? null };
  }
  return { ...out, container: venue };
}

export function parseSourceTitle(title: string): ParsedSource {
  const t = title.trim().replace(/\s+/g, ' ');
  const empty: ParsedSource = { authors: [], corporate: false, year: null, title: t.replace(/\.$/, ''), container: null, volume: null, issue: null, pages: null, series: null, type: 'other', parsed: false, etAl: false };
  const head = t.match(/^(.+?)\s*\((\d{4}[a-z]?|n\.d\.|no date)\)\.?\s+(.+)$/);
  let authorsRaw: string;
  let year: string | null;
  let rest: string;
  if (head) {
    [, authorsRaw, year, rest] = head;
    if (!/^\d{4}/.test(year)) year = null;
  } else {
    const trailing = t.match(TRAILING_AUTHORS);
    if (trailing) {
      const { authors, corporate, etAl } = parseAuthors(trailing[2]);
      if (authors.length > 0 && authors.every((a) => /^\p{Lu}/u.test(a.family))) {
        const parsed: ParsedSource = { ...empty, authors, corporate, etAl, year: trailing[3], title: trailing[1].replace(/[.,:;]$/, ''), parsed: true };
        return withVenue(parsed, trailing[4].trim().replace(/\.$/, '') || null);
      }
    }
    // "Authors. Title. Venue." with no year at all.
    const noYear = t.match(/^([^.]+?(?:,\s*\p{Lu}\.)*)\.\s+(.+)$/u);
    if (!noYear || !/[,&]|\band\b/.test(noYear[1]) || noYear[1].split(/\s+/).length > 8) return empty;
    [, authorsRaw, rest] = noYear;
    year = null;
  }
  const { authors, corporate, etAl } = parseAuthors(authorsRaw);
  if (authors.length === 0) return empty;

  // The title ends at the first sentence break; "?" and "!" stay with the title.
  const split = rest.match(/^(.+?[.?!])\s+(?=[\p{Lu}0-9])(.+)$/u);
  const titlePart = (split ? split[1] : rest).trim();
  const venue = split ? split[2].trim().replace(/\.$/, '') : null;
  return withVenue({ ...empty, authors, corporate, etAl, year, title: titlePart.replace(/\.$/, ''), parsed: true }, venue);
}

// ─── Formatting ─────────────────────────────────────────────────────────────

const endWith = (s: string, mark = '.'): string => (/[.?!]$/.test(s) ? s : `${s}${mark}`);
/** An italic title with its closing full stop outside the italics ("?" and "!" stay inside). */
const italicTitle = (title: string): Part[] => (/[?!]$/.test(title) ? [{ text: title, italic: true }] : [{ text: title, italic: true }, { text: '.' }]);
const doiUrl = (doi: string): string => `https://doi.org/${doi}`;

function authorsApa(p: ParsedSource): string {
  if (p.corporate) return endWith(p.authors[0].family);
  const names = p.authors.map((a) => (a.initials ? `${a.family}, ${spacedInitials(a.initials, true)}` : a.family));
  const withInitials = p.authors.every((a) => a.initials);
  if (p.etAl) return `${names.join(', ')} et al.`;
  if (names.length === 1) return names[0];
  if (names.length === 2) return withInitials ? `${names[0]}, & ${names[1]}` : `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}`;
}

function authorsHarvard(p: ParsedSource): string {
  if (p.corporate) return p.authors[0].family;
  const names = p.authors.map((a) => (a.initials ? `${a.family}, ${spacedInitials(a.initials, false)}` : a.family));
  if (p.etAl) return `${names.join(', ')} et al.`;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function link(source: SourceFact): string | null {
  return source.doi ? doiUrl(source.doi) : source.url;
}

function apaParts(p: ParsedSource, source: SourceFact): Part[] {
  const year = p.year ?? 'n.d.';
  const url = link(source);
  const out: Part[] = [{ text: `${authorsApa(p)} (${year}). ` }];
  if (p.type === 'article') {
    out.push({ text: `${endWith(p.title)} ` }, { text: p.container ?? '', italic: true }, { text: ', ' }, { text: p.volume ?? '', italic: true });
    out.push({ text: `${p.issue ? `(${p.issue})` : ''}${p.pages ? `, ${p.pages}` : ''}.` });
  } else if (p.type === 'report') {
    out.push({ text: p.title, italic: true }, { text: ` (${p.series}).` });
  } else {
    out.push(...italicTitle(p.title));
    // APA leaves out the publisher when it is the author.
    if (p.container && !(p.corporate && p.container === p.authors[0].family)) out.push({ text: ` ${endWith(p.container)}` });
  }
  if (url) out.push({ text: ` ${url}` });
  return out;
}

function harvardParts(p: ParsedSource, source: SourceFact): Part[] {
  const year = p.year ?? 'no date';
  const url = link(source);
  const out: Part[] = [{ text: `${authorsHarvard(p)} (${year}) ` }];
  if (p.type === 'article') {
    const pages = p.pages ? `, ${/[–-]/.test(p.pages) ? 'pp.' : 'p.'} ${p.pages}` : '';
    out.push({ text: `‘${p.title}’, ` }, { text: p.container ?? '', italic: true }, { text: `, ${p.volume}${p.issue ? `(${p.issue})` : ''}${pages}.` });
  } else if (p.type === 'report') {
    out.push({ text: p.title, italic: true }, { text: `. ${endWith(p.series ?? '')}` });
  } else {
    out.push(...italicTitle(p.title));
    if (p.container && !(p.corporate && p.container === p.authors[0].family)) out.push({ text: ` ${endWith(p.container)}` });
  }
  if (url) out.push({ text: ` Available at: ${url}${p.type === 'web' && !source.doi ? '' : '.'}` });
  return out;
}

function inTextCitation(p: ParsedSource, style: Style): string {
  const year = p.year ?? (style === 'apa' ? 'n.d.' : 'no date');
  if (p.corporate) return `(${p.authors[0].family}, ${year})`;
  const f = p.authors.map((a) => a.family);
  if (p.etAl) return `(${f[0]} et al., ${year})`;
  if (style === 'apa') {
    const who = f.length === 1 ? f[0] : f.length === 2 ? `${f[0]} & ${f[1]}` : `${f[0]} et al.`;
    return `(${who}, ${year})`;
  }
  const who = f.length >= 4 ? `${f[0]} et al.` : f.length === 1 ? f[0] : `${f.slice(0, -1).join(', ')} and ${f[f.length - 1]}`;
  return `(${who}, ${year})`;
}

function problemsOf(p: ParsedSource, source: SourceFact, style: Style): Problem[] {
  const out: Problem[] = [];
  if (!p.parsed) {
    out.push({ code: 'unparsed', severity: 'fix', message: 'Write it as: Authors (Year). Title. Journal Volume(Issue), pages.' });
    return out;
  }
  if (!p.year) out.push({ code: 'no_year', severity: 'fix', message: 'Add the year it was published.' });
  if (p.authors.length === 0) out.push({ code: 'no_authors', severity: 'fix', message: 'Add the authors.' });
  if (p.etAl) {
    out.push(
      style === 'apa'
        ? { code: 'et_al', severity: 'fix', message: 'List every author: APA reference lists name up to 20 authors and don’t use “et al.”' }
        : { code: 'et_al', severity: 'style', message: 'Check the authors: Harvard uses “et al.” only for four or more authors.' },
    );
  }
  if (!source.doi && !source.url) out.push({ code: 'no_link', severity: 'fix', message: 'Add a DOI or link: the syllabus asks for one for every source.' });
  if (!p.corporate && p.authors.some((a) => !a.initials)) {
    out.push({ code: 'no_initials', severity: 'style', message: `Add authors’ initials: ${style === 'apa' ? 'APA' : 'Harvard'} lists each author as Surname, Initial.` });
  }
  if (style === 'harvard' && p.type === 'web' && !source.doi) {
    out.push({ code: 'no_access_date', severity: 'style', message: 'Add the date you accessed the page: Harvard ends web references with (Accessed: day month year).' });
  }
  return out;
}

/** A source known only by a link (no DOI, not a journal article or report) is a web page. */
function withLinkType(p: ParsedSource, source: SourceFact): ParsedSource {
  return p.type === 'other' && source.url && !source.doi ? { ...p, type: 'web' } : p;
}

const toPlain = (parts: Part[]): string => parts.map((p) => p.text).join('');
const toMarkdown = (parts: Part[]): string => parts.map((p) => (p.italic && p.text ? `*${p.text}*` : p.text)).join('');

const titleKey = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sortKey = (p: ParsedSource): string => `${(p.authors[0]?.family ?? p.title).replace(/^the\s+/i, '').toLowerCase()} ${p.year ?? '9999'} ${p.title.toLowerCase()}`;

export function bibliography(sources: SourceFact[], style: Style): Bibliography {
  const visible = sources.filter((s) => !s.redacted);
  const byKey = new Map<string, BibEntry>();
  for (const source of visible.filter((s) => s.kind !== 'own_evidence')) {
    const key = source.doi ? `doi:${source.doi.toLowerCase()}` : `title:${titleKey(source.title)}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.refs.push(source.ref);
      if (!existing.problems.some((p) => p.code === 'duplicate')) {
        existing.problems.push({ code: 'duplicate', severity: 'style', message: 'Added more than once; it appears once in the list.' });
      }
      continue;
    }
    const parsed = withLinkType(parseSourceTitle(source.title), source);
    const parts = parsed.parsed ? (style === 'apa' ? apaParts(parsed, source) : harvardParts(parsed, source)) : [{ text: endWith(source.title) }, ...(link(source) ? [{ text: ` ${link(source)}` }] : [])];
    byKey.set(key, {
      key,
      refs: [source.ref],
      source,
      parsed,
      parts,
      plain: toPlain(parts),
      markdown: toMarkdown(parts),
      inText: parsed.parsed ? inTextCitation(parsed, style) : '',
      problems: problemsOf(parsed, source, style),
    });
  }
  const entries = [...byKey.values()].sort((a, b) => sortKey(a.parsed).localeCompare(sortKey(b.parsed)));
  return {
    style,
    entries,
    ownEvidence: visible.filter((s) => s.kind === 'own_evidence'),
    redacted: sources.length - visible.length,
  };
}

/** The list as plain text, one reference per paragraph, for copying into a document. */
export function bibliographyText(bib: Bibliography, format: 'plain' | 'markdown' = 'plain'): string {
  const heading = bib.style === 'apa' ? 'References' : 'Reference list';
  const lines = bib.entries.map((e) => (format === 'markdown' ? e.markdown : e.plain));
  return [heading, '', ...lines.flatMap((l) => [l, ''])].join('\n').trimEnd();
}

/** References that can't be found or checked as recorded (missing year, authors, link, or unreadable). */
export function incompleteEntries(bib: Bibliography): BibEntry[] {
  return bib.entries.filter((e) => e.problems.some((p) => p.severity === 'fix'));
}

/** A short name for a source in a sentence: "Brynjolfsson, Li & Raymond (2025)" or the first words of its title. */
export function shortName(source: SourceFact): string {
  const p = parseSourceTitle(source.title);
  if (p.parsed) {
    const f = p.authors.map((a) => a.family);
    const who = p.corporate ? f[0] : f.length <= 2 ? f.join(' & ') : `${f[0]} et al.`;
    return `${who} (${p.year ?? 'no year'})`;
  }
  const words = source.title.split(/\s+/);
  return words.length > 8 ? `${words.slice(0, 8).join(' ')}…` : source.title;
}
