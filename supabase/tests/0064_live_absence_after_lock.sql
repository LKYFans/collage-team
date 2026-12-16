-- What 0064 promises: a student marked absent — by the leader's roll or on
-- the sheet — is refused by every leader RPC (vote, confirm, the roll,
-- reopen), and the refused call changes nothing. 0064 moves that check after
-- the team's lock; this file shows it still refuses, one call at a time.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0064_live_absence_after_lock.sql
--
-- The race 0064 fixes needs two connections, which a test in one
-- transaction can't have: .claude/skills/verify-live-team-leader/race/
-- reopen-while-marked-absent.sh runs it.
--
-- LOCAL DATABASE ONLY, after every migration through 0064. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.

\set ON_ERROR_STOP 1
begin;

-- --------------------------------------------------------------- harness
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.ok(uid uuid, q text, label text) returns void language plpgsql as $$
begin
  perform pg_temp.as_user(uid);
  execute q;
  perform pg_temp.as_admin();
  raise notice 'ok    %', label;
exception when others then
  perform pg_temp.as_admin();
  raise exception 'FAIL  % — unexpected error: %', label, sqlerrm;
end $$;

create function pg_temp.refused(uid uuid, q text, label text, want text default null) returns void
language plpgsql as $$
declare got text;
begin
  begin
    perform pg_temp.as_user(uid);
    execute q;
    got := null;
  exception when others then
    got := sqlerrm;
  end;
  perform pg_temp.as_admin();
  if got is null then
    raise exception 'FAIL  % — it was allowed', label;
  end if;
  if want is not null and got not ilike '%' || want || '%' then
    raise exception 'FAIL  % — refused, but for the wrong reason: %', label, got;
  end if;
  raise notice 'ok    % (refused: %)', label, got;
end $$;

create function pg_temp.sees(uid uuid, q text, n int, label text) returns void language plpgsql as $$
declare c int;
begin
  perform pg_temp.as_user(uid);
  execute format('select count(*) from (%s) t', q) into c;
  perform pg_temp.as_admin();
  if c <> n then
    raise exception 'FAIL  % — saw % rows, expected %', label, c, n;
  end if;
  raise notice 'ok    % (% rows)', label, c;
end $$;

-- ------------------------------------------------------------- fixtures
-- O instructor; A1 A2 A3 on team A.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@lockfirst.test'),
  ('00000000-0000-4000-8000-000000000011', 'a1@lockfirst.test'),
  ('00000000-0000-4000-8000-000000000012', 'a2@lockfirst.test'),
  ('00000000-0000-4000-8000-000000000013', 'a3@lockfirst.test');

insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-000000000001', 'Lock-first course', '00000000-0000-4000-8000-000000000001');

insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'A1', 'a1@lockfirst.test', '00000000-0000-4000-8000-000000000011'),
  ('10000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'A2', 'a2@lockfirst.test', '00000000-0000-4000-8000-000000000012'),
  ('10000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000001', 'A3', 'a3@lockfirst.test', '00000000-0000-4000-8000-000000000013');

insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Teams');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-00000000000a', '30000000-0000-4000-8000-000000000001', 'Team A', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000011'),
  ('40000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000012'),
  ('40000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000013');
update courses set current_team_set_id = '30000000-0000-4000-8000-000000000001'
 where id = '20000000-0000-4000-8000-000000000001';

insert into activities (id, course_id, title, type, opens_at) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Lock-first N', 'live', null);

-- ------------------------------------------------------------ the checks
do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  A3 uuid := '00000000-0000-4000-8000-000000000013';
  N  text := '''50000000-0000-4000-8000-000000000001''';
  sA1 text := '''10000000-0000-4000-8000-000000000011''';
  sA2 text := '''10000000-0000-4000-8000-000000000012''';
  sA3 text := '''10000000-0000-4000-8000-000000000013''';
  tA text := '''40000000-0000-4000-8000-00000000000a''';
  absent text := 'marked absent';
begin
  perform pg_temp.ok(O, format($q$
    insert into live_questions (id, activity_id, position, kind, stem, options) values
      ('60000000-0000-4000-8000-000000000001', %s, 0, 'number', 'How many?', '[]');
  $q$, N), 'the owner writes a question');
  perform pg_temp.refused(A1, format('select reopen_live_leader(%s)', N), 'before team mode: the same refusal as before 0064', 'isn''t running');
  perform pg_temp.ok(O, 'select start_live_team(' || N || ')', 'the owner starts team mode on N');

  -- ---- the roll marks A3 absent: A3 is refused by every leader RPC
  perform pg_temp.ok(A1, format('select vote_live_leader(%s, %s)', N, sA1), 'A1 votes A1');
  perform pg_temp.ok(A2, format('select vote_live_leader(%s, %s)', N, sA1), 'A2 votes A1');
  perform pg_temp.ok(A3, format('select vote_live_leader(%s, %s)', N, sA1), 'A3 votes A1: A1 leads');
  perform pg_temp.ok(A1, format('select set_live_absences(%s, array[%s]::uuid[], false)', N, sA3), 'A1 taps A3 absent on the roll');

  perform pg_temp.refused(A3, format('select reopen_live_leader(%s)', N), 'A3, marked absent by the roll, can''t reopen the vote', absent);
  perform pg_temp.refused(A3, format('select vote_live_leader(%s, %s)', N, sA3), 'nor vote', absent);
  perform pg_temp.refused(A3, format('select confirm_live_leader(%s)', N), 'nor confirm', absent);
  perform pg_temp.refused(A3, format('select set_live_absences(%s, ''{}''::uuid[], false)', N), 'nor take the roll', absent);
  perform pg_temp.sees(A1, 'select 1 from live_team_setup where team_id = ' || tA || ' and leader_id = ' || sA1, 1, 'A1 still leads');
  perform pg_temp.sees(A1, 'select 1 from live_leader_votes where team_id = ' || tA, 3, 'and every vote is still there');
  perform pg_temp.sees(A1, 'select 1 from tutorial_absences where student_id = ' || sA3, 1, 'and A3 is still out');

  -- ---- the sheet marks A2 absent: the same
  perform pg_temp.ok(O, format('insert into tutorial_absences (activity_id, team_id, student_id) values (%s, %s, %s)', N, tA, sA2),
    'the instructor marks A2 absent on the sheet');
  perform pg_temp.refused(A2, format('select reopen_live_leader(%s)', N), 'A2, marked absent on the sheet, can''t reopen the vote', absent);
  perform pg_temp.sees(A1, 'select 1 from live_team_setup where team_id = ' || tA || ' and leader_id = ' || sA1, 1, 'A1 still leads');

  -- ---- someone who is there still can
  perform pg_temp.ok(A1, format('select reopen_live_leader(%s)', N), 'A1, who is there, reopens the vote');
  perform pg_temp.sees(A1, 'select 1 from live_team_setup where team_id = ' || tA || ' and leader_id is null', 1, 'team A has no leader');
  perform pg_temp.ok(A1, format('select vote_live_leader(%s, %s)', N, sA1), 'A1 votes A1: the only one there, A1 leads again');
  perform pg_temp.sees(A2, 'select 1 from live_team_setup where team_id = ' || tA || ' and leader_id = ' || sA1, 1, 'A1 leads team A');
end $$;

-- Who may call what: still an internal helper.
do $$
begin
  if has_function_privilege('anon', 'live_team_caller(uuid)', 'execute')
     or has_function_privilege('authenticated', 'live_team_caller(uuid)', 'execute') then
    raise exception 'FAIL  a client can call live_team_caller directly';
  end if;
  raise notice 'ok    live_team_caller is for the RPCs only';
end $$;

\echo 'All live absence-after-lock checks passed.'
rollback;
