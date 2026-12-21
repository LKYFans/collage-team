-- What 0073 promises: an instructor gives activities and projects teams of
-- their own before anyone grades them, one set shared by several of them or a
-- set each, and everything that reads a project's teams reads that set:
-- grading, a student's team, their results and a video hand-in. Only the
-- instructor points a project at a set, only a set on the course, and a grade
-- fixes it. An own set is never the class's teams, and outlives any one
-- activity or project that uses it. A project with no set of its own still
-- follows the class's, as 0059 has it.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0073_project_teams.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0073. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.
--
-- On course C, the class's teams: Team 1 (A, B) and Team 2 (C, D).
-- Own sets: "Robot fair teams": Pair 1 (A, C) and Pair 2 (B, D).
-- "Bridge teams": Trio (A, B, D) and Solo (C).
-- "Pitch teams": Duo 1 (A, D), Duo 2 (B, C).
-- "Lab and fair teams", for the activity Lab and the projects Poster and
-- Expo together: Four (A, B, C, D).
-- Project N has no teams of its own.

\set ON_ERROR_STOP 1
begin;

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

/** What `q` returns as `uid`, as text. */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(uid);
  execute q into v;
  perform pg_temp.as_admin();
  return v;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

/** The name of the set a project grades, or null. */
create function pg_temp.set_of(pid uuid) returns text language sql as $$
  select s.name from projects p left join team_sets s on s.id = p.team_set_id where p.id = pid;
$$;

/** The name of the team the signed-in student is judged with on a project (my_project_team). */
create function pg_temp.my_team(uid uuid, pid uuid) returns text language sql as $$
  select t.name from teams t where t.id = pg_temp.val(uid, format('select my_project_team(%L)', pid))::uuid;
$$;

-- --------------------------------------------------------------- fixtures
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000072a1', 'o@pt.test'),
  ('00000000-0000-4000-8000-0000000072a2', 't@pt.test'),
  ('00000000-0000-4000-8000-0000000072a5', 'a@pt.test'),
  ('00000000-0000-4000-8000-0000000072a9', 'o2@pt.test');

insert into courses (id, name, owner_id, tf_can_grade) values
  ('20000000-0000-4000-8000-0000000072c1', 'C', '00000000-0000-4000-8000-0000000072a1', true),
  ('20000000-0000-4000-8000-0000000072c2', 'No class teams yet', '00000000-0000-4000-8000-0000000072a1', false),
  ('20000000-0000-4000-8000-0000000072c9', 'Someone else''s', '00000000-0000-4000-8000-0000000072a9', false);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000072c1', 'T', 't@pt.test', '00000000-0000-4000-8000-0000000072a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000072b1', '20000000-0000-4000-8000-0000000072c1', 'A', 'a@pt.test',
   '00000000-0000-4000-8000-0000000072a5', 1),
  ('10000000-0000-4000-8000-0000000072b2', '20000000-0000-4000-8000-0000000072c1', 'B', null, null, 2),
  ('10000000-0000-4000-8000-0000000072b3', '20000000-0000-4000-8000-0000000072c1', 'C', null, null, 3),
  ('10000000-0000-4000-8000-0000000072b4', '20000000-0000-4000-8000-0000000072c1', 'D', null, null, 4);

insert into projects (id, course_id, title, position) values
  ('60000000-0000-4000-8000-0000000072f1', '20000000-0000-4000-8000-0000000072c1', 'Robot fair', 0),
  ('60000000-0000-4000-8000-0000000072f2', '20000000-0000-4000-8000-0000000072c1', 'Bridge build', 1),
  ('60000000-0000-4000-8000-0000000072f3', '20000000-0000-4000-8000-0000000072c1', 'No set', 2),
  ('60000000-0000-4000-8000-0000000073f4', '20000000-0000-4000-8000-0000000072c1', 'Poster', 3),
  ('60000000-0000-4000-8000-0000000073f5', '20000000-0000-4000-8000-0000000072c1', 'Expo', 4),
  ('60000000-0000-4000-8000-0000000072f8', '20000000-0000-4000-8000-0000000072c2', 'First', 0),
  ('60000000-0000-4000-8000-0000000072f9', '20000000-0000-4000-8000-0000000072c9', 'Theirs', 0);
insert into project_categories (project_id, position, name) values
  ('60000000-0000-4000-8000-0000000072f1', 0, 'Build'),
  ('60000000-0000-4000-8000-0000000072f3', 0, 'Build'),
  ('60000000-0000-4000-8000-0000000073f4', 0, 'Build');

-- A video activity, open to students: the database makes its project (0066).
insert into activities (id, course_id, title, week) values
  ('50000000-0000-4000-8000-0000000072e1', '20000000-0000-4000-8000-0000000072c1', 'Pitch', 2);
update activities set type = 'video' where id = '50000000-0000-4000-8000-0000000072e1';
insert into activities (id, course_id, title, week) values
  ('50000000-0000-4000-8000-0000000073e3', '20000000-0000-4000-8000-0000000072c1', 'Lab', 1);

insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000072d1', '20000000-0000-4000-8000-0000000072c1', 'Class');
insert into team_sets (id, course_id, own, name) values
  ('30000000-0000-4000-8000-0000000072d2', '20000000-0000-4000-8000-0000000072c1', true, 'Robot fair teams'),
  ('30000000-0000-4000-8000-0000000072d3', '20000000-0000-4000-8000-0000000072c1', true, 'Bridge teams'),
  ('30000000-0000-4000-8000-0000000072d4', '20000000-0000-4000-8000-0000000072c1', true, 'Pitch teams');
insert into team_sets (id, course_id, activity_id, name) values
  ('30000000-0000-4000-8000-0000000073d5', '20000000-0000-4000-8000-0000000072c1',
   '50000000-0000-4000-8000-0000000073e3', 'Lab and fair teams');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000072d9', '20000000-0000-4000-8000-0000000072c9', 'Their class');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000072e1', '30000000-0000-4000-8000-0000000072d1', 'Team 1', 0),
  ('40000000-0000-4000-8000-0000000072e2', '30000000-0000-4000-8000-0000000072d1', 'Team 2', 1),
  ('40000000-0000-4000-8000-0000000072f1', '30000000-0000-4000-8000-0000000072d2', 'Pair 1', 0),
  ('40000000-0000-4000-8000-0000000072f2', '30000000-0000-4000-8000-0000000072d2', 'Pair 2', 1),
  ('40000000-0000-4000-8000-0000000072a1', '30000000-0000-4000-8000-0000000072d3', 'Trio', 0),
  ('40000000-0000-4000-8000-0000000072a2', '30000000-0000-4000-8000-0000000072d3', 'Solo', 1),
  ('40000000-0000-4000-8000-0000000072b1', '30000000-0000-4000-8000-0000000072d4', 'Duo 1', 0),
  ('40000000-0000-4000-8000-0000000072b2', '30000000-0000-4000-8000-0000000072d4', 'Duo 2', 1),
  ('40000000-0000-4000-8000-0000000073c1', '30000000-0000-4000-8000-0000000073d5', 'Four', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000072e1', '10000000-0000-4000-8000-0000000072b1'),
  ('40000000-0000-4000-8000-0000000072e1', '10000000-0000-4000-8000-0000000072b2'),
  ('40000000-0000-4000-8000-0000000072e2', '10000000-0000-4000-8000-0000000072b3'),
  ('40000000-0000-4000-8000-0000000072e2', '10000000-0000-4000-8000-0000000072b4'),
  ('40000000-0000-4000-8000-0000000072f1', '10000000-0000-4000-8000-0000000072b1'),
  ('40000000-0000-4000-8000-0000000072f1', '10000000-0000-4000-8000-0000000072b3'),
  ('40000000-0000-4000-8000-0000000072f2', '10000000-0000-4000-8000-0000000072b2'),
  ('40000000-0000-4000-8000-0000000072f2', '10000000-0000-4000-8000-0000000072b4'),
  ('40000000-0000-4000-8000-0000000072a1', '10000000-0000-4000-8000-0000000072b1'),
  ('40000000-0000-4000-8000-0000000072a1', '10000000-0000-4000-8000-0000000072b2'),
  ('40000000-0000-4000-8000-0000000072a1', '10000000-0000-4000-8000-0000000072b4'),
  ('40000000-0000-4000-8000-0000000072a2', '10000000-0000-4000-8000-0000000072b3'),
  ('40000000-0000-4000-8000-0000000072b1', '10000000-0000-4000-8000-0000000072b1'),
  ('40000000-0000-4000-8000-0000000072b1', '10000000-0000-4000-8000-0000000072b4'),
  ('40000000-0000-4000-8000-0000000072b2', '10000000-0000-4000-8000-0000000072b2'),
  ('40000000-0000-4000-8000-0000000072b2', '10000000-0000-4000-8000-0000000072b3'),
  ('40000000-0000-4000-8000-0000000073c1', '10000000-0000-4000-8000-0000000072b1'),
  ('40000000-0000-4000-8000-0000000073c1', '10000000-0000-4000-8000-0000000072b2'),
  ('40000000-0000-4000-8000-0000000073c1', '10000000-0000-4000-8000-0000000072b3'),
  ('40000000-0000-4000-8000-0000000073c1', '10000000-0000-4000-8000-0000000072b4');

do $$
declare
  o    uuid := '00000000-0000-4000-8000-0000000072a1';
  t    uuid := '00000000-0000-4000-8000-0000000072a2';
  sa   uuid := '00000000-0000-4000-8000-0000000072a5';
  c    uuid := '20000000-0000-4000-8000-0000000072c1';
  c2   uuid := '20000000-0000-4000-8000-0000000072c2';
  r    uuid := '60000000-0000-4000-8000-0000000072f1';
  br   uuid := '60000000-0000-4000-8000-0000000072f2';
  n    uuid := '60000000-0000-4000-8000-0000000072f3';
  first_p uuid := '60000000-0000-4000-8000-0000000072f8';
  theirs  uuid := '60000000-0000-4000-8000-0000000072f9';
  pitch   uuid := (select id from projects where activity_id = '50000000-0000-4000-8000-0000000072e1');
  class_set uuid := '30000000-0000-4000-8000-0000000072d1';
  robot     uuid := '30000000-0000-4000-8000-0000000072d2';
  bridge    uuid := '30000000-0000-4000-8000-0000000072d3';
  pitch_set uuid := '30000000-0000-4000-8000-0000000072d4';
  their_set uuid := '30000000-0000-4000-8000-0000000072d9';
  team1 uuid := '40000000-0000-4000-8000-0000000072e1';
  pair1 uuid := '40000000-0000-4000-8000-0000000072f1';
  duo1  uuid := '40000000-0000-4000-8000-0000000072b1';
  first_set uuid := '30000000-0000-4000-8000-0000000072d8';
  c2_set    uuid := '30000000-0000-4000-8000-0000000072d7';
  solo_act  uuid := '50000000-0000-4000-8000-0000000073e2';
  lab       uuid := '50000000-0000-4000-8000-0000000073e3';
  poster    uuid := '60000000-0000-4000-8000-0000000073f4';
  expo      uuid := '60000000-0000-4000-8000-0000000073f5';
  shared    uuid := '30000000-0000-4000-8000-0000000073d5';
  four      uuid := '40000000-0000-4000-8000-0000000073c1';
  grade text := $q$insert into project_scores (project_id, team_id, slot, category_id, score, reason)
                   values (%L, %L, 1, (select id from project_categories where project_id = %L), 4, 'Solid')$q$;
  video text := $q$insert into project_videos (project_id, team_id, path, mime, size_bytes)
                   values (%L, %L, %L, 'video/mp4', 1000)$q$;
begin
  -- ---- an own set is never the class's
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c), class_set::text,
    'the class is on its own set, not an own one');
  perform pg_temp.eq((select count(*)::text from team_stints where set_id in (robot, bridge, pitch_set, shared)), '0',
    'an own set logs no stints');
  perform pg_temp.eq((select own::text from team_sets where id = shared), 'true',
    'a set written with an activity alone, as an older app does, is own');
  insert into team_sets (id, course_id, own, name) values (first_set, c2, true, 'First teams');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c2), null,
    'on a course with no class teams, an own set is not adopted as the class''s');
  perform pg_temp.eq(project_current_set(c2)::text, null,
    'nor is it the teams a project with none of its own follows');
  -- 0072's rule holds beside this one: an individual video's set is no class's either.
  insert into activities (id, course_id, title, week) values (solo_act, c2, 'Reflection', 1);
  update activities set type = 'video' where id = solo_act;
  perform pg_temp.ok(o, format('select set_video_individual(%L, true)', solo_act),
    '(the course also gets an individual video)');
  perform pg_temp.eq(project_current_set(c2)::text, null,
    'with only an own set and an individual video''s, a project still follows no class teams');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c2), null,
    'and the course has none in use');
  insert into team_sets (id, course_id, name) values (c2_set, c2, 'Whole class');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c2), c2_set::text,
    'a whole-session set is');
  perform pg_temp.refused(o, format('update projects set team_set_id = %L where id = %L', first_set, r),
    'a project can''t point at an own set on another of the instructor''s courses', 'this project''s course');

  -- ---- giving projects their own teams ahead of time
  perform pg_temp.eq(pg_temp.my_team(sa, r), 'Team 1', 'before, A is judged on R with their class team');
  perform pg_temp.ok(o, format('update projects set team_set_id = %L where id = %L', robot, r),
    'the owner gives R the robot fair teams');
  perform pg_temp.ok(o, format('update projects set team_set_id = %L where id = %L', bridge, br),
    'and BR the bridge teams');
  perform pg_temp.ok(o, format('update projects set team_set_id = %L where id = %L', pitch_set, pitch),
    'and the Pitch video its pitch teams');
  perform pg_temp.eq(pg_temp.set_of(r) || ' / ' || pg_temp.set_of(br) || ' / ' || coalesce(pg_temp.set_of(n), 'none'),
    'Robot fair teams / Bridge teams / none', 'each project holds its own set; N none');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c), class_set::text,
    'the class''s teams do not change');

  perform pg_temp.ok(t, format('update projects set team_set_id = %L where id = %L', class_set, br),
    '(a TF tries to change BR''s teams)');
  perform pg_temp.eq(pg_temp.set_of(br), 'Bridge teams', 'which changes nothing: only the instructor sets a project''s teams');
  perform pg_temp.ok(sa, format('update projects set team_set_id = %L where id = %L', class_set, br),
    '(so does a student)');
  perform pg_temp.eq(pg_temp.set_of(br), 'Bridge teams', 'which changes nothing either');
  perform pg_temp.refused(o, format('update projects set team_set_id = %L where id = %L', their_set, br),
    'a project can''t use another course''s teams', 'this project''s course');

  -- ---- what a student is judged with
  perform pg_temp.eq(pg_temp.my_team(sa, r), 'Pair 1', 'A is judged on R with Pair 1');
  perform pg_temp.eq(pg_temp.my_team(sa, br), 'Trio', 'on BR with Trio');
  perform pg_temp.eq(pg_temp.my_team(sa, pitch), 'Duo 1', 'on Pitch with Duo 1');
  perform pg_temp.eq(pg_temp.my_team(sa, n), 'Team 1', 'and on N, with none of its own, with their class team');

  -- ---- a video hand-in follows the project's teams
  perform pg_temp.refused(sa, format(video, pitch, team1, pitch || '/' || team1 || '/1.mp4'),
    'A can''t hand Pitch in for their class team');
  perform pg_temp.ok(sa, format(video, pitch, duo1, pitch || '/' || duo1 || '/1.mp4'),
    'A hands Pitch in for Duo 1');

  -- ---- grading follows the project's teams, and a grade fixes them
  perform pg_temp.refused(t, format(grade, r, team1, r),
    'a class team can''t be graded on R', 'isn''t one of the teams this project grades');
  perform pg_temp.ok(t, format(grade, r, pair1, r), 'the TF grades Pair 1 on R');
  perform pg_temp.eq(pg_temp.set_of(r), 'Robot fair teams', 'R keeps the robot fair teams');
  perform pg_temp.refused(o, format('update projects set team_set_id = %L where id = %L', bridge, r),
    'once graded, R keeps its teams', 'keeps the teams it has');
  perform pg_temp.refused(o, format('update projects set team_set_id = null where id = %L', r),
    'and can''t go back to the class''s', 'keeps the teams it has');
  perform pg_temp.ok(o, format('update projects set team_set_id = %L where id = %L', class_set, br),
    'BR, ungraded, can still change');
  perform pg_temp.ok(o, format('update projects set team_set_id = null where id = %L', br),
    'and go back to following the class''s teams');
  perform pg_temp.eq(pg_temp.my_team(sa, br), 'Team 1', 'where A is on Team 1 again');

  -- ---- a project with no teams of its own: as 0059 has it
  perform pg_temp.refused(t, format(grade, n, pair1, n),
    'N grades the class''s teams, not R''s', 'class''s current teams');
  perform pg_temp.ok(t, format(grade, n, team1, n), 'the TF grades Team 1 on N');
  perform pg_temp.eq(pg_temp.set_of(n), 'Class', 'which fixes N to the class''s set');

  -- ---- a student's results come from the project's teams
  perform pg_temp.ok(o, format('update projects set released_at = now() where id = %L', r), 'the owner releases R');
  perform pg_temp.eq(pg_temp.val(sa, format($q$select project_results(%L)->'team'->>'name'$q$, r)), 'Pair 1',
    'A''s results on R are Pair 1''s');

  -- ---- one set for an activity and two projects
  perform pg_temp.ok(o, format('update activities set team_set_id = %L where id = %L', shared, lab),
    'the owner gives Lab the Lab and fair teams');
  perform pg_temp.ok(o, format('update projects set team_set_id = %L where id = %L', shared, poster),
    'and Poster the same set');
  perform pg_temp.ok(o, format('update projects set team_set_id = %L where id = %L', shared, expo),
    'and Expo');
  perform pg_temp.eq(pg_temp.my_team(sa, poster) || ' / ' || pg_temp.my_team(sa, expo), 'Four / Four',
    'A is judged with Four on both projects');
  perform pg_temp.ok(t, format(grade, poster, four, poster), 'the TF grades Four on Poster');
  perform pg_temp.refused(o, format('update projects set team_set_id = null where id = %L', poster),
    'graded, Poster keeps the shared set', 'keeps the teams it has');
  perform pg_temp.ok(o, format('update projects set team_set_id = null where id = %L', expo),
    'Expo, ungraded, goes back to the class''s teams');
  perform pg_temp.eq(pg_temp.set_of(poster) || ' / ' || coalesce(pg_temp.set_of(expo), 'none'),
    'Lab and fair teams / none', 'Poster is still on the shared set');

  -- ---- an own set outlives the work that uses it
  perform pg_temp.ok(o, format('delete from projects where id = %L', br), 'the owner deletes BR');
  perform pg_temp.eq((select own::text from team_sets where id = bridge), 'true',
    'the bridge teams stay, still own');
  perform pg_temp.ok(o, format('delete from activities where id = %L', lab), 'the owner deletes Lab');
  perform pg_temp.eq((select own::text || ' / ' || coalesce(activity_id::text, 'no activity') from team_sets where id = shared),
    'true / no activity', 'the shared set stays own with no activity named on it');
  perform pg_temp.eq(pg_temp.set_of(poster), 'Lab and fair teams', 'and Poster keeps grading it');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c), class_set::text,
    'the class''s teams do not change');
end $$;

\echo 'All project team checks passed.'
rollback;
