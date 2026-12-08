// Plain-language check for screen text (UX gate).
//
// The people reading these screens are students and a professor of
// information systems, not engineers. Words below are how the system works,
// not what the reader is doing, and they don't belong on a screen. Add a word
// when a review catches one; don't remove one without a reason in the PR.

export const JARGON: { word: RegExp; instead: string }[] = [
  { word: /\bledger\b/i, instead: "record" },
  { word: /\bhash(es|ed)?\b/i, instead: "“unchanged since recorded”" },
  { word: /\bsha-?256\b/i, instead: "“unchanged since recorded”" },
  { word: /\bpayload\b/i, instead: "what was recorded" },
  { word: /\bsnapshot\b/i, instead: "a copy / a scan" },
  { word: /\bappend(ed)?\b/i, instead: "recorded / added" },
  { word: /\bRLS\b|\brow[- ]level\b/i, instead: "who can see it" },
  { word: /\bschema\b/i, instead: "(say what the reader can do)" },
  { word: /\bsupabase\b/i, instead: "(don't name the database)" },
  { word: /\buuid\b/i, instead: "(don't show ids)" },
  { word: /\bJSON\b/, instead: "file" },
  { word: /\bnull\b|\bundefined\b|\bNaN\b|\[object Object\]/, instead: "(a value leaked into the screen)" },
  { word: /\bfixture\b|\badapter\b|\bendpoint\b/i, instead: "(internal term)" },
  { word: /\bsession token\b|\bcron\b/i, instead: "(internal term)" },
];

export interface JargonHit {
  text: string;
  word: string;
  instead: string;
}

export function jargonIn(text: string): JargonHit[] {
  return JARGON.filter((j) => j.word.test(text)).map((j) => ({ text, word: String(j.word), instead: j.instead }));
}

/**
 * The text a .tsx file puts on screen: JSX text between tags, and the string
 * values of props a person reads or hears (aria-label, title, placeholder,
 * alt, label). Comments, imports and code are ignored.
 */
export function screenText(tsx: string): string[] {
  const src = tsx.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const out: string[] = [];
  for (const m of src.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) {
    const t = m[1].trim();
    if (t && !/[;=]|=>|\bconst\b|\breturn\b/.test(t)) out.push(t);
  }
  for (const m of src.matchAll(/\b(?:aria-label|title|placeholder|alt|label)=["']([^"']+)["']/g)) out.push(m[1]);
  return out;
}
