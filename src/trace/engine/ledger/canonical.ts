// Began as calebynhan/collage-trace@ac9c0aecaa06:web/lib/ledger/canonical.ts (8 Dec).
// Since 9 Dec this copy is the original: change it here, in a PR that keeps
// the engine's golden tests green (engine/README.md).
/**
 * Canonical JSON used for content_hash (docs/EVENT_CONTRACT.md):
 * object keys sorted recursively, keys whose value is undefined dropped,
 * no whitespace. Hash the result as UTF-8.
 *
 * This is a port of canonical() in plugin/scripts/collage-hook.mjs and must
 * stay byte-identical to it (canonical.test.ts checks this against the
 * plugin's own function). Change both together or not at all.
 *
 * Keys sort with the default Array#sort order (UTF-16 code units), and
 * numbers use JSON.stringify's formatting, exactly as the plugin does.
 */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((item: unknown) => canonical(item)).join(',') + ']';

  const record = value as Readonly<Record<string, unknown>>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
}
