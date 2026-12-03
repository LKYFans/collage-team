-- What 0062 promises: a category is a scale or measured, with a unit only the
-- owner sets; a grader types a measured category's number; that number stands
-- in for the reason when marking done, and only in a measured category; while
-- done it can't be cleared unless there's a reason; turning a measured
-- category back into a scale reopens the done gradings that relied on it.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0062_project_measurements.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0062. Everything runs in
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

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns P1 (TFs grade) and has T as a TF. Q owns P2 (TFs don't grade) and
-- has R as a TF. S is a student on P1. Z is nobody here.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'o@pj.test'),
  ('00000000-0000-4000-8000-0000000000a2', 't@pj.test'),
  ('00000000-0000-4000-8000-0000000000a3', 'q@pj.test'),
  ('00000000-0000-4000-8000-0000000000a4', 'r@pj.test'),
  ('00000000-0000-4000-8000-0000000000a5', 's@pj.test'),
  ('00000000-0000-4000-8000-0000000000a9', 'z@pj.test');

insert into courses (id, name, owner_id, tf_can_grade) values
  ('20000000-0000-4000-8000-0000000000c1', 'P1', '00000000-0000-4000-8000-0000000000a1', true),
  ('20000000-0000-4000-8000-0000000000c2', 'P2', '00000000-0000-4000-8000-0000000000a3', false);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000000c1', 'T', 't@pj.test', '00000000-0000-4000-8000-0000000000a2'),
  ('20000000-0000-4000-8000-0000000000c2', 'R', 'r@pj.test', '00000000-0000-4000-8000-0000000000a4');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-0000000000c1', 'S', 's@pj.test',
   '00000000-0000-4000-8000-0000000000a5', 1);

-- Two sets on P1 (the current one, and an older one), one on P2.
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000000d1', '20000000-0000-4000-8000-0000000000c1', 'Now'),
  ('30000000-0000-4000-8000-0000000000d2', '20000000-0000-4000-8000-0000000000c1', 'Before'),
  ('30000000-0000-4000-8000-0000000000d3', '20000000-0000-4000-8000-0000000000c2', 'Theirs');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000000e1', '30000000-0000-4000-8000-0000000000d1', 'Team 1', 0),
  ('40000000-0000-4000-8000-0000000000e2', '30000000-0000-4000-8000-0000000000d1', 'Team 2', 1),
  ('40000000-0000-4000-8000-0000000000e3', '30000000-0000-4000-8000-0000000000d2', 'Old team', 0),
  ('40000000-0000-4000-8000-0000000000e4', '30000000-0000-4000-8000-0000000000d3', 'P2 team', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000000e1', '10000000-0000-4000-8000-0000000000b1');
update courses set current_team_set_id = '30000000-0000-4000-8000-0000000000d1'
 where id = '20000000-0000-4000-8000-0000000000c1';

-- ------------------------------------------------------------ the checks
do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000000a1';
  t   uuid := '00000000-0000-4000-8000-0000000000a2';
  pj  text := '60000000-0000-4000-8000-0000000000f1';
  rob text := '70000000-0000-4000-8000-000000000001';
  run text := '70000000-0000-4000-8000-000000000002';
  t1  text := '40000000-0000-4000-8000-0000000000e1';
  t2  text := '40000000-0000-4000-8000-0000000000e2';
  done_q text;
begin
  perform pg_temp.ok(o, format($q$insert into projects (id, course_id, title)
    values (%L, '20000000-0000-4000-8000-0000000000c1', 'Fair')$q$, pj), '(a project)');
  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name) values
    (%L, %L, 0, 'Robustness'), (%L, %L, 1, 'Run duration')$q$, rob, pj, run, pj), '(two categories)');

  -- What a category is.
  perform pg_temp.eq((select kind || '|' || unit from project_categories where id = rob::uuid), 'scale|',
    'a category is a scale with no unit to begin with');
  perform pg_temp.ok(o, format($q$update project_categories set kind = 'measured', unit = 'seconds'
    where id = %L$q$, run), 'the owner makes one measured, in seconds');
  perform pg_temp.ok(t, format($q$update project_categories set kind = 'scale' where id = %L$q$, run),
    '(a TF tries to turn it back)');
  perform pg_temp.eq((select kind from project_categories where id = run::uuid), 'measured',
    'so it''s still measured');
  perform pg_temp.refused(o, format($q$update project_categories set kind = 'number' where id = %L$q$, run),
    'a category is a scale or measured, nothing else');
  perform pg_temp.refused(o, format($q$update project_categories set unit = repeat('s', 41) where id = %L$q$, run),
    'a unit is short');

  -- The number.
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, value)
    values (%L, %L, 1, %L, 4, 18.4)$q$, pj, t1, run), 'a grader types in the time with the score');
  perform pg_temp.eq((select value::text from project_scores where category_id = run::uuid and team_id = t1::uuid),
    '18.4', 'and it comes back exactly as typed');
  perform pg_temp.refused(t, format($q$update project_scores set value = 'NaN'
    where category_id = %L and team_id = %L$q$, run, t1), 'not a number isn''t a measurement');
  perform pg_temp.refused(t, format($q$update project_scores set value = 1e13
    where category_id = %L and team_id = %L$q$, run, t1), 'nor is something absurd');

  -- Done: the number stands in for the reason, in a measured category only.
  done_q := format($q$update project_gradings set grader_name = 'Will', done_at = now()
    where project_id = %L and team_id = %%L and slot = 1$q$, pj);
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, value)
    values (%L, %L, 1, %L, 5, 3)$q$, pj, t1, rob), '(Robustness scored, with a number and no reason)');
  perform pg_temp.refused(t, format(done_q, t1),
    'a scale still needs a reason, number or not', 'say why');
  perform pg_temp.ok(t, format($q$update project_scores set reason = 'Solid'
    where category_id = %L and team_id = %L$q$, rob, t1), '(so it gets one)');
  perform pg_temp.ok(t, format(done_q, t1), 'done: the measured category has its number and no reason');

  -- While done.
  perform pg_temp.refused(t, format($q$update project_scores set value = null
    where category_id = %L and team_id = %L$q$, run, t1),
    'the number can''t be cleared with no reason in its place', 'needs a score and a reason');
  perform pg_temp.ok(t, format($q$update project_scores set value = 19.1
    where category_id = %L and team_id = %L$q$, run, t1), 'but it can change');
  perform pg_temp.ok(t, format($q$update project_scores set value = null, reason = 'Timer missed it; looked about 19s'
    where category_id = %L and team_id = %L$q$, run, t1), 'or go, if a reason takes its place');
  perform pg_temp.ok(t, format($q$update project_scores set value = 19.1, reason = ''
    where category_id = %L and team_id = %L$q$, run, t1), '(back to the number alone)');

  -- A run that never finished: no number, a reason.
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason) values
    (%L, %L, 1, %L, 3, 'Fine'), (%L, %L, 1, %L, 1, 'Stalled at the ramp')$q$, pj, t2, rob, pj, t2, run),
    '(team 2: a reason and no time)');
  perform pg_temp.ok(t, format(done_q, t2), 'is done too');
  perform pg_temp.refused(t, format($q$update project_scores set reason = ''
    where category_id = %L and team_id = %L$q$, run, t2),
    'and its reason can''t go with no number to stand in', 'needs a score and a reason');

  -- Changing the category.
  perform pg_temp.ok(o, format($q$update project_categories set kind = 'measured', unit = 's' where id = %L$q$, run),
    'renaming the unit, still measured');
  perform pg_temp.eq((select count(*)::text from project_gradings where project_id = pj::uuid and done_at is not null),
    '2', 'reopens nothing');
  perform pg_temp.ok(o, format($q$update project_categories set kind = 'scale' where id = %L$q$, run),
    'the owner turns it back into a scale');
  perform pg_temp.eq((select (done_at is null)::text from project_gradings where project_id = pj::uuid and team_id = t1::uuid),
    'true', 'so the grading with only a number goes back to in progress');
  perform pg_temp.eq((select (done_at is not null)::text from project_gradings where project_id = pj::uuid and team_id = t2::uuid),
    'true', 'and the one with a reason stays done');
  perform pg_temp.eq((select value::text from project_scores where category_id = run::uuid and team_id = t1::uuid),
    '19.1', 'the number is kept, for if it''s measured again');
  perform pg_temp.refused(t, format(done_q, t1), 'which can''t be done again without a reason', 'say why');
  perform pg_temp.ok(o, format($q$update project_categories set kind = 'measured' where id = %L$q$, run),
    'measured again');
  perform pg_temp.ok(t, format(done_q, t1), 'it can be');
  perform pg_temp.ok(o, format($q$update project_categories set kind = 'scale', name = 'Run' where id = %L$q$, run),
    '(a scale again, by an update that changes more than the kind)');
  perform pg_temp.eq((select (done_at is null)::text from project_gradings where project_id = pj::uuid and team_id = t1::uuid),
    'true', 'still reopens it');
end $$;

\echo 'All 0062 checks passed.'
rollback;
