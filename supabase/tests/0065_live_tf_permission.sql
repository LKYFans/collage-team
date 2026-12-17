-- What 0065 promises: Live questions has a TF switch of its own.
--
--   npm run test:sql -- 0065
--
-- 1. The new switch starts as each class's check-in switch was, and running
--    the file again never undoes what an instructor set since.
-- 2. With only the check-in switch, a TF can't run a live session; with only
--    the live switch, they can (start team mode, add a late student, close,
--    release), and nothing else the check-in switch covers comes with it.
-- 3. A TF who runs live questions reads the absences of live sessions, not
--    of the check-in sheet, and writes none.
-- 4. A TF can't turn either switch on for themselves. Students and people
--    outside the class can't run a session; the instructor always can.
-- 5. No live session function still asks the check-in permission.
--
-- LOCAL DATABASE ONLY. Everything runs in one transaction that is rolled
-- back, and each check runs as the `authenticated` role with that person's
-- JWT claims.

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

create function pg_temp.sees(uid uuid, q text, want int, label text) returns void language plpgsql as $$
declare got int;
begin
  perform pg_temp.as_user(uid);
  execute 'select count(*) from (' || q || ') x' into got;
  perform pg_temp.as_admin();
  if got is distinct from want then
    raise exception 'FAIL  % — saw % rows, expected %', label, got, want;
  end if;
  raise notice 'ok    % (% rows)', label, got;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

-- ------------------------------------------ 1. starts as the check-in switch
-- As if the column had never been made: two classes, one with TFs running
-- check-ins and one without, then the migration.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@live-perm.test');
alter table courses drop column tf_can_run_live;
insert into courses (id, name, owner_id, tf_can_checkin) values
  ('20000000-0000-4000-8000-0000000000a1', 'Checks in', '00000000-0000-4000-8000-000000000001', true),
  ('20000000-0000-4000-8000-0000000000a2', 'Doesn''t',  '00000000-0000-4000-8000-000000000001', false);
\ir ../migrations/0065_live_tf_permission.sql

do $$ begin
  perform pg_temp.eq((select tf_can_run_live::text from courses where id = '20000000-0000-4000-8000-0000000000a1'),
    'true', 'a class whose TFs run check-ins lets them run live questions too');
  perform pg_temp.eq((select tf_can_run_live::text from courses where id = '20000000-0000-4000-8000-0000000000a2'),
    'false', 'a class whose TFs don''t, doesn''t');
end $$;

-- The instructor changes them; running the file again leaves that alone.
update courses set tf_can_run_live = not tf_can_run_live
 where id in ('20000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-0000000000a2');
\ir ../migrations/0065_live_tf_permission.sql
do $$ begin
  perform pg_temp.eq((select string_agg(tf_can_run_live::text, ',' order by id) from courses
                       where id in ('20000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-0000000000a2')),
    'false,true', 'running the file again keeps what the instructor set');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C, T is its TF. S1 and S2 are on Team 1, S3 on no team yet. Z is
-- nobody. L1, L2 and L3 are live sessions, K a check-in.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000002', 't@live-perm.test'),
  ('00000000-0000-4000-8000-000000000011', 's1@live-perm.test'),
  ('00000000-0000-4000-8000-000000000012', 's2@live-perm.test'),
  ('00000000-0000-4000-8000-000000000013', 's3@live-perm.test'),
  ('00000000-0000-4000-8000-000000000099', 'z@live-perm.test');
insert into courses (id, name, owner_id, tf_can_checkin, tf_can_run_live, tf_can_grade) values
  ('20000000-0000-4000-8000-000000000001', 'C', '00000000-0000-4000-8000-000000000001', false, false, false);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-000000000001', 'T', 't@live-perm.test', '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'S1', 's1@live-perm.test', '00000000-0000-4000-8000-000000000011'),
  ('10000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'S2', 's2@live-perm.test', '00000000-0000-4000-8000-000000000012'),
  ('10000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000001', 'S3', 's3@live-perm.test', '00000000-0000-4000-8000-000000000013');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Teams');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'Team 1', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011'),
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012');
update courses set current_team_set_id = '30000000-0000-4000-8000-000000000001'
 where id = '20000000-0000-4000-8000-000000000001';
insert into activities (id, course_id, title, type, opens_at) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'L1', 'live', null),
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'L2', 'live', null),
  ('50000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'L3', 'live', null);
insert into activities (id, course_id, title) values
  ('50000000-0000-4000-8000-0000000000c1', '20000000-0000-4000-8000-000000000001', 'K');
-- One absence on L1 and one on K.
insert into activity_rosters (activity_id, team_id, student_id) values
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011'),
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012');
insert into tutorial_absences (activity_id, team_id, student_id) values
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012'),
  ('50000000-0000-4000-8000-0000000000c1', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012');

-- ------------------------------------------------------------ the checks
do $$
declare
  O   uuid := '00000000-0000-4000-8000-000000000001';
  T   uuid := '00000000-0000-4000-8000-000000000002';
  S1  uuid := '00000000-0000-4000-8000-000000000011';
  Z   uuid := '00000000-0000-4000-8000-000000000099';
  C   text := '''20000000-0000-4000-8000-000000000001''';
  L1  text := '''50000000-0000-4000-8000-000000000001''';
  L2  text := '''50000000-0000-4000-8000-000000000002''';
  L3  text := '''50000000-0000-4000-8000-000000000003''';
  K   text := '''50000000-0000-4000-8000-0000000000c1''';
  S3  text := '''10000000-0000-4000-8000-000000000013''';
  T1  text := '''40000000-0000-4000-8000-000000000001''';
  cid uuid := '20000000-0000-4000-8000-000000000001';
  bad text;
begin
  -- 2. neither switch
  perform pg_temp.refused(T, 'select start_live_team(' || L1 || ')', 'with neither switch a TF can''t start a session', 'runs live questions');
  perform pg_temp.sees(T, 'select 1 from tutorial_absences', 0, 'with neither switch a TF reads no absences');

  -- 2. the check-in switch alone
  update courses set tf_can_checkin = true where id = '20000000-0000-4000-8000-000000000001';
  perform pg_temp.refused(T, 'select start_live_team(' || L1 || ')', 'the check-in switch alone doesn''t start a session', 'runs live questions');
  perform pg_temp.refused(T, 'select release_live_individual(' || L2 || ')', 'nor release one', 'runs live questions');
  perform pg_temp.refused(T, format('select add_live_member(%s, %s, %s)', L1, S3, T1), 'nor add someone to a team', 'runs live questions');
  perform pg_temp.ok(T, 'update courses set live_week = 1 where id = ' || C, 'it still covers the live week');
  perform pg_temp.eq((select live_week::text from courses where id = cid), '1', '(the live week moved)');
  perform pg_temp.sees(T, 'select 1 from tutorial_absences', 2, 'and the check-in sheet''s absences');

  -- 4. a TF can't give themselves the other switch
  perform pg_temp.refused(T, 'update courses set tf_can_run_live = true where id = ' || C,
    'a TF who runs check-ins can''t turn the live switch on', 'live week');

  -- 2. the live switch alone
  update courses set tf_can_checkin = false, tf_can_run_live = true where id = '20000000-0000-4000-8000-000000000001';
  perform pg_temp.ok(T, 'select start_live_team(' || L1 || ')', 'the live switch alone starts team mode');
  perform pg_temp.ok(T, format('select add_live_member(%s, %s, %s)', L1, S3, T1), 'adds a late student to a team');
  perform pg_temp.ok(T, 'select close_live(' || L1 || ')', 'closes the session');
  perform pg_temp.ok(T, 'select release_live_individual(' || L2 || ')', 'releases a session without team mode');
  perform pg_temp.eq((select string_agg(phase, ',' order by activity_id) from live_state
                       where activity_id in ('50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002')), 'closed,closed', '(both sessions closed)');

  -- 2. and nothing the check-in switch covers comes with it
  perform pg_temp.ok(T, 'update courses set live_week = 2 where id = ' || C, '(a TF tries to move the live week)');
  perform pg_temp.eq((select live_week::text from courses where id = cid), '1', 'the live switch doesn''t cover the live week');
  perform pg_temp.ok(T, 'update activities set opens_at = now() + interval ''1 day'' where id = ' || L3, '(a TF tries to hide L3)');
  perform pg_temp.eq((select (opens_at is null)::text from activities where id = '50000000-0000-4000-8000-000000000003'), 'true',
    'nor making a session visible or hidden, which stays with the instructor');

  -- 3. attendance
  perform pg_temp.sees(T, 'select 1 from tutorial_absences where activity_id = ' || L1, 1, 'a TF who runs live questions reads a live session''s absences');
  perform pg_temp.sees(T, 'select 1 from tutorial_absences where activity_id = ' || K, 0, 'but not the check-in sheet''s');
  perform pg_temp.refused(T, format('insert into tutorial_absences (activity_id, team_id, student_id) values (%s, %s, %s)', L1, T1, S3),
    'and writes no absences');

  -- 4. a TF can't give themselves the check-in switch either (no rows to update)
  perform pg_temp.ok(T, 'update courses set tf_can_checkin = true where id = ' || C, '(a TF tries to turn check-ins on)');
  perform pg_temp.eq((select tf_can_checkin::text from courses where id = cid), 'false', 'a TF who runs live questions can''t turn check-ins on');

  -- 4. students, outsiders, the instructor
  perform pg_temp.refused(S1, 'select start_live_team(' || L3 || ')', 'a student can''t start a session', 'runs live questions');
  perform pg_temp.refused(Z, 'select start_live_team(' || L3 || ')', 'someone outside the class can''t', 'runs live questions');
  update courses set tf_can_run_live = false where id = '20000000-0000-4000-8000-000000000001';
  perform pg_temp.ok(O, 'select start_live_team(' || L3 || ')', 'the instructor can, whatever the switches say');

  -- 5. the schema
  select string_agg(p.oid::regprocedure::text, ', ') into bad
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('start_live_team', 'close_live', 'add_live_member', 'release_live_individual')
     and (p.prosrc like '%can_run_checkins_course%' or p.prosrc not like '%can_run_live_course%');
  if bad is not null then
    raise exception 'FAIL  still asking the check-in permission: %', bad;
  end if;
  raise notice 'ok    every live session function asks the live permission';
end $$;

-- Signed-out callers can't ask whose class it is.
do $$
declare got text;
begin
  begin
    set local role anon;
    perform can_run_live_course('20000000-0000-4000-8000-000000000001');
    got := null;
  exception when others then
    got := sqlerrm;
  end;
  reset role;
  if got is null or got not ilike '%permission denied%' then
    raise exception 'FAIL  anon can call can_run_live_course (%)', coalesce(got, 'allowed');
  end if;
  raise notice 'ok    anon can''t call can_run_live_course (refused: %)', got;
end $$;

rollback;
