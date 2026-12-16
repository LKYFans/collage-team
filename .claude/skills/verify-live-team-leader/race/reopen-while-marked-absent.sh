#!/usr/bin/env bash
# Finding F1, on the real database: a student the roll has just marked absent
# can still reopen the team's vote, because reopen_live_leader checks absence
# (live_team_caller) BEFORE it takes the team's live_team_setup lock.
#
#   .claude/skills/verify-live-team-leader/race/reopen-while-marked-absent.sh
#
# LOCAL DATABASE ONLY (scripts/local-db.sh, or `ck up` from verify-collage-team),
# with every migration applied. Makes its own course, commits it (two
# connections must see it), and deletes it again at the end.
#
# The two connections:
#   L  A2, the team's leader, taps A3 absent on the roll: set_live_absences
#      takes the lock, writes the absence, and holds the transaction open 3 s.
#   R  1 s later, A3 presses Change leader: reopen_live_leader passes
#      live_team_caller (L has not committed, so A3 is not absent yet), then
#      waits on L's lock.
# L commits; R goes on and clears the leader.
#
# In either serial order this cannot happen: L first and R is refused
# ("You're marked absent"); R first and L is refused ("Only your team's
# leader takes the roll"). Exit 0 = REPRODUCED, 1 = NOT REPRODUCED (the code
# has changed: re-check the model), 2 = setup failed.
#
# --serial runs the same two calls one after the other (L commits, then R) as
# a control: there A3 must be refused, which shows the harness is not the bug.
set -euo pipefail
DB="${CK_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
psql_() { psql "$DB" -X -v ON_ERROR_STOP=1 -qtA "$@"; }

O=f1000000-0000-4000-8000-000000000001
A1=f1000000-0000-4000-8000-000000000011
A2=f1000000-0000-4000-8000-000000000012
A3=f1000000-0000-4000-8000-000000000013
C=f2000000-0000-4000-8000-000000000001
S1=f3000000-0000-4000-8000-000000000011
S2=f3000000-0000-4000-8000-000000000012
S3=f3000000-0000-4000-8000-000000000013
TS=f4000000-0000-4000-8000-000000000001
T=f5000000-0000-4000-8000-00000000000a
N=f6000000-0000-4000-8000-000000000001
Q=f7000000-0000-4000-8000-000000000001

as_user() { # uid sql...  — one transaction as that signed-in user
  local uid="$1"; shift
  psql_ -c "begin;
    select set_config('request.jwt.claims', json_build_object('sub', '$uid', 'role', 'authenticated')::text, true);
    set local role authenticated;
    $*
    commit;"
}

cleanup() {
  psql_ -c "delete from courses where id = '$C'; delete from auth.users where id in ('$O','$A1','$A2','$A3');" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

# ------------------------------------------------------------------ fixtures
psql_ >/dev/null <<SQL || { echo "setup failed (is the local DB up with every migration?)"; exit 2; }
insert into auth.users (id, email) values
  ('$O', 'o@f1.race'), ('$A1', 'a1@f1.race'), ('$A2', 'a2@f1.race'), ('$A3', 'a3@f1.race');
insert into courses (id, name, owner_id) values ('$C', 'F1 race', '$O');
insert into students (id, course_id, name, email, user_id) values
  ('$S1', '$C', 'A1', 'a1@f1.race', '$A1'),
  ('$S2', '$C', 'A2', 'a2@f1.race', '$A2'),
  ('$S3', '$C', 'A3', 'a3@f1.race', '$A3');
insert into team_sets (id, course_id, name) values ('$TS', '$C', 'Teams');
insert into teams (id, team_set_id, name, position) values ('$T', '$TS', 'Team A', 0);
insert into team_members (team_id, student_id) values ('$T', '$S1'), ('$T', '$S2'), ('$T', '$S3');
update courses set current_team_set_id = '$TS' where id = '$C';
insert into activities (id, course_id, title, type, opens_at) values ('$N', '$C', 'F1 race', 'live', null);
SQL
as_user "$O" "insert into live_questions (id, activity_id, position, kind, stem, options) values ('$Q', '$N', 0, 'number', 'How many?', '[]');
              insert into live_keys (question_id, activity_id, answer, tolerance) values ('$Q', '$N', 5, 0);
              select start_live_team('$N');" >/dev/null
for u in "$A1" "$A2" "$A3"; do as_user "$u" "select vote_live_leader('$N', '$S2');" >/dev/null; done
leader="$(psql_ -c "select leader_id from live_team_setup where activity_id = '$N' and team_id = '$T'")"
[ "$leader" = "$S2" ] || { echo "setup failed: A2 is not the leader ($leader)"; exit 2; }
echo "setup: team of A1 A2 A3, A2 leads, nobody absent"

# --------------------------------------------------------------------- race
SERIAL=0; [ "${1:-}" = "--serial" ] && SERIAL=1
as_user "$A2" "select set_live_absences('$N', array['$S3']::uuid[], false); select pg_sleep($([ $SERIAL = 1 ] && echo 0 || echo 3));" >/dev/null &
L=$!
if [ $SERIAL = 1 ]; then wait "$L"; else sleep 1; fi
R_OUT="$(as_user "$A3" "select reopen_live_leader('$N');" 2>&1)" && R_OK=1 || R_OK=0
[ $SERIAL = 1 ] || wait "$L" || { echo "setup failed: the leader's roll was refused"; exit 2; }

absent="$(psql_ -c "select count(*) from tutorial_absences where activity_id = '$N' and student_id = '$S3'")"
leader="$(psql_ -c "select coalesce(leader_id::text, 'none') from live_team_setup where activity_id = '$N' and team_id = '$T'")"
echo "L: A2's roll marking A3 absent committed"
echo "R: A3's reopen_live_leader $([ $R_OK = 1 ] && echo 'SUCCEEDED' || echo "was refused: $(printf '%s' "${R_OUT##*ERROR:  }" | head -1)")"
echo "after: A3 absent rows = $absent, team leader = $([ "$leader" = "$S2" ] && echo A2 || echo "$leader")"

if [ $SERIAL = 1 ]; then
  if [ "$R_OK" = 0 ] && [ "$leader" = "$S2" ]; then echo "CONTROL OK: one after the other, A3 is refused and A2 still leads"; exit 0; fi
  echo "CONTROL FAILED: even one after the other, A3's reopen went through"; exit 1
fi
if [ "$R_OK" = 1 ] && [ "$absent" = 1 ] && [ "$leader" = none ]; then
  echo "REPRODUCED F1: a student marked absent took the team's leader away"
  exit 0
fi
echo "NOT REPRODUCED: the code no longer behaves as finding F1 describes"
exit 1
