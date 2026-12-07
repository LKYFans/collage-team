-- What 0063 promises: a student on the course reads its projects, and
-- nothing graded; the rubric only once a project is released; only the owner
-- releases; project_results gives a student nothing until release, then only
-- their own team's done gradings, numbered rather than named; hiding the
-- results again takes them, and the rubric, back.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0063_project_release.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0063. Everything runs in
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

/** project_results(pid) as this person, for eq() to look at. */
create function pg_temp.results(uid uuid, pid uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(uid);
  r := project_results(pid);
  perform pg_temp.as_admin();
  return r;
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C1 (TFs grade) and has T as a TF. On C1: S1 on Team 1, S2 on Team 2,
-- S3 on no team. X is a student on C2 only. Z is nobody here.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'o@pr.test'),
  ('00000000-0000-4000-8000-0000000000a2', 't@pr.test'),
  ('00000000-0000-4000-8000-0000000000a5', 's1@pr.test'),
  ('00000000-0000-4000-8000-0000000000a6', 's2@pr.test'),
  ('00000000-0000-4000-8000-0000000000a7', 's3@pr.test'),
  ('00000000-0000-4000-8000-0000000000a8', 'x@pr.test'),
  ('00000000-0000-4000-8000-0000000000a9', 'z@pr.test');

insert into courses (id, name, owner_id, tf_can_grade) values
  ('20000000-0000-4000-8000-0000000000c1', 'C1', '00000000-0000-4000-8000-0000000000a1', true),
  ('20000000-0000-4000-8000-0000000000c2', 'C2', '00000000-0000-4000-8000-0000000000a1', true);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000000c1', 'T', 't@pr.test', '00000000-0000-4000-8000-0000000000a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-0000000000c1', 'S1', 's1@pr.test',
   '00000000-0000-4000-8000-0000000000a5', 1),
  ('10000000-0000-4000-8000-0000000000b2', '20000000-0000-4000-8000-0000000000c1', 'S2', 's2@pr.test',
   '00000000-0000-4000-8000-0000000000a6', 2),
  ('10000000-0000-4000-8000-0000000000b3', '20000000-0000-4000-8000-0000000000c1', 'S3', 's3@pr.test',
   '00000000-0000-4000-8000-0000000000a7', 3),
  ('10000000-0000-4000-8000-0000000000b8', '20000000-0000-4000-8000-0000000000c2', 'X', 'x@pr.test',
   '00000000-0000-4000-8000-0000000000a8', 1);

-- Two sets on C1: the current one, and an older one S1 was on a team in.
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000000d1', '20000000-0000-4000-8000-0000000000c1', 'Now'),
  ('30000000-0000-4000-8000-0000000000d2', '20000000-0000-4000-8000-0000000000c1', 'Before');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000000e1', '30000000-0000-4000-8000-0000000000d1', 'Team 1', 0),
  ('40000000-0000-4000-8000-0000000000e2', '30000000-0000-4000-8000-0000000000d1', 'Team 2', 1),
  ('40000000-0000-4000-8000-0000000000e3', '30000000-0000-4000-8000-0000000000d2', 'Old team', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000000e1', '10000000-0000-4000-8000-0000000000b1'),
  ('40000000-0000-4000-8000-0000000000e2', '10000000-0000-4000-8000-0000000000b2'),
  ('40000000-0000-4000-8000-0000000000e3', '10000000-0000-4000-8000-0000000000b1');
update courses set current_team_set_id = '30000000-0000-4000-8000-0000000000d1'
 where id = '20000000-0000-4000-8000-0000000000c1';

-- ------------------------------------------------------------ the checks
do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000000a1';
  t   uuid := '00000000-0000-4000-8000-0000000000a2';
  s1  uuid := '00000000-0000-4000-8000-0000000000a5';
  s2  uuid := '00000000-0000-4000-8000-0000000000a6';
  s3  uuid := '00000000-0000-4000-8000-0000000000a7';
  x   uuid := '00000000-0000-4000-8000-0000000000a8';
  z   uuid := '00000000-0000-4000-8000-0000000000a9';
  pj  text := '60000000-0000-4000-8000-0000000000f1';
  rob text := '70000000-0000-4000-8000-000000000001';
  run text := '70000000-0000-4000-8000-000000000002';
  t1  text := '40000000-0000-4000-8000-0000000000e1';
  t2  text := '40000000-0000-4000-8000-0000000000e2';
  r   jsonb;
begin
  -- A project with a scale and a measured category.
  perform pg_temp.ok(o, format($q$insert into projects (id, course_id, title)
    values (%L, '20000000-0000-4000-8000-0000000000c1', 'Fair')$q$, pj), '(a project)');
  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name, kind, unit) values
    (%L, %L, 0, 'Robustness', 'scale', ''), (%L, %L, 1, 'Run', 'measured', 'seconds')$q$, rob, pj, run, pj),
    '(two categories)');

  -- Team 1: Will done in slot 1, someone partway in slot 2, Ana done in slot 3.
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason, value) values
    (%L, %L, 1, %L, 4, 'Held up', null), (%L, %L, 1, %L, 5, '', 18.4)$q$, pj, t1, rob, pj, t1, run),
    '(slot 1 scored)');
  perform pg_temp.ok(t, format($q$update project_gradings set grader_name = 'Will', done_at = now()
    where project_id = %L and team_id = %L and slot = 1$q$, pj, t1), '(and done)');
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason) values
    (%L, %L, 2, %L, 1, 'Half-written')$q$, pj, t1, rob), '(slot 2 in progress)');
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason, value) values
    (%L, %L, 3, %L, 2, 'Wobbled', null), (%L, %L, 3, %L, 4, 'Close call', 18.9)$q$, pj, t1, rob, pj, t1, run),
    '(slot 3 scored)');
  perform pg_temp.ok(t, format($q$update project_gradings set grader_name = 'Ana', done_at = now()
    where project_id = %L and team_id = %L and slot = 3$q$, pj, t1), '(and done)');
  -- Team 2: one done grading.
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason, value) values
    (%L, %L, 1, %L, 3, 'Fine', null), (%L, %L, 1, %L, 1, 'Stalled', null)$q$, pj, t2, rob, pj, t2, run),
    '(team 2 scored)');
  perform pg_temp.ok(t, format($q$update project_gradings set grader_name = 'Will', done_at = now()
    where project_id = %L and team_id = %L and slot = 1$q$, pj, t2), '(and done)');

  -- What a student reads straight from the tables.
  perform pg_temp.sees(s1, 'select 1 from projects', 1, 'a student on the course reads its project');
  perform pg_temp.sees(s1, 'select 1 from project_categories', 0, 'but not its rubric, before release');
  perform pg_temp.sees(s1, 'select 1 from project_gradings', 0, 'but no gradings');
  perform pg_temp.sees(s1, 'select 1 from project_scores', 0, 'and no scores');
  perform pg_temp.sees(x, 'select 1 from projects', 0, 'a student on another course reads none of it');
  perform pg_temp.sees(x, 'select 1 from project_categories', 0, '(nor its rubric)');
  perform pg_temp.sees(z, 'select 1 from projects', 0, 'nor does somebody on no course');
  perform pg_temp.sees(t, 'select 1 from project_scores', 7, 'the TF still reads every score');

  -- Who releases.
  perform pg_temp.ok(s1, format($q$update projects set released_at = now() where id = %L$q$, pj),
    '(a student tries to release it)');
  perform pg_temp.eq((select (released_at is null)::text from projects where id = pj::uuid), 'true',
    'so it isn''t released');
  perform pg_temp.ok(t, format($q$update projects set released_at = now() where id = %L$q$, pj),
    '(a TF tries to release it)');
  perform pg_temp.eq((select (released_at is null)::text from projects where id = pj::uuid), 'true',
    'still not released: only the instructor does that');

  -- Before release.
  perform pg_temp.eq(pg_temp.results(s1, pj::uuid)::text, '{"released": false}',
    'before release, a student gets nothing but that');
  perform pg_temp.refused(x, format('select project_results(%L)', pj),
    'a student on another course can''t ask', 'isn''t available');
  perform pg_temp.refused(z, format('select project_results(%L)', pj),
    'nor can somebody on no course', 'isn''t available');
  perform pg_temp.refused(s1, $q$select project_results('60000000-0000-4000-8000-0000000000ff')$q$,
    'a project that isn''t there reads the same', 'isn''t available');

  -- Released.
  perform pg_temp.ok(o, format($q$update projects set released_at = now() where id = %L$q$, pj),
    'the instructor releases it');
  perform pg_temp.sees(s1, 'select 1 from projects where released_at is not null', 1,
    'and a student can see that it is');
  perform pg_temp.sees(s1, 'select 1 from project_categories', 2, 'and read its rubric now');
  perform pg_temp.sees(x, 'select 1 from project_categories', 0, 'not a student on another course');
  perform pg_temp.sees(s1, 'select 1 from project_gradings', 0, 'still no gradings');
  perform pg_temp.sees(s1, 'select 1 from project_scores', 0, 'and still no scores');

  r := pg_temp.results(s1, pj::uuid);
  perform pg_temp.eq(r ->> 'released', 'true', 'released, S1 gets results');
  perform pg_temp.eq(r #>> '{team,name}', 'Team 1', 'for their own team');
  perform pg_temp.eq(r ->> 'graders', '2', 'from the two done gradings — not the one in progress');
  perform pg_temp.eq(jsonb_array_length(r -> 'scores')::text, '4', 'a score per category per done grading');
  perform pg_temp.eq((select string_agg(e ->> 'grader', ',' order by ord)
                        from jsonb_array_elements(r -> 'scores') with ordinality as a(e, ord)), '1,1,2,2',
    'graders numbered 1 and 2: slot 3 leaves no gap');
  perform pg_temp.eq((select string_agg(e ->> 'reason', '|' order by ord)
                        from jsonb_array_elements(r -> 'scores') with ordinality as a(e, ord)),
    'Held up||Wobbled|Close call', 'every done grader''s reasons, in rubric order');
  perform pg_temp.eq((select e ->> 'value' from jsonb_array_elements(r -> 'scores') e
                       where e ->> 'grader' = '1' and e ->> 'category_id' = run), '18.4',
    'and a measured category''s number');
  perform pg_temp.eq((position('Half-written' in r::text) > 0)::text, 'false',
    'nothing from the grading still in progress');
  perform pg_temp.eq((position('Will' in r::text) > 0 or position('Ana' in r::text) > 0)::text, 'false',
    'and no grader''s name');

  r := pg_temp.results(s2, pj::uuid);
  perform pg_temp.eq(r #>> '{team,name}' || ' ' || (r ->> 'graders'), 'Team 2 1', 'S2 gets Team 2''s, from its one grader');
  perform pg_temp.eq((position('Held up' in r::text) > 0)::text, 'false', 'and none of Team 1''s');

  r := pg_temp.results(s3, pj::uuid);
  perform pg_temp.eq((r ->> 'released') || ' ' || (r -> 'team')::text, 'true null',
    'a student on no graded team: released, no team');

  -- Staff read the tables themselves; this is a student's door only.
  perform pg_temp.refused(o, format('select project_results(%L)', pj),
    'the instructor isn''t a student here, so it refuses them too', 'isn''t available');
end $$;

-- The second half: hiding, and a project graded on an older set.
do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000000a1';
  t   uuid := '00000000-0000-4000-8000-0000000000a2';
  s1  uuid := '00000000-0000-4000-8000-0000000000a5';
  pj  text := '60000000-0000-4000-8000-0000000000f1';
  old text := '60000000-0000-4000-8000-0000000000f2';
  orb text := '70000000-0000-4000-8000-000000000003';
  t3  text := '40000000-0000-4000-8000-0000000000e3';
  r   jsonb;
begin
  perform pg_temp.ok(o, format($q$update projects set released_at = null where id = %L$q$, pj),
    'the instructor hides the results again');
  perform pg_temp.eq(pg_temp.results(s1, pj::uuid)::text, '{"released": false}', 'and they''re gone');
  perform pg_temp.sees(s1, format('select 1 from project_categories where project_id = %L', pj), 0,
    'the rubric with them');
  perform pg_temp.sees(t, format('select 1 from project_categories where project_id = %L', pj), 2,
    'while the TF still reads it');

  perform pg_temp.ok(o, format($q$update projects set title = 'Fair, renamed' where id = %L$q$, pj),
    '(an edit to the project)');
  perform pg_temp.eq((select (released_at is null)::text from projects where id = pj::uuid), 'true',
    'doesn''t release it');

  -- A project graded on the old set, while the class has moved on: S1 sees
  -- the team they were on then.
  update courses set current_team_set_id = '30000000-0000-4000-8000-0000000000d2'
   where id = '20000000-0000-4000-8000-0000000000c1';
  perform pg_temp.ok(o, format($q$insert into projects (id, course_id, title, released_at)
    values (%L, '20000000-0000-4000-8000-0000000000c1', 'Earlier fair', now())$q$, old),
    '(a project, released from the start)');
  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name)
    values (%L, %L, 0, 'Design')$q$, orb, old), '(its category)');
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason)
    values (%L, %L, 1, %L, 5, 'Lovely')$q$, old, t3, orb), '(graded on the old set)');
  perform pg_temp.ok(t, format($q$update project_gradings set grader_name = 'Will', done_at = now()
    where project_id = %L and team_id = %L and slot = 1$q$, old, t3), '(and done)');
  update courses set current_team_set_id = '30000000-0000-4000-8000-0000000000d1'
   where id = '20000000-0000-4000-8000-0000000000c1';

  r := pg_temp.results(s1, old::uuid);
  perform pg_temp.eq(r #>> '{team,name}', 'Old team', 'a project fixed to an older set shows the team S1 was on then');
  perform pg_temp.eq(r #>> '{scores,0,reason}', 'Lovely', 'with its reasons');
end $$;

\echo 'All 0063 checks passed.'
rollback;
