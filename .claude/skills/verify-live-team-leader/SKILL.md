---
name: verify-live-team-leader
description: Model-check (TLA+) how a team picks, loses and changes the leader who submits for it in a live-questions session, against every interleaving of concurrent student taps and staff absence edits. Use whenever a change touches vote_live_leader, confirm_live_leader, reopen_live_leader, set_live_absences, live_team_caller, live_leads, live_team_leader, live_leader_tally, tutorial_absences or live_team_setup, or when a team-mode leader bug is reported.
---

# Verify the live team-leader protocol

In team mode of a live-questions activity, each team elects one **leader** who alone submits its answers (migrations 0051, 0052, 0057, 0064). Every student's phone calls the leader RPCs at once, while staff tick absences on the check-in sheet. The SQL tests in `supabase/tests/` run one call at a time inside one transaction, so they never reach the case where two calls overlap. This skill checks every interleaving of those calls for one team of three.

**Tool: TLA+ with the TLC model checker.** The question is whether concurrent calls can land in a bad order, which suits a model checker over a small model. The model, `model/LiveLeader.tla`, mirrors the SQL function by function. Each RPC is the two steps it really is: the call reaching `live_team_caller`, then everything from the team's row lock on (`live_setup_for_update`, taken inside `live_team_caller` since 0064): the absence check, then the body.

## What is verified

| # | Property, in one sentence | Harm if broken | Code as written |
|---|---|---|---|
| 1 | `LeaderRemovedOnlyByPresent`: a team's leader is taken away only by a student who is there. | Someone the roll or sheet says has left the room takes the team's leader away. Nobody may submit until the students still there vote again. | holds since 0064 (before it: finding F1) |
| 2 | `LeaderIsAgreed`: whenever a call sets the leader, it is someone there, every counted vote names them, and everyone there voted or at least two did. | One student makes themself leader without the team. | holds |
| 3 | `TeamNeverStuck`: in a team with anyone there, someone there may submit, or may cast a vote for leader that the database accepts. | A staff tick leaves a team where nobody can submit or vote, for the rest of the session. | holds |

Bounds and assumptions:

- **One team of three students** (`Students = {s1, s2, s3}`), every interleaving, about 2.3 million states. Three is the smallest team that has split votes and a third person to be absent. Larger teams are not checked.
- One RPC in flight per student. The app sends one at a time (`src/live/singleFlight.ts`); a second tab could send two.
- An RPC body, after the lock, is one step. Other leader RPCs cannot interleave there because they wait on the same row lock. A staff sheet edit landing *between two statements* of a body is not modelled.
- A staff sheet save is one atomic step. It marks or unmarks one student and turns a roll row into a sheet row (the sheet writes delete-then-insert, 0051:105).
- The session is in team mode throughout. Every RPC takes `live_state FOR SHARE` and `close_live` takes it `FOR UPDATE` (0047:609), so a close cannot land mid-call. Phase changes are not modelled.

Not covered: submitting (`lock_team_answer`, `move_team_on`, `cast_vote`), scoring, answer-key visibility, RLS read policies, realtime, and the client's copy of the rules (`src/live/leader.ts` `mayLead`/`leaderTally`, which has its own unit tests). A pass covers this model at this bound, not the whole live feature.

## Does my change touch it?

Coverage record. `run.sh` reads these three lines; keep their format.

sync-commit: c4284a8542f71b61e8c4fd548240ceed1b433af5
covered-files: supabase/migrations/0047_live_questions.sql supabase/migrations/0051_live_team_leader.sql supabase/migrations/0052_live_roll_for_everyone.sql supabase/migrations/0057_live_change_leader.sql supabase/migrations/0064_live_absence_after_lock.sql
covered-functions: live_absent live_team_leader live_leads live_leader_tally live_team_caller live_setup_for_update live_set_leader vote_live_leader confirm_live_leader set_live_absences reopen_live_leader close_live

Your change touches the verification if it edits a covered file, adds a migration that redefines a covered function (`run.sh` finds both and exits 3), or changes how `tutorial_absences` or `live_team_setup` are written (a new trigger, policy or writer). Where each piece lives in the model:

| Code | Model (`model/LiveLeader.tla`) |
|---|---|
| `live_absent` (0051:121) | `Absent`, `Present` |
| `live_team_leader` (0051:127) | `TeamLeader` |
| `live_leads` (0057:58) | `Leads` |
| `live_leader_tally` (0051:153) | `CountedIn`, `NamedIn`, `AgreedIn`, `VotedIn` |
| `live_team_caller` (0064:53), up to the team's lock | `Begin` |
| `live_setup_for_update` (0051:202), called inside `live_team_caller` since 0064 | the boundary between `Begin` and each `Finish*` |
| `live_team_caller`'s absence check, after the lock (0064:53) | `CallerRefusedAfterLock`, first in each `Finish*` |
| `vote_live_leader` (0051:309) | `VoteRefused`, `FinishVote` |
| `confirm_live_leader` (0051:345) | `FinishConfirm` |
| `reopen_live_leader` (0057:72) | `FinishReopen` |
| `set_live_absences(aid, absent, done)` (0052:46) | `FinishRoll` |
| `live_set_leader` (0051:212) | `leader' = ...`, `hadLeader' = TRUE` inside the `Finish*` steps |
| staff ticks on the check-in sheet | `SheetMark`, `SheetClear` |
| `live_team_setup.leader_id` / `leader_at` | `leader` / `hadLeader` |
| `tutorial_absences.source` `'sheet'` / `'roll'` | `sheetAbs` / `rollAbs` |

## Run it

```bash
.claude/skills/verify-live-team-leader/run.sh               # all four checks, ~30 s
.claude/skills/verify-live-team-leader/run.sh code-safety   # one, by config name
```

It needs Java 11+. It downloads the pinned `tla2tools.jar` v1.8.0 once to `~/.cache/tla/` and checks its SHA-256 on every run (`TLA2TOOLS=/path/to/jar` overrides). The full TLC output, counterexamples included, goes to `.verify/formal/<UTC time>/<config>.log`.

Each row is one TLC run, compared with what is expected:

| Config | Variant | Expected |
|---|---|---|
| `code-safety` | the SQL as written | pass (all three properties) |
| `break-check-before-lock` | `check_before_lock`: the absence check before the team's lock, as before 0064 | `fail:LeaderRemovedOnlyByPresent` (F1) |
| `break-two-vote` | `no_two_vote_rule`: confirm without "Wait for one more vote" | `fail:LeaderIsAgreed` |
| `break-raw-leader` | `vote_checks_raw_leader`: vote refused while `leader_id` is set, absent or not | `fail:TeamNeverStuck` |

Each `break-*` row proves that one property can fail. If one starts passing, its property has stopped checking anything.

Exit codes: **0** means every row is `ok` and there is no drift. **1** means a row says `UNEXPECTED`. **3** means every row is ok, but covered code changed since `sync-commit`, so the model may no longer describe the code.

Read every result, pass or fail, with the pstack **statechart** skill (`/pstack:statechart`). Give it `model/LiveLeader.tla`, the config, and the log. For a violation it tells the shortest path in plain words; for a pass it charts how a team moves between states. Do not copy its commands into this skill.

## Real bug or modelling error?

When a row says `UNEXPECTED fail:<Property>`, the log holds the trace: numbered states, each naming its action (`Begin(s2,"reopen",None)`, `SheetMark(s3)`, `FinishVote(s1)` ...).

1. Tell the trace as steps in the code's words: "s2 presses Change leader (`reopen_live_leader` passes `live_team_caller`); staff tick s2 absent; ...".
2. Check every step against the SQL it names, using the table above. Is that step possible in the code, in that order? `Begin` reads committed rows and takes no team lock; a `Finish*` step holds the team's row lock; sheet edits take no team lock.
3. If a step is impossible in the code, the model is wrong: fix the operator to match the code. Never weaken the property to make it pass.
4. If every step is possible, it is a real bug. Reproduce it on the real database the way `race/reopen-while-marked-absent.sh` does: two `psql` connections, one holding its transaction open with `pg_sleep` while the other runs, plus a `--serial` control that must behave correctly. Report it as a finding (below) with the trace in plain words. Do not change product code unless the user asks.

## When a change to covered code is intended

1. Mirror the change in the matching operator of `model/LiveLeader.tla`, and update the function's line reference in the comment and in the table above.
2. Run `run.sh`. If a property is now broken, treat it as a finding (above). If the change fixes an open finding, the code now passes that property: keep the old behaviour as a `break-*` variant expected to fail (as `break-check-before-lock` keeps F1), and mark the finding resolved below. Run `race/reopen-while-marked-absent.sh` whenever `live_team_caller` or the lock order changes; it must print `OK`.
3. If the change adds a covered file (a new migration redefining a covered function), add it to `covered-files`, and drop any file that no longer holds a current definition.
4. Only after confirming that the model describes the code at the new commit, set `sync-commit` to that commit (`git rev-parse HEAD`). Never move it just to silence exit 3.

## Findings

### F1: a student marked absent could take the team's leader away (resolved in 0064)

Before 0064, `reopen_live_leader`, `vote_live_leader`, `confirm_live_leader` and `set_live_absences` all checked the caller's absence in `live_team_caller`, and only *then* took the team's `live_team_setup` lock. An absence that committed in between was never seen: one from the leader's roll (`set_live_absences`, saved tap by tap since 0052) or from a staff sheet tick.

Shortest path TLC finds (team s1 s2 s3, `break-check-before-lock`):

1. s1 votes for themselves and s2 presses Change leader. Both pass the "not absent" check; both are in flight.
2. Staff tick s2 and s3 absent on the sheet.
3. s1's vote lands. With only s1 there, s1 becomes leader.
4. s2's reopen lands and clears s1's leadership, though s2 is now marked absent.

On the real database, in the more likely classroom form: the leader taps A3 absent on the roll at the moment A3 presses Change leader. Both calls committed, and the team had no leader. In neither serial order can that happen: roll first and A3 is refused; reopen first and the roll is refused. **Harm:** the team lost its leader to a tap from someone the roll said wasn't there, and nobody submitted until the students there voted again. **Likelihood:** low (the taps must land within one transaction of each other), and recoverable in seconds.

**Fix (0064):** `live_team_caller` takes the team's lock (`live_setup_for_update`) before its absence check, so the check reads whatever the roll or sheet committed while the caller waited. The four RPCs are unchanged; their own `live_setup_for_update` finds the row already locked. `code-safety` passes all three properties, and `break-check-before-lock` keeps the old order failing.

```bash
.claude/skills/verify-live-team-leader/race/reopen-while-marked-absent.sh            # OK: A3 waited on the roll's lock and was refused (exit 0)
.claude/skills/verify-live-team-leader/race/reopen-while-marked-absent.sh --serial   # control: A3 refused, A2 still leads
```

(Local database only: `ck up` from the `verify-collage-team` skill, or `scripts/local-db.sh`.) Exit 1 means `REPRODUCED F1`: 0064 is missing or undone. Exit 2 means the second call never waited on the first one's lock, so the race was not exercised.

Still outside the model: a staff sheet save that commits *between two statements* of an RPC body, after its absence check. The call goes on as if the caller were there, while its later statements (the tally, for one) see the new absence. The model takes each body as one step, so it does not check this window. The roll cannot land there: it waits for the same lock.
