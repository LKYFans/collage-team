-- What 0072 promises: set_video_individual gives every student on the course a
-- team of one for that activity, the owner's switch alone; a student adds and
-- reads only their own video; a student who joins later gets theirs; a rename
-- follows; released, each student's gradebook grade is their own total; the
-- switch is refused once anything is handed in; the class's teams are never
-- the solo set; and switching back removes it.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0072_individual_videos.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0072. Everything runs in
-- one transaction that is rolled back.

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

/** A student's row in a video activity's gradebook column: "score|status", or null. */
create function pg_temp.grade(aid uuid, sid uuid) returns text language sql as $$
  select trim_scale(r.score)::text || '|' || r.status
    from check_in_results r
   where r.check_in_id = video_check_in(aid) and r.subject_type = 'student' and r.student_id = sid;
$$;

/** project_results(pid) as this person. */
create function pg_temp.results(uid uuid, pid uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(uid);
  r := project_results(pid);
  perform pg_temp.as_admin();
  return r;
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C1; T is a TF on it who may grade and (by default) release. On C1:
-- Team 1 is S1 and S4, Team 2 is S2, S3 is on no team.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'o@va.test'),
  ('00000000-0000-4000-8000-0000000000a2', 't@va.test'),
  ('00000000-0000-4000-8000-0000000000a5', 's1@va.test'),
  ('00000000-0000-4000-8000-0000000000a6', 's2@va.test'),
  ('00000000-0000-4000-8000-0000000000a7', 's3@va.test'),
  ('00000000-0000-4000-8000-0000000000a8', 's4@va.test');

insert into courses (id, name, owner_id, tf_can_grade) values
  ('20000000-0000-4000-8000-0000000000c1', 'C1', '00000000-0000-4000-8000-0000000000a1', true);
-- An AP 50 course (0071): the type changes below turn videos into Challenges.
update courses set legacy_types = true where id = '20000000-0000-4000-8000-0000000000c1';
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000000c1', 'T', 't@va.test', '00000000-0000-4000-8000-0000000000a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-0000000000c1', 'S1', 's1@va.test',
   '00000000-0000-4000-8000-0000000000a5', 1),
  ('10000000-0000-4000-8000-0000000000b2', '20000000-0000-4000-8000-0000000000c1', 'S2', 's2@va.test',
   '00000000-0000-4000-8000-0000000000a6', 2),
  ('10000000-0000-4000-8000-0000000000b3', '20000000-0000-4000-8000-0000000000c1', 'S3', 's3@va.test',
   '00000000-0000-4000-8000-0000000000a7', 3),
  ('10000000-0000-4000-8000-0000000000b4', '20000000-0000-4000-8000-0000000000c1', 'S4', 's4@va.test',
   '00000000-0000-4000-8000-0000000000a8', 4);

insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000000d1', '20000000-0000-4000-8000-0000000000c1', 'Now');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000000e1', '30000000-0000-4000-8000-0000000000d1', 'Team 1', 0),
  ('40000000-0000-4000-8000-0000000000e2', '30000000-0000-4000-8000-0000000000d1', 'Team 2', 1);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000000e1', '10000000-0000-4000-8000-0000000000b1'),
  ('40000000-0000-4000-8000-0000000000e1', '10000000-0000-4000-8000-0000000000b4'),
  ('40000000-0000-4000-8000-0000000000e2', '10000000-0000-4000-8000-0000000000b2');
update courses set current_team_set_id = '30000000-0000-4000-8000-0000000000d1'
 where id = '20000000-0000-4000-8000-0000000000c1';

do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000000a1';
  t   uuid := '00000000-0000-4000-8000-0000000000a2';
  s1  uuid := '00000000-0000-4000-8000-0000000000a5';
  s2  uuid := '00000000-0000-4000-8000-0000000000a6';
  b1  uuid := '10000000-0000-4000-8000-0000000000b1';
  b2  uuid := '10000000-0000-4000-8000-0000000000b2';
  b3  uuid := '10000000-0000-4000-8000-0000000000b3';
  cid text := '20000000-0000-4000-8000-0000000000c1';
  aid text := '50000000-0000-4000-8000-0000000000a1';
  pid uuid;
  sid uuid;
  t1  uuid;
  t2  uuid;
  t3  uuid;
begin
  perform pg_temp.ok(o, format($q$insert into activities (id, course_id, title, week, opens_at)
    values (%L, %L, 'Pitch', 3, null)$q$, aid, cid), '(an activity, open)');
  perform pg_temp.ok(o, format($q$update activities set type = 'video' where id = %L$q$, aid), '(made a video)');
  pid := (select id from projects where activity_id = aid::uuid);
  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name) values
    ('70000000-0000-4000-8000-000000000001', %L, 0, 'Story'),
    ('70000000-0000-4000-8000-000000000002', %L, 1, 'Delivery')$q$, pid, pid), '(two categories)');
  perform pg_temp.eq((select individual::text from projects where id = pid), 'false', 'a video activity starts as one per team');

  -- ---------------------------------------------------------- the switch
  perform pg_temp.refused(t, format($q$select set_video_individual(%L, true)$q$, aid),
    'a TF can''t change who hands in', 'can''t change this video activity');
  perform pg_temp.refused(s1, format($q$select set_video_individual(%L, true)$q$, aid),
    'nor a student', 'can''t change this video activity');
  perform pg_temp.refused(o, format($q$update projects set individual = true where id = %L$q$, pid),
    'nor the owner by writing the column', 'own page');
  perform pg_temp.ok(o, format($q$select set_video_individual(%L, true)$q$, aid), 'the owner makes it individual');
  sid := (select id from team_sets where activity_id = aid::uuid and solo);
  perform pg_temp.eq((select individual::text || '|' || (team_set_id = sid)::text from projects where id = pid),
    'true|true', 'the project is individual, on its own set');
  perform pg_temp.eq((select count(*)::text from teams where team_set_id = sid), '4', 'one team per student');
  perform pg_temp.eq((select string_agg(x.name || ':' || x.n, ',' order by x.name)
                        from (select tm0.name, count(m.student_id) as n from teams tm0
                                left join team_members m on m.team_id = tm0.id
                               where tm0.team_set_id = sid group by tm0.id, tm0.name) x),
    'S1:1,S2:1,S3:1,S4:1', 'each named for its one student');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = cid::uuid),
    '30000000-0000-4000-8000-0000000000d1', 'the class''s teams are untouched');
  perform pg_temp.ok(o, format($q$select set_video_individual(%L, true)$q$, aid), 'asking again changes nothing');
  perform pg_temp.eq((select count(*)::text from teams where team_set_id = sid), '4', 'still four');
  perform pg_temp.refused(o, format($q$delete from team_sets where id = %L$q$, sid),
    'the set can''t be deleted like teams', 'not teams to delete');

  select tm.team_id into t1 from team_members tm join teams x on x.id = tm.team_id where x.team_set_id = sid and tm.student_id = b1;
  select tm.team_id into t2 from team_members tm join teams x on x.id = tm.team_id where x.team_set_id = sid and tm.student_id = b2;
  select tm.team_id into t3 from team_members tm join teams x on x.id = tm.team_id where x.team_set_id = sid and tm.student_id = b3;

  -- ------------------------------------------------------- whose is whose
  perform pg_temp.as_user(s1);
  perform pg_temp.eq(my_project_team(pid)::text, t1::text, 'a student is judged alone');
  perform pg_temp.as_admin();
  perform pg_temp.ok(s1, format($q$insert into project_videos (project_id, team_id, path, mime, size_bytes)
    values (%L, %L, %L, 'video/mp4', 10)$q$, pid, t1, pid || '/' || t1 || '/a.mp4'), 'S1 hands in their own video');
  perform pg_temp.refused(s1, format($q$insert into project_videos (project_id, team_id, path, mime, size_bytes)
    values (%L, %L, %L, 'video/mp4', 10)$q$, pid, t2, pid || '/' || t2 || '/a.mp4'),
    'S1 can''t hand one in as S2');
  perform pg_temp.sees(s1, format('select 1 from project_videos where project_id = %L', pid), 1, 'S1 reads their own');
  perform pg_temp.sees(s2, format('select 1 from project_videos where project_id = %L', pid), 0, 'S2 reads none of it');
  perform pg_temp.sees(t, format('select 1 from project_videos where project_id = %L', pid), 1, 'the staff read it');
  perform pg_temp.refused(o, format($q$select set_video_individual(%L, false)$q$, aid),
    'no switching back once a video is in', 'can''t change now');

  -- ------------------------------------------------------- roster changes
  insert into students (id, course_id, name, position) values
    ('10000000-0000-4000-8000-0000000000b9', cid::uuid, 'S9', 9);
  perform pg_temp.eq((select count(*)::text from teams where team_set_id = sid), '5', 'a student who joins later gets a team of one');
  perform pg_temp.ok(o, $q$update students set name = 'Nine' where id = '10000000-0000-4000-8000-0000000000b9'$q$, '(renamed)');
  perform pg_temp.eq((select x.name from teams x join team_members m on m.team_id = x.id
                       where x.team_set_id = sid and m.student_id = '10000000-0000-4000-8000-0000000000b9'),
    'Nine', 'and the rename follows');
  perform pg_temp.ok(o, $q$delete from students where id = '10000000-0000-4000-8000-0000000000b9'$q$, '(removed)');
  perform pg_temp.eq((select count(*)::text from teams where team_set_id = sid), '4', 'and their team goes with them');

  -- ----------------------------------------------------------- the grade
  perform pg_temp.ok(t, format($q$insert into project_gradings (project_id, team_id, slot, grader_name)
    values (%L, %L, 1, 'T')$q$, pid, t1), '(a grader starts on S1)');
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason) values
    (%L, %L, 1, '70000000-0000-4000-8000-000000000001', 4, 'clear'),
    (%L, %L, 1, '70000000-0000-4000-8000-000000000002', 5, 'strong')$q$, pid, t1, pid, t1), '(scores)');
  perform pg_temp.ok(t, format($q$update project_gradings set done_at = now()
    where project_id = %L and team_id = %L and slot = 1$q$, pid, t1), '(done)');
  perform pg_temp.ok(o, format($q$select release_video(%L, true)$q$, aid), 'released');
  perform pg_temp.eq(pg_temp.grade(aid::uuid, b1), '9|scored', 'S1 has their own total');
  perform pg_temp.eq(pg_temp.grade(aid::uuid, b2), null, 'S2, not graded, has none');
  perform pg_temp.eq(pg_temp.results(s1, pid)->>'graders', '1', 'S1 reads their results');
  perform pg_temp.eq(pg_temp.results(s2, pid)->>'graders', '0', 'S2 reads that nothing is graded');
end $$;

-- A course with no teams at all: an individual video's set is not its teams.
do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000000a1';
  cid text := '20000000-0000-4000-8000-0000000000c2';
  aid text := '50000000-0000-4000-8000-0000000000a2';
begin
  insert into courses (id, name, owner_id) values (cid::uuid, 'C2', o);
  insert into students (course_id, name, position) values (cid::uuid, 'Solo', 1);
  perform pg_temp.ok(o, format($q$insert into activities (id, course_id, title, week) values (%L, %L, 'V', 1)$q$, aid, cid), '(an activity)');
  perform pg_temp.ok(o, format($q$update activities set type = 'video' where id = %L$q$, aid), '(a video)');
  perform pg_temp.ok(o, format($q$select set_video_individual(%L, true)$q$, aid), '(individual)');
  perform pg_temp.eq(project_current_set(cid::uuid)::text, null, 'a course with no teams still has none');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = cid::uuid), null, 'and none in use');
  perform pg_temp.ok(o, format($q$select set_video_individual(%L, false)$q$, aid), 'switched back, nothing handed in');
  perform pg_temp.eq((select count(*)::text from team_sets where course_id = cid::uuid), '0', 'the set is gone');
  perform pg_temp.eq((select individual::text || '|' || coalesce(team_set_id::text, 'null') from projects where activity_id = aid::uuid),
    'false|null', 'and the project is a team one again');
  perform pg_temp.ok(o, format($q$select set_video_individual(%L, true)$q$, aid), '(individual again)');
  perform pg_temp.ok(o, format($q$delete from activities where id = %L$q$, aid), 'deleting the activity');
  perform pg_temp.eq((select count(*)::text from team_sets where course_id = cid::uuid), '0', 'takes its set with it');
end $$;

rollback;
