#!/usr/bin/env bash
# Finding F1, on the real database: a student the roll has just marked absent
# must not be able to reopen the team's vote. Before 0064 they could, because
# live_team_caller checked absence BEFORE the team's live_team_setup lock was
# taken; 0064 takes the lock first. This is the regression check for that.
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
#   R  1 s later, A3 presses Change leader: reopen_live_leader waits on L's
#      lock. Before 0064 it had already passed the absence check (L had not
#      committed) and went on to clear the leader; since 0064 it checks after
#      the lock, sees L's absence, and is refused.
#
# Exit 0 = OK: R waited on L's lock and was refused, A2 still leads.
# Exit 1 = REPRODUCED F1: R cleared the leader (0064 is missing or undone).
# Exit 2 = setup failed, or R never waited on L (the race wasn't exercised).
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
r_start=$(date +%s%N)
R_OUT="$(as_user "$A3" "select reopen_live_leader('$N');" 2>&1)" && R_OK=1 || R_OK=0
r_ms=$(( ($(date +%s%N) - r_start) / 1000000 ))
[ $SERIAL = 1 ] || wait "$L" || { echo "setup failed: the leader's roll was refused"; exit 2; }

absent="$(psql_ -c "select count(*) from tutorial_absences where activity_id = '$N' and student_id = '$S3'")"
leader="$(psql_ -c "select coalesce(leader_id::text, 'none') from live_team_setup where activity_id = '$N' and team_id = '$T'")"
echo "L: A2's roll marking A3 absent committed"
echo "R: A3's reopen_live_leader $([ $R_OK = 1 ] && echo 'SUCCEEDED' || echo "was refused: $(printf '%s' "${R_OUT##*ERROR:  }" | head -1)") after ${r_ms} ms"
echo "after: A3 absent rows = $absent, team leader = $([ "$leader" = "$S2" ] && echo A2 || echo "$leader")"

if [ $SERIAL = 1 ]; then
  if [ "$R_OK" = 0 ] && [ "$leader" = "$S2" ]; then echo "CONTROL OK: one after the other, A3 is refused and A2 still leads"; exit 0; fi
  echo "CONTROL FAILED: even one after the other, A3's reopen went through"; exit 1
fi
# L holds its lock about 2 s past R's start; a quicker R never met it.
[ "$r_ms" -ge 1500 ] || { echo "setup failed: R took ${r_ms} ms, so it never waited on L's lock (the race wasn't exercised)"; exit 2; }
if [ "$R_OK" = 1 ] && [ "$absent" = 1 ] && [ "$leader" = none ]; then
  echo "REPRODUCED F1: a student marked absent took the team's leader away"
  exit 1
fi
if [ "$R_OK" = 0 ] && [ "$absent" = 1 ] && [ "$leader" = "$S2" ]; then
  echo "OK: A3 waited for the roll, saw it, and was refused; A2 still leads"
  exit 0
fi
echo "UNEXPECTED: neither F1 nor the fixed behaviour (see the lines above)"
exit 1
