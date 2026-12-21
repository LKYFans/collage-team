-- What 0066 promises: making an activity a video makes exactly one project for
-- it, with its title, one grader and a video; the activity is out of 5 per
-- category; a project on its own can't take a video; students hand one in
-- once the activity is open; release_video puts each member of a team with a
-- done grading in the gradebook at the team's total, follows the grading
-- while released, and takes it all back when off; recompute_result_score
-- leaves those grades alone; and the type can't change away once a team has
-- handed in or been graded.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0066_video_activities.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0066. Everything runs in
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

-- ------------------------------------------------- the type and its project
do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000000a1';
  t   uuid := '00000000-0000-4000-8000-0000000000a2';
  s1  uuid := '00000000-0000-4000-8000-0000000000a5';
  aid text := '50000000-0000-4000-8000-0000000000a1';
  sp  text := '60000000-0000-4000-8000-0000000000f9';
  pid uuid;
begin
  -- As the app does it: an activity first, its type after.
  perform pg_temp.ok(o, format($q$insert into activities (id, course_id, title, week, opens_at)
    values (%L, '20000000-0000-4000-8000-0000000000c1', 'Demo day', 3, now() + interval '1 day')$q$, aid),
    '(an activity, not open yet)');
  perform pg_temp.eq((select count(*)::text from projects where activity_id = aid::uuid), '0',
    'a challenge has no project');
  perform pg_temp.ok(o, format($q$update activities set type = 'video' where id = %L$q$, aid),
    'the instructor makes it a video activity');
  perform pg_temp.eq((select count(*)::text from projects where activity_id = aid::uuid), '1',
    'which makes exactly one project');
  perform pg_temp.eq((select title || '|' || graders_per_team || '|' || takes_video || '|' || course_id
                        from projects where activity_id = aid::uuid),
    'Demo day|1|true|20000000-0000-4000-8000-0000000000c1',
    'with its title and course, one grader per team, taking a video');
  pid := (select id from projects where activity_id = aid::uuid);

  perform pg_temp.ok(o, format($q$update activities set type = 'video', week = 4 where id = %L$q$, aid),
    '(saved again with its type)');
  perform pg_temp.eq((select count(*)::text from projects where activity_id = aid::uuid), '1',
    'still exactly one');
  perform pg_temp.ok(o, format($q$update activities set title = '  Demo day, final ' where id = %L$q$, aid),
    'the instructor renames the activity');
  perform pg_temp.eq((select title from projects where id = pid), 'Demo day, final', 'and its project is renamed');

  -- ------------------------------------------------------------- points
  perform pg_temp.eq((select trim_scale(points_total)::text from activities where id = aid::uuid), '0',
    'no rubric yet: out of 0');
  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name) values
    ('70000000-0000-4000-8000-000000000001', %L, 0, 'Story'),
    ('70000000-0000-4000-8000-000000000002', %L, 1, 'Physics'),
    ('70000000-0000-4000-8000-000000000003', %L, 2, 'Delivery')$q$, pid, pid, pid), '(three categories)');
  perform pg_temp.eq((select trim_scale(points_total)::text from activities where id = aid::uuid), '15',
    'three categories: out of 15');
  perform pg_temp.ok(o, $q$delete from project_categories where id = '70000000-0000-4000-8000-000000000003'$q$,
    '(one taken out)');
  perform pg_temp.eq((select trim_scale(points_total)::text from activities where id = aid::uuid), '10',
    'two: out of 10');
  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name) values
    ('70000000-0000-4000-8000-000000000003', %L, 2, 'Delivery')$q$, pid), '(put back)');
  perform pg_temp.eq((select trim_scale(points_total)::text from activities where id = aid::uuid), '15',
    'three again: out of 15');

  -- -------------------------------------------------- the project's rules
  perform pg_temp.refused(o, $q$insert into projects (course_id, title, takes_video)
    values ('20000000-0000-4000-8000-0000000000c1', 'Old way', true)$q$,
    'a project on its own can''t be made to take a video', 'video activity now');
  perform pg_temp.ok(o, format($q$insert into projects (id, course_id, title)
    values (%L, '20000000-0000-4000-8000-0000000000c1', 'Fair')$q$, sp), '(a project fair)');
  perform pg_temp.refused(o, format($q$update projects set takes_video = true where id = %L$q$, sp),
    'nor switched to one', 'video activity now');
  perform pg_temp.refused(o, format($q$update projects set activity_id = %L where id = %L$q$, aid, sp),
    'nor tied to an activity', 'another activity');
  perform pg_temp.refused(o, format($q$insert into projects (course_id, title, takes_video, graders_per_team, activity_id)
    values ('20000000-0000-4000-8000-0000000000c1', 'Second', true, 1, %L)$q$, aid),
    'a video activity has one project, made by the database', 'makes its own project');
  perform pg_temp.refused(o, format($q$update projects set graders_per_team = 2 where id = %L$q$, pid),
    'a video activity''s project has one grader per team', 'projects_activity_shape');
  perform pg_temp.refused(o, format($q$update projects set takes_video = false where id = %L$q$, pid),
    'and takes a video', 'projects_activity_shape');
  perform pg_temp.refused(o, format($q$delete from projects where id = %L$q$, pid),
    'its project goes only with the activity', 'delete the activity instead');
  perform pg_temp.refused(t, format($q$select video_write_grades(%L)$q$, pid),
    'nobody calls the gradebook writer directly', 'permission denied');
end $$;

-- ------------------------------------------------- handing in, and grading
do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000000a1';
  t   uuid := '00000000-0000-4000-8000-0000000000a2';
  s1  uuid := '00000000-0000-4000-8000-0000000000a5';
  aid text := '50000000-0000-4000-8000-0000000000a1';
  t1  text := '40000000-0000-4000-8000-0000000000e1';
  t2  text := '40000000-0000-4000-8000-0000000000e2';
  pid text := (select id::text from projects where activity_id = '50000000-0000-4000-8000-0000000000a1');
  add text := $q$insert into project_videos (project_id, team_id, path, mime, size_bytes)
                 values (%L, %L, %L, 'video/mp4', 1000)$q$;
begin
  perform pg_temp.sees(s1, format('select 1 from projects where id = %L', pid), 0,
    'before it opens, a student doesn''t see its project');
  perform pg_temp.refused(s1, format(add, pid, t1, pid || '/' || t1 || '/1.mp4'),
    'nor hands a video in');
  perform pg_temp.ok(t, format(add, pid, t2, pid || '/' || t2 || '/1.mp4'),
    'the staff can add a team''s video before it opens');
  perform pg_temp.ok(o, format($q$update activities set opens_at = null where id = %L$q$, aid), '(it opens)');
  perform pg_temp.sees(s1, format('select 1 from projects where id = %L', pid), 1, 'now a student sees it');
  perform pg_temp.ok(s1, format(add, pid, t1, pid || '/' || t1 || '/1.mp4'), 'and hands their team''s video in');

  perform pg_temp.refused(o, format($q$update activities set type = 'challenge' where id = %L$q$, aid),
    'with videos in, it has to stay a video activity', 'stay a video activity');

  -- Team 1 graded and done: 4 + 5 + 3 = 12. Team 2 started, not done.
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason) values
    (%L, %L, 1, '70000000-0000-4000-8000-000000000001', 4, 'Clear'),
    (%L, %L, 1, '70000000-0000-4000-8000-000000000002', 5, 'Right'),
    (%L, %L, 1, '70000000-0000-4000-8000-000000000003', 3, 'Rushed')$q$, pid, t1, pid, t1, pid, t1),
    '(Team 1 scored)');
  perform pg_temp.ok(t, format($q$update project_gradings set grader_name = 'Will', done_at = now()
    where project_id = %L and team_id = %L and slot = 1$q$, pid, t1), '(and done)');
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason)
    values (%L, %L, 1, '70000000-0000-4000-8000-000000000001', 2, 'So far')$q$, pid, t2), '(Team 2 started)');

  perform pg_temp.eq((select count(*)::text from check_in_results r join check_ins ci on ci.id = r.check_in_id
                       where ci.activity_id = aid::uuid), '0', 'nothing in the gradebook before release');
end $$;

-- ----------------------------------------------------------------- release
do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000000a1';
  t   uuid := '00000000-0000-4000-8000-0000000000a2';
  s1  uuid := '00000000-0000-4000-8000-0000000000a5';
  aid uuid := '50000000-0000-4000-8000-0000000000a1';
  b1  uuid := '10000000-0000-4000-8000-0000000000b1';
  b2  uuid := '10000000-0000-4000-8000-0000000000b2';
  b3  uuid := '10000000-0000-4000-8000-0000000000b3';
  b4  uuid := '10000000-0000-4000-8000-0000000000b4';
  t1  text := '40000000-0000-4000-8000-0000000000e1';
  t2  text := '40000000-0000-4000-8000-0000000000e2';
  pid uuid := (select id from projects where activity_id = '50000000-0000-4000-8000-0000000000a1');
  rel text := 'select release_video(%L, %L)';
begin
  perform pg_temp.refused(s1, format(rel, aid, true), 'a student can''t release it', 'can''t release');
  update courses set tf_can_release = false where id = '20000000-0000-4000-8000-0000000000c1';
  perform pg_temp.refused(t, format(rel, aid, true), 'nor a TF when the course keeps releasing to the instructor',
    'can''t release');
  update courses set tf_can_release = true where id = '20000000-0000-4000-8000-0000000000c1';

  perform pg_temp.ok(t, format(rel, aid, true), 'a TF who may release releases it');
  perform pg_temp.eq((select (released_at is not null)::text from projects where id = pid), 'true',
    'students see the results (released_at)');
  perform pg_temp.eq(pg_temp.grade(aid, b1), '12|scored', 'S1 gets Team 1''s total, released');
  perform pg_temp.eq(pg_temp.grade(aid, b4), '12|scored', 'and so does S4, the other member');
  perform pg_temp.eq(pg_temp.grade(aid, b2), null, 'Team 2 has no done grading: S2 gets no row');
  perform pg_temp.eq(pg_temp.grade(aid, b3), null, 'S3, on no team, gets none');
  perform pg_temp.eq((select label || '|' || kind || '|' || scale || '|' || max_points || '|' || posted
                        from check_ins where id = video_check_in(aid)),
    'Individual|individual|points|15|true', 'in one individual column, out of 5 × categories');
  perform pg_temp.sees(s1, 'select 1 from check_in_results where status = ''scored'' and score = 12', 1,
    'S1 reads their grade');
  perform pg_temp.eq(pg_temp.results(s1, pid) #>> '{team,name}', 'Team 1', 'and their team''s scores');

  -- While released, the gradebook follows the grading.
  perform pg_temp.ok(t, format($q$update project_scores set score = 2
    where project_id = %L and team_id = %L and slot = 1 and category_id = '70000000-0000-4000-8000-000000000003'$q$,
    pid, t1), 'a grader changes a score on the done grading');
  perform pg_temp.eq(pg_temp.grade(aid, b1), '11|scored', 'S1 is re-scored');
  perform pg_temp.eq(pg_temp.grade(aid, b4), '11|scored', 'and S4');

  perform pg_temp.ok(t, format($q$update project_gradings set done_at = null
    where project_id = %L and team_id = %L and slot = 1$q$, pid, t1), 'the grader reopens Team 1''s grading');
  perform pg_temp.eq(pg_temp.grade(aid, b1), '11|needs_review', 'its grade is taken back, not deleted');
  perform pg_temp.sees(s1, 'select 1 from check_in_results where status = ''scored''', 0,
    'S1 no longer sees one');
  perform pg_temp.ok(t, format($q$update project_gradings set done_at = now()
    where project_id = %L and team_id = %L and slot = 1$q$, pid, t1), '(done again)');
  perform pg_temp.eq(pg_temp.grade(aid, b1), '11|scored', 'and it is back');

  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason) values
    (%L, %L, 1, '70000000-0000-4000-8000-000000000002', 3, 'Mostly'),
    (%L, %L, 1, '70000000-0000-4000-8000-000000000003', 4, 'Calm')
    on conflict do nothing$q$, pid, t2, pid, t2), '(Team 2 scored)');
  perform pg_temp.ok(t, format($q$update project_scores set reason = 'Good start'
    where project_id = %L and team_id = %L and slot = 1 and category_id = '70000000-0000-4000-8000-000000000001'$q$,
    pid, t2), '(with a reason for each)');
  perform pg_temp.ok(t, format($q$update project_gradings set grader_name = 'Ana', done_at = now()
    where project_id = %L and team_id = %L and slot = 1$q$, pid, t2), 'Team 2 is marked done while released');
  perform pg_temp.eq(pg_temp.grade(aid, b2), '9|scored', 'S2 gets Team 2''s total: 2 + 3 + 4');

  -- A TF on a course that keeps releasing to the instructor still grades
  -- after the release: the grade follows the release the owner made.
  update courses set tf_can_release = false where id = '20000000-0000-4000-8000-0000000000c1';
  perform pg_temp.ok(t, format($q$update project_scores set score = 4
    where project_id = %L and team_id = %L and slot = 1 and category_id = '70000000-0000-4000-8000-000000000001'$q$,
    pid, t2), 'a TF who may not release changes a released team''s score');
  perform pg_temp.eq(pg_temp.grade(aid, b2), '11|scored', 'and S2''s grade follows: 4 + 3 + 4');
  perform pg_temp.refused(t, format($q$update check_in_results set status = 'needs_review'
    where check_in_id = %L and student_id = %L$q$, video_check_in(aid), b2),
    'but changing a released grade directly is still the instructor''s', 'take back');
  update courses set tf_can_release = true where id = '20000000-0000-4000-8000-0000000000c1';
  perform pg_temp.ok(t, format($q$update project_scores set score = 2
    where project_id = %L and team_id = %L and slot = 1 and category_id = '70000000-0000-4000-8000-000000000001'$q$,
    pid, t2), '(Team 2''s score as it was)');
  perform pg_temp.eq(pg_temp.grade(aid, b2), '9|scored', '(S2 back to 9)');

  -- A second grader on Team 1: each category is the mean of the done gradings.
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason) values
    (%L, %L, 2, '70000000-0000-4000-8000-000000000001', 5, 'a'),
    (%L, %L, 2, '70000000-0000-4000-8000-000000000002', 5, 'b'),
    (%L, %L, 2, '70000000-0000-4000-8000-000000000003', 5, 'c')$q$, pid, t1, pid, t1, pid, t1),
    '(a second grader scores Team 1)');
  perform pg_temp.ok(t, format($q$update project_gradings set grader_name = 'Kai', done_at = now()
    where project_id = %L and team_id = %L and slot = 2$q$, pid, t1), '(and is done)');
  perform pg_temp.eq(pg_temp.grade(aid, b1), '13|scored', 'S1: 4.5 + 5 + 3.5, the mean per category');

  -- An excused student stays excused.
  perform pg_temp.ok(o, format($q$update check_in_results set status = 'excused'
    where check_in_id = %L and student_id = %L$q$, video_check_in(aid), b4), '(the instructor excuses S4)');
  perform pg_temp.ok(t, format($q$update project_scores set score = 4
    where project_id = %L and team_id = %L and slot = 2 and category_id = '70000000-0000-4000-8000-000000000003'$q$,
    pid, t1), '(a score changes)');
  perform pg_temp.eq(pg_temp.grade(aid, b1), '12.5|scored', 'S1 follows it: 4.5 + 5 + 3');
  perform pg_temp.eq(pg_temp.grade(aid, b4), '13|excused', 'S4 stays excused, untouched');

  -- recompute_result_score is not how these are scored.
  perform pg_temp.ok(o, format($q$update activities set points_total = 99 where id = %L$q$, aid),
    'the points total changes (every result is recomputed)');
  perform pg_temp.eq(pg_temp.grade(aid, b1) || ' ' || pg_temp.grade(aid, b2), '12.5|scored 9|scored',
    'and the video grades stay as they are');
  perform recompute_result_score((select id from check_in_results
                                   where check_in_id = video_check_in(aid) and student_id = b1));
  perform pg_temp.eq(pg_temp.grade(aid, b1), '12.5|scored', 'recomputing one directly leaves it too');

  -- Off.
  perform pg_temp.ok(o, format(rel, aid, false), 'the instructor hides the results');
  perform pg_temp.eq((select (released_at is null)::text from projects where id = pid), 'true',
    'released_at is cleared');
  perform pg_temp.eq(pg_temp.grade(aid, b1) || ' ' || pg_temp.grade(aid, b2) || ' ' || pg_temp.grade(aid, b4),
    '12.5|needs_review 9|needs_review 13|excused', 'the grades go back to needs_review; excused stays');
  perform pg_temp.eq(pg_temp.results(s1, pid)::text, '{"released": false}', 'the student sees no results');
  perform pg_temp.sees(s1, 'select 1 from check_in_results where status = ''scored''', 0, 'and no grade');
  perform pg_temp.ok(t, format($q$update project_scores set score = 5
    where project_id = %L and team_id = %L and slot = 2 and category_id = '70000000-0000-4000-8000-000000000003'$q$,
    pid, t1), '(a score changes while hidden)');
  perform pg_temp.eq(pg_temp.grade(aid, b1), '12.5|needs_review', 'hidden grades don''t follow it');
  perform pg_temp.ok(o, format(rel, aid, true), 'released again');
  perform pg_temp.eq(pg_temp.grade(aid, b1) || ' ' || pg_temp.grade(aid, b2), '13|scored 9|scored',
    'with what the grading says now');

  -- A category added while released: nobody has scored it, so every done
  -- grading reopens (0059) and the grades go back until they're done again.
  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name)
    values ('70000000-0000-4000-8000-000000000004', %L, 3, 'Sound')$q$, pid), 'the instructor adds a category');
  perform pg_temp.eq((select trim_scale(a.points_total)::text || '|' || ci.max_points
                        from activities a join check_ins ci on ci.id = video_check_in(aid) where a.id = aid),
    '20|20', 'the activity and its column are out of 20');
  perform pg_temp.eq(pg_temp.grade(aid, b1) || ' ' || pg_temp.grade(aid, b2), '13|needs_review 9|needs_review',
    'and the grades are taken back: no grading is done any more');
  perform pg_temp.ok(o, $q$delete from project_categories where id = '70000000-0000-4000-8000-000000000004'$q$,
    '(taken out again)');
  perform pg_temp.eq((select trim_scale(a.points_total)::text || '|' || ci.max_points
                        from activities a join check_ins ci on ci.id = video_check_in(aid) where a.id = aid),
    '15|15', 'out of 15 again');
end $$;

-- --------------------------------------------- changing the type away
do $$
declare
  o    uuid := '00000000-0000-4000-8000-0000000000a1';
  t    uuid := '00000000-0000-4000-8000-0000000000a2';
  aid  text := '50000000-0000-4000-8000-0000000000a1';
  aid2 text := '50000000-0000-4000-8000-0000000000a2';
  pid2 uuid;
begin
  perform pg_temp.refused(o, format($q$update activities set type = 'challenge' where id = %L$q$, aid),
    'graded, it has to stay a video activity', 'stay a video activity');

  perform pg_temp.ok(o, format($q$insert into activities (id, course_id, title, week, type)
    values (%L, '20000000-0000-4000-8000-0000000000c1', 'Pitch', 5, 'video')$q$, aid2),
    'made as a video activity in one insert');
  pid2 := (select id from projects where activity_id = aid2::uuid);
  perform pg_temp.eq((pid2 is not null)::text, 'true', 'it has its project');
  perform pg_temp.refused(o, format('select release_video(%L, true)', aid2),
    'no rubric: nothing to release', 'Add a category');
  perform pg_temp.ok(o, format($q$update activities set type = 'challenge' where id = %L$q$, aid2),
    'nothing handed in or graded: it can change type');
  perform pg_temp.ok(o, format($q$update activities set type = 'video' where id = %L$q$, aid2),
    '(and back)');
  perform pg_temp.eq((select string_agg(id::text, ',') from projects where activity_id = aid2::uuid), pid2::text,
    'back to the same project');

  perform pg_temp.ok(o, format('delete from activities where id = %L', aid2), 'the instructor deletes it');
  perform pg_temp.eq((select count(*)::text from projects where id = pid2), '0', 'its project goes with it');
end $$;

-- -------------------------------------- replacing a video, and the folder cap
do $$
declare
  o    uuid := '00000000-0000-4000-8000-0000000000a1';
  t    uuid := '00000000-0000-4000-8000-0000000000a2';
  s1   uuid := '00000000-0000-4000-8000-0000000000a5';
  s2   uuid := '00000000-0000-4000-8000-0000000000a6';
  aid3 text := '50000000-0000-4000-8000-0000000000a3';
  t1   text := '40000000-0000-4000-8000-0000000000e1';
  t2   text := '40000000-0000-4000-8000-0000000000e2';
  pid  text;
  f    text;  -- Team 1's folder
  obj  text := $q$insert into storage.objects (bucket_id, name) values ('project-videos', %L)$q$;
  add  text := $q$insert into project_videos (project_id, team_id, path, mime, size_bytes)
                  values (%L, %L, %L, 'video/mp4', 1000)$q$;
  swap text := $q$select replace_project_video(%L, %L, %L, %L, 'video/webm', 2000, 12.5)$q$;
  gone text := $q$delete from storage.objects where bucket_id = 'project-videos' and name = %L$q$;
begin
  -- The Storage API deletes with this set; a bare SQL delete is refused.
  perform set_config('storage.allow_delete_query', 'true', true);
  perform pg_temp.ok(o, format($q$insert into activities (id, course_id, title, week, type)
    values (%L, '20000000-0000-4000-8000-0000000000c1', 'Retake', 6, 'video')$q$, aid3), '(an open video activity)');
  pid := (select id::text from projects where activity_id = aid3::uuid);
  f := pid || '/' || t1 || '/';

  perform pg_temp.ok(s1, format(obj, f || '1.mp4'), '(S1 uploads Team 1''s video)');
  perform pg_temp.ok(s1, format(add, pid, t1, f || '1.mp4'), '(and hands it in)');
  perform pg_temp.refused(s2, format(obj, f || 'x.mp4'), 'a student can''t write in another team''s folder',
    'row-level security');
  perform pg_temp.refused(s1, format(obj, pid || '/' || t2 || '/x.mp4'), 'nor S1 in Team 2''s',
    'row-level security');
  perform pg_temp.ok(s1, format(obj, f || '2.mp4'), 'a replacement goes up beside the video');
  perform pg_temp.refused(s1, format(obj, f || '3.mp4'), 'but not a third file: the folder holds two',
    'row-level security');
  perform pg_temp.refused(t, format(obj, f || '3.mp4'), 'for the staff too', 'row-level security');
  perform pg_temp.sees(s1, format('select * from project_video_strays(%L, %L)', pid, t1), 1,
    'the file no row names is a stray to its team');
  perform pg_temp.sees(s2, format('select * from project_video_strays(%L, %L)', pid, t1), 0,
    'and to nobody else');

  perform pg_temp.refused(s2, format(swap, pid, t1, f || '1.mp4', f || '2.mp4'),
    'another team can''t move Team 1''s video', 'can''t add a video for that team');
  perform pg_temp.refused(s1, format(swap, pid, t1, f || '1.mp4', f || '9.mp4'),
    'nor can S1 move it onto a file that isn''t there', 'didn''t finish uploading');
  perform pg_temp.ok(s1, format(swap, pid, t1, f || '1.mp4', f || '2.mp4'),
    'the student swaps the row onto the new file, under their own rights');
  perform pg_temp.eq((select path || '|' || mime || '|' || size_bytes || '|' || trim_scale(duration_s) || '|' || uploaded_by
                        from project_videos where project_id = pid::uuid and team_id = t1::uuid),
    f || '2.mp4|video/webm|2000|12.5|' || s1, 'the row names the new video, sent by S1');
  perform pg_temp.ok(s1, format(gone, f || '1.mp4'), 'and the old file goes after');
  perform pg_temp.eq((select string_agg(name, ',') from storage.objects where name like f || '%'), f || '2.mp4',
    'one file left: the video');
  perform pg_temp.refused(s1, format($q$update project_videos set size_bytes = 1 where project_id = %L$q$, pid),
    'the row is still never edited directly', 'permission denied');

  perform pg_temp.ok(s1, format(obj, f || '3.mp4'), '(S1 uploads another)');
  perform pg_temp.refused(s1, format(swap, pid, t1, f || '1.mp4', f || '3.mp4'),
    'a swap from a video the row no longer names is refused', 'changed while');

  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name)
    values ('70000000-0000-4000-8000-000000000009', %L, 0, 'Story')$q$, pid), '(a category)');
  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason)
    values (%L, %L, 1, '70000000-0000-4000-8000-000000000009', 4, 'Clear')$q$, pid, t1), '(a grader starts on Team 1)');
  perform pg_temp.refused(s1, format(swap, pid, t1, f || '2.mp4', f || '3.mp4'),
    'once grading has started the team can''t replace it', 'grading has started');
  perform pg_temp.eq((select path from project_videos where project_id = pid::uuid and team_id = t1::uuid), f || '2.mp4',
    'and the graded video stays');
  perform pg_temp.ok(t, format(swap, pid, t1, f || '2.mp4', f || '3.mp4'), 'the staff still can');
end $$;

\echo 'All 0066 checks passed.'
rollback;
