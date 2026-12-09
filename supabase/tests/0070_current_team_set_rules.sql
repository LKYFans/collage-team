-- What 0070 promises about courses.current_team_set_id: a course's first team
-- set becomes its current set when it is made, so a student on one of its
-- teams is on a team everywhere (the Progress tab and Collage Capture
-- included); a set made later is not put in use until someone chooses it;
-- clearing the current set, or deleting it, falls back to currentSetOf()'s
-- pick (the first whole-session set, else the newest), and only a course with
-- no sets has none; the backfill gives every course that was left without one
-- that same pick, and leaves a choice already made alone; nobody calls the
-- pick directly.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0070_current_team_set_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0070. Everything runs in
-- one transaction that is rolled back; it re-runs 0070 inside it to check the
-- backfill. Owner and student checks run as the `authenticated` role with
-- that person's JWT claims.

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
  if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
  execute q;
  perform pg_temp.as_admin();
  raise notice 'ok    %', label;
exception when others then
  perform pg_temp.as_admin();
  raise exception 'FAIL  % — unexpected error: %', label, sqlerrm;
end $$;

/** Refused, for this person (null: the database owner, which RLS doesn't apply to). */
create function pg_temp.refused(uid uuid, q text, label text, want text default null) returns void
language plpgsql as $$
declare got text;
begin
  begin
    if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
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

/** A scalar query's answer, as this person (null: the database owner). */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
  execute q into r;
  perform pg_temp.as_admin();
  return r;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

/** A course's current set, read as the database owner. */
create function pg_temp.cur(cid uuid) returns text language sql as $$
  select current_team_set_id::text from courses where id = cid;
$$;

-- ------------------------------------------------------------- fixtures
-- O owns C1–C4. S1 is a student on C1. C2 and C3 each have an activity.
insert into auth.users (id, email) values
  ('a7000000-0000-4000-8000-000000000001', 'o@set.test'),
  ('a7000000-0000-4000-8000-000000000005', 's1@set.test');

insert into courses (id, name, owner_id) values
  ('c7000000-0000-4000-8000-000000000001', 'C1', 'a7000000-0000-4000-8000-000000000001'),
  ('c7000000-0000-4000-8000-000000000002', 'C2', 'a7000000-0000-4000-8000-000000000001'),
  ('c7000000-0000-4000-8000-000000000003', 'C3', 'a7000000-0000-4000-8000-000000000001'),
  ('c7000000-0000-4000-8000-000000000004', 'C4', 'a7000000-0000-4000-8000-000000000001');
insert into students (id, course_id, name, email, user_id, position) values
  ('b7000000-0000-4000-8000-000000000001', 'c7000000-0000-4000-8000-000000000001', 'S1', 's1@set.test',
   'a7000000-0000-4000-8000-000000000005', 1);
insert into activities (id, course_id, title) values
  ('57000000-0000-4000-8000-000000000002', 'c7000000-0000-4000-8000-000000000002', 'Week 1'),
  ('57000000-0000-4000-8000-000000000003', 'c7000000-0000-4000-8000-000000000003', 'Week 1');

-- ------------------------------------------------- C1: made, chosen, deleted
do $$
declare
  o   uuid := 'a7000000-0000-4000-8000-000000000001';
  s1  uuid := 'a7000000-0000-4000-8000-000000000005';
  sid uuid := 'b7000000-0000-4000-8000-000000000001';
  c1  uuid := 'c7000000-0000-4000-8000-000000000001';
  w1  uuid := 'd7000000-0000-4000-8000-000000000011';
  w2  uuid := 'd7000000-0000-4000-8000-000000000012';
begin
  perform pg_temp.eq(pg_temp.cur(c1), null, 'a course with no sets has no current set');

  perform pg_temp.ok(o, format($q$insert into team_sets (id, course_id, name, created_at) values (%L, %L, 'Whole session', now() - interval '2 days')$q$, w1, c1),
    'the owner makes the course''s first set');
  perform pg_temp.eq(pg_temp.cur(c1), w1::text, 'and it is the current set');

  insert into teams (id, team_set_id, name, position) values ('e7000000-0000-4000-8000-000000000011', w1, 'Team 1', 0);
  insert into team_members (team_id, student_id) values ('e7000000-0000-4000-8000-000000000011', sid);
  perform pg_temp.eq(pg_temp.val(s1, format('select current_team_set_id::text from courses where id = %L', c1)), w1::text,
    'a student on the course reads it as the current set');
  perform pg_temp.eq(pg_temp.val(null, format('select capture_team_of(%L)::text', sid)), 'e7000000-0000-4000-8000-000000000011',
    'Collage Capture finds the student''s team in it');
  perform pg_temp.ok(s1, format('select capture_new_link_code(%L)', sid), 'so the student can link Collage Capture');

  perform pg_temp.ok(o, format($q$insert into team_sets (id, course_id, name, created_at) values (%L, %L, 'Next', now() - interval '1 day')$q$, w2, c1),
    'the owner makes a second set');
  perform pg_temp.eq(pg_temp.cur(c1), w1::text, 'which is not put in use by itself');

  perform pg_temp.ok(o, format('update courses set current_team_set_id = %L where id = %L', w2, c1), '"Use these teams now"');
  perform pg_temp.eq(pg_temp.cur(c1), w2::text, 'moves the class onto it');

  perform pg_temp.ok(o, format('delete from team_sets where id = %L', w2), 'the owner deletes the set in use');
  perform pg_temp.eq(pg_temp.cur(c1), w1::text, 'and the class falls back to the first whole-session set, not to none');

  perform pg_temp.ok(o, format('update courses set current_team_set_id = null where id = %L', c1), 'clearing the current set');
  perform pg_temp.eq(pg_temp.cur(c1), w1::text, 'falls back the same way');

  perform pg_temp.ok(o, format('delete from team_sets where id = %L', w1), 'the owner deletes the last set');
  perform pg_temp.eq(pg_temp.cur(c1), null, 'and a course with no sets has no current set again');
  perform pg_temp.refused(s1, format('select capture_new_link_code(%L)', sid), 'nor a student a team to link with', 'not on a team');
end $$;

-- ------------------------------------------ C2: the first set is an activity's
do $$
declare
  o    uuid := 'a7000000-0000-4000-8000-000000000001';
  c2   uuid := 'c7000000-0000-4000-8000-000000000002';
  aset uuid := 'd7000000-0000-4000-8000-000000000021';
  wset uuid := 'd7000000-0000-4000-8000-000000000022';
begin
  perform pg_temp.ok(o, format($q$insert into team_sets (id, course_id, activity_id, name) values (%L, %L, '57000000-0000-4000-8000-000000000002', 'Week 1 only')$q$, aset, c2),
    'a course''s first set is for one activity');
  perform pg_temp.eq(pg_temp.cur(c2), aset::text, 'it is the current set');
  perform pg_temp.ok(o, format($q$insert into team_sets (id, course_id, name) values (%L, %L, 'Whole session')$q$, wset, c2),
    'a whole-session set made after it');
  perform pg_temp.eq(pg_temp.cur(c2), aset::text, 'doesn''t take over by itself');
end $$;

-- ----------------------------------------------- C3: a course 0070 never saw
-- Made with the trigger off, as before 0070: three sets, no current one.
alter table team_sets disable trigger trg_first_team_set_is_current;
insert into team_sets (id, course_id, activity_id, name, created_at) values
  ('d7000000-0000-4000-8000-000000000031', 'c7000000-0000-4000-8000-000000000003', '57000000-0000-4000-8000-000000000003', 'Week 1 only', now() - interval '3 days'),
  ('d7000000-0000-4000-8000-000000000032', 'c7000000-0000-4000-8000-000000000003', null, 'First whole session', now() - interval '2 days'),
  ('d7000000-0000-4000-8000-000000000033', 'c7000000-0000-4000-8000-000000000003', null, 'Newer whole session', now() - interval '1 day');
alter table team_sets enable trigger trg_first_team_set_is_current;
do $$ begin
  perform pg_temp.eq(pg_temp.cur('c7000000-0000-4000-8000-000000000003'), null, 'a course left without a current set, as before 0070');
end $$;

\ir ../migrations/0070_current_team_set_always.sql

do $$
declare
  o  uuid := 'a7000000-0000-4000-8000-000000000001';
  s1 uuid := 'a7000000-0000-4000-8000-000000000005';
begin
  perform pg_temp.eq(pg_temp.cur('c7000000-0000-4000-8000-000000000003'), 'd7000000-0000-4000-8000-000000000032',
    'the backfill gives it the first whole-session set, as currentSetOf() did');
  perform pg_temp.eq(pg_temp.cur('c7000000-0000-4000-8000-000000000002'), 'd7000000-0000-4000-8000-000000000021',
    'and leaves a course''s current set alone');
  perform pg_temp.eq(pg_temp.cur('c7000000-0000-4000-8000-000000000004'), null, 'a course with no sets still has none');

  perform pg_temp.ok(o, $q$delete from courses where id = 'c7000000-0000-4000-8000-000000000003'$q$,
    'a course with sets can still be deleted');
  perform pg_temp.refused(s1, $q$select default_team_set('c7000000-0000-4000-8000-000000000001')$q$,
    'nobody calls the pick directly', 'permission denied');
end $$;

rollback;
