# Trace engine

The logic where accuracy matters most:

| File | What it does |
|---|---|
| `bibliography.ts` | Reference lists in APA 7 and Harvard, and the gaps it flags |
| `facts.ts` | The shape of a source the reference list reads |
| `capture/claude-export.ts` | Reads a claude.ai export |
| `capture/normalize.ts` | Turns an exported chat into the shape Trace records |
| `capture/diff.ts` | Compares a re-upload with what is already recorded |
| `capture/capture-guard.ts` | Refuses an upload that looks like claude.ai's format changed, not the student |
| `capture/capture-rules.ts` | What Collage Capture may record from a scan: chats the student included, or chats in the Claude Project they chose that don't look personal; everything else waits for them |
| `classify/` | Suggests which chats are project work (keyword rules) |
| `ledger/` | Text hashing and clean-up before anything is recorded |
| `quality.ts` | Checks on the assistant's answers |

It began as a copy of calebynhan/collage-trace (8 Dec). Since 9 Dec this copy is
the original. All work happens on `trace-dev` (`docs/trace/ORCHESTRATION.md`), and
nothing is synced from collage-trace any more.

## Changing it

- Screens never import from here. They go through `@/trace`
  (`src/trace/boundaries.test.ts` enforces this).
- Keep these at 100%: A2 (`bibliography.golden.test.ts`), A4
  (`src/student/trace/assistant.test.ts`), A6 (`src/trace/capture.test.ts`) and
  A6-export (`src/trace/capture.golden.test.ts`). `npm run eval:trace` runs them
  all.
- `__golden__/` holds hand-checked answers. Change an expected answer only when
  it was wrong, and say why in the PR. Never change one to make a test pass. New
  cases are always welcome.
