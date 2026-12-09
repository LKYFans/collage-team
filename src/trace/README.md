# src/trace — Progress and Chats (MG486 trace), shared module

Screens import from `@/trace` only. Nothing here touches the existing app until
`NEXT_PUBLIC_TRACE_DEV=1`.

| File | What it is | Who changes it |
|---|---|---|
| `types.ts` | The read model screens consume. A change is a contract change. | Orchestrator; others ask in their PR |
| `registry.ts` | Entry kinds, deliverable types, capture paths. **Add new kinds here.** | Anyone, one row + its screen handling |
| `data.ts` | `TraceData` (+ `TraceAssistant`) interfaces | Orchestrator |
| `model.ts` | Pure helpers (weeks, checkpoint status, sorting) | Anyone, with tests |
| `fixture.ts`, `fixtureAdapter.ts` | Design demo team + reference adapter | Orchestrator; add cases freely |
| `supabase/` (to come) | Dev database adapter: `rows.ts` + `student.ts` (student session), `staff.ts` (faculty session) | as listed |
| `bibliography.ts`, `engine/` | The engine: reference lists, reading claude.ai exports, re-upload diff, capture guard, chat sorting. Began as collage-trace's; the original since 9 Dec (`engine/README.md`). | Orchestrator; anyone in a PR that keeps its golden tests green |
| `testing/contract.ts` | Rules every adapter must pass | Orchestrator; propose new rules |
| `testing/copy.ts` | Plain-language gate for screen text | Anyone may add words |

Screens live in `src/student/trace/` (student session) and `src/faculty/trace/`
(faculty session). The plan, ownership and gates: `docs/trace/ORCHESTRATION.md`;
the checks: `docs/trace/EVALS.md`; run them with `npm run eval:trace`.
