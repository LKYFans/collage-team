----------------------------- MODULE LiveLeader -----------------------------
(***************************************************************************)
(* Team mode of a live-questions activity, for ONE team: how it picks the  *)
(* student who submits for it, loses them, and changes them, while staff   *)
(* edit the absence sheet and the leader takes the roll.                   *)
(*                                                                         *)
(* Every operator below names the SQL it mirrors (supabase/migrations).    *)
(* Each student RPC is TWO steps, because it is two steps in the code:     *)
(*                                                                         *)
(*   Begin  = live_team_caller (0051:176): reads COMMITTED rows. Refuses a *)
(*            caller marked absent. Takes live_state FOR SHARE only.       *)
(*   Finish = everything after live_setup_for_update (0051:202), which     *)
(*            locks the team's live_team_setup row FOR UPDATE. Every       *)
(*            leader RPC takes that lock, so their bodies are serialised:  *)
(*            one step each.                                               *)
(*                                                                         *)
(* Staff sheet edits take no live_team_setup lock, so they land anywhere,  *)
(* including between a student's Begin and Finish.                         *)
(***************************************************************************)
EXTENDS FiniteSets, Naturals

CONSTANTS
  Students,   \* the team's frozen roster (activity_rosters, 0045)
  None,
  Variant     \* "code" = the SQL as written. The others mirror one code change each; see the skill.

ASSUME Variant \in {"code", "fix_recheck_absent", "no_two_vote_rule", "vote_checks_raw_leader"}

VARIABLES
  leader,     \* live_team_setup.leader_id
  hadLeader,  \* live_team_setup.leader_at IS NOT NULL ("has had a leader", 0057)
  votes,      \* live_leader_votes: voter -> candidate, or None for no row
  sheetAbs,   \* tutorial_absences rows with source = 'sheet' (staff, 0051:114)
  rollAbs,    \* tutorial_absences rows with source = 'roll'  (the leader's roll)
  pc,         \* the RPC each student has in flight: "idle" or its name
  arg         \* its argument: vote -> candidate; roll -> the set named absent

vars == <<leader, hadLeader, votes, sheetAbs, rollAbs, pc, arg>>

-----------------------------------------------------------------------------
(* Helpers, one per SQL function. *)

\* live_absent (0051:121): any tutorial_absences row, whatever its source.
Absent(s) == s \in sheetAbs \cup rollAbs
Present == {s \in Students : ~Absent(s)}

\* live_team_leader (0051:127): leader_id, unless that student is marked absent.
TeamLeader == IF leader # None /\ ~Absent(leader) THEN leader ELSE None

\* live_leads (0057:58): anyone until the team has ever had a leader; then only it.
Leads(s) == ~hadLeader \/ TeamLeader = s

\* live_leader_tally (0051:153), over a given set of vote rows: only votes BY
\* someone there FOR someone there count.
CountedIn(vs) == {v \in Students : vs[v] # None /\ ~Absent(v) /\ ~Absent(vs[v])}
NamedIn(vs)   == {vs[v] : v \in CountedIn(vs)}
AgreedIn(vs)  == IF Cardinality(NamedIn(vs)) = 1 THEN CHOOSE c \in NamedIn(vs) : TRUE ELSE None
VotedIn(vs)   == Cardinality(CountedIn(vs))

\* vote_live_leader's refusals after the lock (0051:309-325):
\*   "Your team already has a leader" if live_team_leader is not null;
\*   "Pick someone on your team who's here" if the candidate is absent.
VoteRefused(s, c) ==
  \/ IF Variant = "vote_checks_raw_leader" THEN leader # None ELSE TeamLeader # None
  \/ Absent(c)

\* The fix this model proposes: repeat live_team_caller's absence check after
\* live_setup_for_update. As written, the code checks it only BEFORE the lock.
CallerRefusedAfterLock(s) == Variant = "fix_recheck_absent" /\ Absent(s)

-----------------------------------------------------------------------------
Init ==
  /\ leader = None
  /\ hadLeader = FALSE
  /\ votes = [s \in Students |-> None]
  /\ sheetAbs = {}
  /\ rollAbs = {}
  /\ pc = [s \in Students |-> "idle"]
  /\ arg = [s \in Students |-> None]

\* live_team_caller (0051:176): phase is 'team' (the model starts in team mode and
\* close_live cannot land mid-RPC: it takes live_state FOR UPDATE, 0047:609), the
\* caller is on the team (every Student is), and the caller is not marked absent.
Begin(s, op, a) ==
  /\ pc[s] = "idle"
  /\ ~Absent(s)
  /\ pc' = [pc EXCEPT ![s] = op]
  /\ arg' = [arg EXCEPT ![s] = a]
  /\ UNCHANGED <<leader, hadLeader, votes, sheetAbs, rollAbs>>

Done(s) == /\ pc' = [pc EXCEPT ![s] = "idle"]
           /\ arg' = [arg EXCEPT ![s] = None]

\* vote_live_leader body (0051:309): upsert the vote, then set the leader at once
\* if every counted vote names one person and everyone there has voted.
FinishVote(s) ==
  LET c  == arg[s]
      vs == [votes EXCEPT ![s] = c]
  IN /\ pc[s] = "vote"
     /\ Done(s)
     /\ IF CallerRefusedAfterLock(s) \/ VoteRefused(s, c)
          THEN UNCHANGED <<leader, hadLeader, votes>>
          ELSE /\ votes' = vs
               /\ IF AgreedIn(vs) # None /\ VotedIn(vs) >= Cardinality(Present)
                    THEN leader' = AgreedIn(vs) /\ hadLeader' = TRUE      \* live_set_leader
                    ELSE UNCHANGED <<leader, hadLeader>>
     /\ UNCHANGED <<sheetAbs, rollAbs>>

\* confirm_live_leader body (0051:345): settle on the agreed name once two have
\* voted (or everyone there, on a team of one). No-op if there is a leader.
FinishConfirm(s) ==
  /\ pc[s] = "confirm"
  /\ Done(s)
  /\ IF \/ CallerRefusedAfterLock(s)
        \/ TeamLeader # None                                       \* returns setup, no change
        \/ votes[s] = None                                         \* "Vote first"
        \/ AgreedIn(votes) = None                                  \* "Votes are split"
        \/ /\ Variant # "no_two_vote_rule"
           /\ VotedIn(votes) < 2 /\ VotedIn(votes) < Cardinality(Present)  \* "Wait for one more vote"
       THEN UNCHANGED <<leader, hadLeader>>
       ELSE leader' = AgreedIn(votes) /\ hadLeader' = TRUE
  /\ UNCHANGED <<votes, sheetAbs, rollAbs>>

\* reopen_live_leader body (0057:72): drop the team's votes and its leader;
\* leader_at stays, so nobody submits until the team picks again.
FinishReopen(s) ==
  /\ pc[s] = "reopen"
  /\ Done(s)
  /\ IF CallerRefusedAfterLock(s)
       THEN UNCHANGED <<leader, votes>>
       ELSE leader' = None /\ votes' = [v \in Students |-> None]
  /\ UNCHANGED <<hadLeader, sheetAbs, rollAbs>>

\* set_live_absences body (0052:46): only the team's leader; deletes the roll's
\* own rows not named, inserts the named ones ON CONFLICT DO NOTHING, so a
\* sheet row is never touched. The `done` flag only sets roll_at: not modelled.
FinishRoll(s) ==
  LET ids == arg[s] IN
  /\ pc[s] = "roll"
  /\ Done(s)
  /\ IF CallerRefusedAfterLock(s) \/ TeamLeader # s           \* "Only your team's leader takes the roll"
       THEN UNCHANGED rollAbs
       ELSE rollAbs' = ids \ sheetAbs
  /\ UNCHANGED <<leader, hadLeader, votes, sheetAbs>>

\* Staff tick a student absent on the check-in sheet. The sheet saves a team's
\* rows by delete-then-insert, so the row becomes the sheet's (0051:105-110).
SheetMark(x) ==
  /\ x \notin sheetAbs
  /\ sheetAbs' = sheetAbs \cup {x}
  /\ rollAbs' = rollAbs \ {x}
  /\ UNCHANGED <<leader, hadLeader, votes, pc, arg>>

\* Staff untick them: the sheet's save deletes the row, whichever source it had.
SheetClear(x) ==
  /\ Absent(x)
  /\ sheetAbs' = sheetAbs \ {x}
  /\ rollAbs' = rollAbs \ {x}
  /\ UNCHANGED <<leader, hadLeader, votes, pc, arg>>

Next ==
  \/ \E s \in Students :
       \/ \E c \in Students : Begin(s, "vote", c)
       \/ Begin(s, "confirm", None)
       \/ Begin(s, "reopen", None)
       \/ \E ids \in SUBSET (Students \ {s}) : Begin(s, "roll", ids)  \* never yourself (0052:58)
       \/ FinishVote(s) \/ FinishConfirm(s) \/ FinishReopen(s) \/ FinishRoll(s)
  \/ \E x \in Students : SheetMark(x) \/ SheetClear(x)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Properties. Each is stated in plain words in the skill. *)

TypeOK ==
  /\ leader \in Students \cup {None}
  /\ hadLeader \in BOOLEAN
  /\ votes \in [Students -> Students \cup {None}]
  /\ sheetAbs \subseteq Students /\ rollAbs \subseteq Students
  /\ sheetAbs \cap rollAbs = {}
  /\ pc \in [Students -> {"idle", "vote", "confirm", "reopen", "roll"}]

\* 1. A team's leader is taken away only by a student who is there.
\*    (0057: reopening is "by anyone on the team who is there".)
LeaderRemovedOnlyByPresent ==
  [][\A s \in Students :
        (pc[s] # "idle" /\ pc'[s] = "idle" /\ TeamLeader # None /\ TeamLeader' = None)
          => ~Absent(s)]_vars

\* 2. A leader is agreed, never taken: when a student's call sets the leader, it
\*    is someone there, every counted vote names them, and everyone there voted
\*    or at least two did. (0051: "set when every vote cast so far names the
\*    same person, and either the whole team has voted ... or at least two have".)
LeaderIsAgreed ==
  [][\A s \in Students :
        (pc[s] # "idle" /\ pc'[s] = "idle" /\ leader' # None /\ leader' # leader)
          => /\ ~Absent(leader')
             /\ \A v \in CountedIn(votes') : votes'[v] = leader'
             /\ VotedIn(votes') >= 2 \/ VotedIn(votes') >= Cardinality(Present)]_vars

\* 3. A team with anyone there is never stuck: someone there may submit, or
\*    may cast a vote for leader that the database accepts.
\*    (0051: "Otherwise a staff tick on the sheet could leave a team with nobody
\*    allowed to submit.")
TeamNeverStuck ==
  Present # {} => \E s \in Present : Leads(s) \/ ~VoteRefused(s, s)

=============================================================================
