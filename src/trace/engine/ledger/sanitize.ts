// Began as calebynhan/collage-trace@ac9c0aecaa06:web/lib/ledger/sanitize.ts (8 Dec).
// Since 9 Dec this copy is the original: change it here, in a PR that keeps
// the engine's golden tests green (engine/README.md).
// Postgres jsonb cannot store U+0000 and rejects unpaired UTF-16 surrogates.
// Replace both with U+FFFD before a body is hashed, so the stored body and the
// hash agree byte for byte.

const BAD = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function sanitizeText(text: string): string {
  return text.replace(BAD, '�');
}

export function sanitizeDeep<T>(value: T): T {
  if (typeof value === 'string') return sanitizeText(value) as T;
  if (Array.isArray(value)) return value.map((v) => sanitizeDeep(v)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [sanitizeText(k), sanitizeDeep(v)])) as T;
  }
  return value;
}

export const MAX_TEXT = 20_000;

/** Cap a text field at 20,000 characters (contract); returns whether it was cut. */
export function capText(text: string): { text: string; truncated: boolean } {
  return text.length > MAX_TEXT ? { text: text.slice(0, MAX_TEXT), truncated: true } : { text, truncated: false };
}
