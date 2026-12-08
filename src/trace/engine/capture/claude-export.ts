// SYNCED from calebynhan/collage-trace@ac9c0aecaa06:web/lib/capture/claude-export.ts
// Do not edit here. Change it in collage-trace, pass its evals, then run
// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.
// Parser for claude.ai's "Export data" download. Runs in the browser, so the
// zip never leaves the student's machine. Tolerant of the layouts described in
// fixtures/claude-export/SCHEMA.md (UNCONFIRMED): a single zip with
// conversations.json, a manifest with per-category nested zips, or a bare
// conversations.json. Anything it can't read becomes a warning, not a crash.
import { unzipSync } from 'fflate';
import { cleanText, type NormalizedConversation, type NormalizedMessage, normalizeTime, sortMessages } from './normalize';

export const MAX_EXPORT_BYTES = 200 * 1024 * 1024;

export interface ExportProject {
  claude_project_id: string;
  name: string;
}

export interface ParsedExport {
  conversations: NormalizedConversation[];
  projects: ExportProject[];
  accountEmail: string | null;
  warnings: string[];
}

export class ExportError extends Error {}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

const TOOL_TEXT_LIMIT = 2000;
const cut = (s: string, n = TOOL_TEXT_LIMIT) => (s.length > n ? `${s.slice(0, n)} […]` : s);

function textOfToolResult(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (isObj(c) && typeof c.text === 'string' ? c.text : '')).filter(Boolean).join('\n');
  return '';
}

/** Flatten one export message's content blocks to text (SCHEMA.md, "Content blocks"). */
export function exportMessageText(message: Json): string {
  const parts: string[] = [];
  const content = Array.isArray(message.content) ? message.content : [];
  for (const block of content) {
    if (!isObj(block)) continue;
    const type = String(block.type ?? '');
    if (type === 'text' && typeof block.text === 'string') parts.push(block.text);
    else if (type === 'thinking' || type === 'redacted_thinking') continue;
    else if (type === 'tool_use') parts.push(`[Tool: ${String(block.name ?? 'tool')}] ${cut(typeof block.input === 'string' ? block.input : JSON.stringify(block.input ?? {}))}`);
    else if (type === 'tool_result') {
      const t = textOfToolResult(block.content);
      parts.push(t ? `[Tool result] ${cut(t)}` : '[Tool result]');
    } else if (type === 'image') parts.push('[Image]');
    else if (type === 'document') parts.push(`[Document${str(block.title) ? `: ${block.title}` : ''}]`);
    else if (type === 'voice_note') parts.push(typeof block.text === 'string' ? `[Voice note] ${block.text}` : '[Voice note]');
    else if (type) parts.push(`[${type}]`);
  }
  let text = parts.join('\n\n').trim();
  if (!text && typeof message.text === 'string') text = message.text;
  const names = new Set<string>();
  for (const a of Array.isArray(message.attachments) ? message.attachments : []) {
    if (isObj(a) && str(a.file_name)) names.add(`[Attached file: ${a.file_name}]`);
  }
  for (const f of [...(Array.isArray(message.files) ? message.files : []), ...(Array.isArray(message.files_v2) ? message.files_v2 : [])]) {
    if (isObj(f) && str(f.file_name) && ![...names].some((n) => n.endsWith(`${f.file_name}]`))) names.add(`[File: ${f.file_name}]`);
  }
  if (names.size) text = [text, ...names].filter(Boolean).join('\n\n');
  return cleanText(text);
}

function senderOf(message: Json): 'human' | 'assistant' | null {
  const s = String(message.sender ?? message.role ?? '').toLowerCase();
  if (s === 'human' || s === 'user') return 'human';
  if (s === 'assistant') return 'assistant';
  return null;
}

/** Normalize the parsed conversations array (also used by the Compliance API mock). */
export function normalizeExportConversations(raw: unknown, warnings: string[] = []): NormalizedConversation[] {
  const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.conversations) ? raw.conversations : isObj(raw) && Array.isArray(raw.data) ? raw.data : null;
  if (!list) throw new ExportError('This file does not contain a list of conversations.');
  const out: NormalizedConversation[] = [];
  for (const c of list) {
    if (!isObj(c) || !str(c.uuid)) {
      warnings.push('Skipped an item without a conversation id.');
      continue;
    }
    const messages: NormalizedMessage[] = [];
    for (const m of Array.isArray(c.chat_messages) ? c.chat_messages : Array.isArray(c.messages) ? c.messages : []) {
      if (!isObj(m) || !str(m.uuid)) continue;
      const sender = senderOf(m);
      if (!sender) continue;
      messages.push({ claude_message_id: m.uuid as string, sender, created_at: normalizeTime(m.created_at), text: exportMessageText(m) });
    }
    const project = str(c.project_uuid) ?? (isObj(c.project) ? str(c.project.uuid) : null) ?? str(c.project_id);
    out.push({
      claude_conversation_id: c.uuid as string,
      title: str(c.name) ? cleanText((c.name as string).trim()) : null,
      claude_project_id: project,
      messages: sortMessages(messages),
    });
  }
  return out;
}

function decodeJson(bytes: Uint8Array, name: string, warnings: string[]): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    warnings.push(`Could not read ${name}.`);
    return null;
  }
}

const wanted = (name: string) => /(^|\/)(conversations|projects|users)[^/]*\.(json|zip)$/i.test(name) || /(^|\/)[^/]*manifest[^/]*\.json$/i.test(name);

/** The export's JSON files by name (nested zips opened), before any normalising. */
export function readExportFiles(bytes: Uint8Array, filename = 'export.zip', warnings: string[] = []): Map<string, unknown> {
  if (bytes.byteLength > MAX_EXPORT_BYTES) throw new ExportError('This file is larger than 200 MB. Export again or upload conversations.json on its own.');
  const files = new Map<string, unknown>();
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip) {
    files.set(filename.toLowerCase().includes('conversations') || !filename.endsWith('.zip') ? 'conversations.json' : filename, decodeJson(bytes, filename, warnings));
  } else {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(bytes, { filter: (f) => wanted(f.name) });
    } catch {
      throw new ExportError('This zip file could not be opened. Download the export again and upload the .zip as it is.');
    }
    for (const [name, data] of Object.entries(entries)) {
      if (name.toLowerCase().endsWith('.zip')) {
        try {
          for (const [inner, innerData] of Object.entries(unzipSync(data, { filter: (f) => f.name.toLowerCase().endsWith('.json') }))) {
            files.set(`${name}/${inner}`, decodeJson(innerData, inner, warnings));
          }
        } catch {
          warnings.push(`Could not open ${name}.`);
        }
      } else files.set(name, decodeJson(data, name, warnings));
    }
  }
  return files;
}

/** The export's conversations as claude.ai wrote them (for the real-account check, capture-check.ts). */
export function rawExportConversations(bytes: Uint8Array, filename = 'export.zip'): Json[] {
  const byId = new Map<string, Json>();
  const size = (c: Json) => (Array.isArray(c.chat_messages) ? c.chat_messages.length : Array.isArray(c.messages) ? c.messages.length : 0);
  for (const [name, json] of readExportFiles(bytes, filename)) {
    if (json === null || !name.toLowerCase().includes('conversations')) continue;
    const list = Array.isArray(json) ? json : isObj(json) && Array.isArray(json.conversations) ? json.conversations : isObj(json) && Array.isArray(json.data) ? json.data : [];
    for (const c of list) {
      if (!isObj(c) || !str(c.uuid)) continue;
      const seen = byId.get(c.uuid as string);
      if (!seen || size(c) > size(seen)) byId.set(c.uuid as string, c);
    }
  }
  if (byId.size === 0) throw new ExportError('No conversations were found in this file. Pick the .zip that claude.ai emailed you.');
  return [...byId.values()];
}

/** Parse an uploaded file (zip or JSON). */
export function parseClaudeExport(bytes: Uint8Array, filename = 'export.zip'): ParsedExport {
  const warnings: string[] = [];
  const files = readExportFiles(bytes, filename, warnings);
  const conversations: NormalizedConversation[] = [];
  const projects: ExportProject[] = [];
  let accountEmail: string | null = null;
  for (const [name, json] of files) {
    if (json === null) continue;
    const lower = name.toLowerCase();
    if (lower.includes('conversations')) conversations.push(...normalizeExportConversations(json, warnings));
    else if (lower.includes('projects')) {
      const list = Array.isArray(json) ? json : isObj(json) && Array.isArray(json.projects) ? json.projects : [];
      for (const p of list) if (isObj(p) && str(p.uuid)) projects.push({ claude_project_id: p.uuid as string, name: cleanText(str(p.name) ?? 'Untitled project') });
    } else if (lower.includes('users')) {
      const list = Array.isArray(json) ? json : [json];
      const first = list.find(isObj);
      accountEmail = first ? str(first.email_address) ?? str(first.email) : null;
    }
  }
  const readable = [...files].some(([n, json]) => json !== null && n.toLowerCase().includes('conversations'));
  if (!readable) {
    throw new ExportError('No conversations were found in this file. Upload the .zip that claude.ai emailed you.');
  }
  // The same conversation can appear in two nested files; keep the one with more messages.
  const byId = new Map<string, NormalizedConversation>();
  for (const c of conversations) {
    const seen = byId.get(c.claude_conversation_id);
    if (!seen || c.messages.length > seen.messages.length) byId.set(c.claude_conversation_id, c);
  }
  return { conversations: [...byId.values()], projects, accountEmail, warnings };
}
