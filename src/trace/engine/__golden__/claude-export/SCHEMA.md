# Claude data export: what the parser expects

> **UNCONFIRMED.** No real MG486 export was available (`exports-raw/` is empty). This shape is reconstructed from public descriptions of claude.ai's "Export data" (Settings → Privacy → Export data) and community parsers, as of December 2026. Check it against one real export from an LSE Claude for Education account before the pilot. The parser (`web/lib/capture/claude-export/`) is written to tolerate the variations listed below and to report anything it could not read instead of failing.

## How students get it

claude.ai → Settings → Privacy → **Export data**. claude.ai emails a download link (valid for about 24 hours). The download is a `.zip`. On organisation plans (Team, Enterprise, Education) the export may be limited or disabled by the organisation's owner. **FLAG: check that LSE's Claude for Education org lets students export their own data.**

## Layouts the parser accepts

1. **Single zip (the long-standing layout).** Files at the zip root:
   - `conversations.json`: a JSON array of conversations.
   - `projects.json`: a JSON array of Claude Projects.
   - `users.json`: a JSON array with the account holder.
   - Sometimes also `memories.json` and other files. These are ignored.
2. **Manifest + per-category zips (reported for newer exports).** A JSON manifest at the root and nested zips such as `conversations-000.zip`, `conversations-001.zip`, `projects-000.zip`, `memories-000.zip`. Each nested zip holds JSON files for that category. The parser opens nested zips whose names start with `conversations` or `projects`, and merges every JSON array (or `{ "conversations": [...] }` / `{ "data": [...] }` object) it finds.
3. **A bare `conversations.json`** (a student unzipped it and uploaded the file). Accepted; there is no project list then.

Files are read in the browser. The zip never leaves the student's machine; only what the student ticks is sent to Collage.

## Conversation

| Field | Type | Use | Certainty |
|---|---|---|---|
| `uuid` | string | `claude_conversation_id` | Confirmed by several sources |
| `name` | string, may be empty | title | Confirmed |
| `summary` | string | ignored | Present in some exports |
| `created_at`, `updated_at` | ISO 8601 with microseconds, `Z` | display; `updated_at` is not trusted for change detection (message ids are) | Confirmed |
| `account.uuid` | string | checked against `users.json` | Confirmed |
| `project_uuid` | string or null | `claude_project_id`, used to tell whether the chat is in the team's Claude Project | **UNCONFIRMED.** Also accepted: `project.uuid`, `project_id`. If absent, the student picks project chats by hand |
| `chat_messages` | array | messages | Confirmed |
| other fields (`model`, `settings`, `is_starred`, `current_leaf_message_uuid`) | | ignored | Seen in some exports |

## Message

| Field | Type | Use | Certainty |
|---|---|---|---|
| `uuid` | string | `claude_message_id` | Confirmed |
| `sender` | `"human"` or `"assistant"` | sender | Confirmed. Also accepted: `role` with `user`/`assistant` |
| `text` | string | fallback text | Confirmed; can be empty or a lossy copy of `content` |
| `content` | array of blocks | **authoritative text** | Confirmed for exports since 2024 |
| `created_at`, `updated_at` | ISO 8601 | `created_at` goes into the ledger payload as Claude's time | Confirmed |
| `attachments` | `[{ file_name, file_size, file_type, extracted_content }]` | noted by filename only, as `[Attached file: name]`; the extracted text is **not** stored (it can hold files the student never meant to share) | Confirmed |
| `files`, `files_v2` | `[{ file_uuid, file_name }]` | listed as `[File: name]` (the file bytes are not in the export) | Confirmed for `files` |
| `parent_message_uuid` | string | ignored; order = array order. Root parent is `00000000-0000-4000-8000-000000000000` | Confirmed |
| `index`, `truncated` | | ignored | Seen |

### Content blocks

| `type` | What the parser keeps |
|---|---|
| `text` | `text` |
| `thinking` | dropped (Claude's internal reasoning is not the student's process; often summarised or empty) |
| `tool_use` | `[Tool: name]` plus a short JSON of `input` (artifact code included, capped) |
| `tool_result` | `[Tool result]` plus its text content |
| `document`, `image`, `voice_note`, `injected_prompt_block` and unknown types | a one-line marker, e.g. `[image]` |

Text per message is capped at 20,000 characters in the ledger (`"truncated": true` is added), per `docs/EVENT_CONTRACT.md`. Characters Postgres JSON cannot store (`\u0000`, unpaired surrogates) are replaced with `U+FFFD` before hashing.

## projects.json

`[{ uuid, name, description, is_private, is_starter_project, prompt_template, created_at, updated_at, creator: { uuid, full_name }, docs: [{ uuid, filename, content, created_at }] }]`. Used only to list project names so the student can say which one is the team's Claude Project. Project docs are not imported.

## users.json

`[{ uuid, full_name, email_address, verified_phone_number }]`. The parser compares `email_address` with the signed-in student's email and warns (does not block) on a mismatch, since students may export from a personal account.

## Re-uploads

A later export is a full export, not a delta. Collage compares message ids per conversation with what is already in the ledger: a conversation is **new**, **grew** (new message ids), **unchanged**, or **changed** (an already-recorded message id is missing or its text changed; shown to the student, recorded as a new snapshot listing `changed_message_ids` / `missing_message_ids`, never an edit to old events). Excluded conversations stay unticked on every later upload.

## The fixtures in this folder

- `export-v1/`: one student ("Ada Fixture"), 7 conversations: `dossier`, `claim`, `debugging` (on task, in the team's Claude Project), `memo` (weekly memo), `unrelated` (cover letter), `paper` (individual paper, in a private project) — off task — and `personal`.
- `export-v2/`: the same account a week later: `dossier` and `debugging` grew, `redteam` is new, the rest unchanged.
- `manifest.json`: each conversation's key, uuid, expected label and what changed in v2. The verification scenarios (E2–E4, E9, E12) read it.
- `generate.mjs`: regenerates all of the above deterministically (`node fixtures/claude-export/generate.mjs`). Edit the content there, not the JSON.

The content is invented. It uses real course concepts and real DOIs from the syllabus reading list.
