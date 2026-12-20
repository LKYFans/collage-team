-- What 0065 promises: a project takes a video only once its instructor says
-- so; a student adds and reads only their own team's, at both doors (the row
-- and the object); a video is never edited; a team can take theirs back until
-- a grader has started on them, the staff always can; and the AI draft is the
-- staff's alone — a student never reads it, released or not.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0065_project_videos.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0065. Everything runs in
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
-- O owns C1 (TFs grade) and has T as a TF. On C1: S1 on Team 1, S2 on Team 2,
-- S3 on no team. X is a student on C2 only. Z is nobody here.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'o@pv.test'),
  ('00000000-0000-4000-8000-0000000000a2', 't@pv.test'),
  ('00000000-0000-4000-8000-0000000000a5', 's1@pv.test'),
  ('00000000-0000-4000-8000-0000000000a6', 's2@pv.test'),
  ('00000000-0000-4000-8000-0000000000a7', 's3@pv.test'),
  ('00000000-0000-4000-8000-0000000000a8', 'x@pv.test'),
  ('00000000-0000-4000-8000-0000000000a9', 'z@pv.test');

insert into courses (id, name, owner_id, tf_can_grade) values
  ('20000000-0000-4000-8000-0000000000c1', 'C1', '00000000-0000-4000-8000-0000000000a1', true),
  ('20000000-0000-4000-8000-0000000000c2', 'C2', '00000000-0000-4000-8000-0000000000a1', true);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000000c1', 'T', 't@pv.test', '00000000-0000-4000-8000-0000000000a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-0000000000c1', 'S1', 's1@pv.test',
   '00000000-0000-4000-8000-0000000000a5', 1),
  ('10000000-0000-4000-8000-0000000000b2', '20000000-0000-4000-8000-0000000000c1', 'S2', 's2@pv.test',
   '00000000-0000-4000-8000-0000000000a6', 2),
  ('10000000-0000-4000-8000-0000000000b3', '20000000-0000-4000-8000-0000000000c1', 'S3', 's3@pv.test',
   '00000000-0000-4000-8000-0000000000a7', 3),
  ('10000000-0000-4000-8000-0000000000b8', '20000000-0000-4000-8000-0000000000c2', 'X', 'x@pv.test',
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
  t1  text := '40000000-0000-4000-8000-0000000000e1';
  t2  text := '40000000-0000-4000-8000-0000000000e2';
  t3  text := '40000000-0000-4000-8000-0000000000e3';
  v1  text;
  v2  text;
  add text := $q$insert into project_videos (project_id, team_id, path, mime, size_bytes, duration_s)
                 values (%L, %L, %L, 'video/mp4', 1000, 61.5)$q$;
  obj text := $q$insert into storage.objects (bucket_id, name) values ('project-videos', %L)$q$;
  rev text := $q$insert into project_ai_reviews (project_id, team_id, video_path, model, transcript, moments, suggestions)
                 values (%L, %L, %L, 'a-model', '[]', '[]', '[]')$q$;
begin
  -- Newer storage refuses a DELETE on its tables unless this is set: the app
  -- goes through the Storage API, which runs the same policy.
  perform set_config('storage.allow_delete_query', 'true', true);
  v1 := pj || '/' || t1 || '/1-demo.mp4';
  v2 := pj || '/' || t2 || '/1-demo.mp4';

  perform pg_temp.ok(o, format($q$insert into projects (id, course_id, title)
    values (%L, '20000000-0000-4000-8000-0000000000c1', 'Fair')$q$, pj), '(a project)');
  perform pg_temp.ok(o, format($q$insert into project_categories (id, project_id, position, name)
    values (%L, %L, 0, 'Robustness')$q$, rob, pj), '(its category)');

  -- ---------------------------------------------- a project says so first
  perform pg_temp.eq((select takes_video::text from projects where id = pj::uuid), 'false',
    'a project takes no video until it''s told to');
  perform pg_temp.refused(s1, format(add, pj, t1, v1), 'so a student can''t hand one in', 'doesn''t take a video');
  perform pg_temp.refused(s1, format(obj, v1), 'nor put the file in the bucket');
  perform pg_temp.refused(t, format(add, pj, t1, v1), 'nor can a TF add one', 'doesn''t take a video');
  -- RLS turns a TF's update into no rows rather than an error (as with release, 0063).
  perform pg_temp.ok(t, format($q$update projects set takes_video = true where id = %L$q$, pj),
    '(a TF tries to switch videos on)');
  perform pg_temp.eq((select takes_video::text from projects where id = pj::uuid), 'false',
    'still off: only the instructor does that');
  perform pg_temp.ok(s1, format($q$update projects set takes_video = true where id = %L$q$, pj),
    '(so does a student)');
  perform pg_temp.eq((select takes_video::text from projects where id = pj::uuid), 'false', 'still off');
  -- Since 0066 an instructor can't switch a project on its own to videos (a
  -- video activity is how): this stands in for one switched on before 0066,
  -- which keeps every promise below.
  update projects set takes_video = true where id = pj::uuid;

  -- -------------------------------------------------- whose video it is
  perform pg_temp.ok(s1, format(obj, v1), 'a student puts their own team''s file in the bucket');
  perform pg_temp.ok(s1, format(add, pj, t1, v1), 'and the row that names it');
  perform pg_temp.eq((select uploaded_by::text from project_videos where path = v1), s1::text,
    'filed under whoever sent it');
  perform pg_temp.refused(s1, format(add, pj, t2, v2), 'a student can''t add one for another team',
    'can''t add a video for that team');
  perform pg_temp.refused(s1, format(obj, v2), 'nor put a file under another team''s path');
  perform pg_temp.refused(s3, format(add, pj, t1, pj || '/' || t1 || '/2-x.mp4'),
    'a student on no team can''t add one', 'can''t add a video for that team');
  perform pg_temp.refused(x, format(add, pj, t1, pj || '/' || t1 || '/3-x.mp4'),
    'nor a student on another course', 'can''t add a video for that team');
  perform pg_temp.refused(z, format(obj, pj || '/' || t1 || '/4-x.mp4'), 'nor somebody on no course');
  perform pg_temp.refused(s1, format(obj, 'not-a-uuid/' || t1 || '/5-x.mp4'),
    'a path that isn''t <project>/<team>/<file> is nobody''s to write');
  perform pg_temp.refused(s1, format(add, pj, t1, v1), 'one video per team: a second is refused');
  perform pg_temp.refused(t, format(add, pj, t2, v1), 'a row can''t name another team''s path',
    'project_videos_path_matches');
  perform pg_temp.refused(s1, format($q$update project_videos set size_bytes = 2 where path = %L$q$, v1),
    'a video is never edited', 'permission denied');

  -- The staff add one for a team that emailed theirs in.
  perform pg_temp.ok(t, format(obj, v2), 'a TF who may grade puts a team''s file in');
  perform pg_temp.ok(t, format(add, pj, t2, v2), 'and its row');
  perform pg_temp.refused(t, format(add, pj, t3, pj || '/' || t3 || '/1-old.mp4'),
    'but not for a team this project doesn''t grade', 'can''t add a video for that team');

  -- ------------------------------------------------------------ the reads
  perform pg_temp.sees(s1, 'select 1 from project_videos', 1, 'a student reads their own team''s video');
  perform pg_temp.sees(s1, format('select 1 from project_videos where team_id = %L', t2), 0,
    'and not another team''s');
  perform pg_temp.sees(s1, $q$select 1 from storage.objects where bucket_id = 'project-videos'$q$, 1,
    'the same at the bucket: one object, theirs');
  perform pg_temp.sees(s3, 'select 1 from project_videos', 0, 'a student on no team reads none');
  perform pg_temp.sees(x, 'select 1 from project_videos', 0, 'a student on another course reads none');
  perform pg_temp.sees(x, $q$select 1 from storage.objects where bucket_id = 'project-videos'$q$, 0,
    '(nor any object)');
  perform pg_temp.sees(z, 'select 1 from project_videos', 0, 'nor somebody on no course');
  perform pg_temp.sees(t, 'select 1 from project_videos', 2, 'the TF reads every team''s');
  perform pg_temp.sees(o, $q$select 1 from storage.objects where bucket_id = 'project-videos'$q$, 2,
    'and the instructor every object');

  -- ------------------------------------------------------------ the draft
  perform pg_temp.ok(t, format(rev, pj, t1, v1), 'a TF who may grade keeps an AI draft');
  perform pg_temp.ok(t, format($q$update project_ai_reviews set notes = 'again' where project_id = %L and team_id = %L$q$, pj, t1),
    'and replaces it');
  perform pg_temp.sees(o, 'select 1 from project_ai_reviews', 1, 'the instructor reads it');
  perform pg_temp.sees(s1, 'select 1 from project_ai_reviews', 0, 'the team it''s about does not');
  perform pg_temp.refused(s1, format(rev, pj, t1, v1), 'and can''t write one', 'can''t review this project');
  perform pg_temp.sees(x, 'select 1 from project_ai_reviews', 0, 'nor can anybody else read it');
  perform pg_temp.refused(t, format(rev, pj, t3, 'x'), 'a draft is only for a team this project grades',
    'isn''t one of the teams');
  perform pg_temp.ok(o, format($q$update projects set released_at = now() where id = %L$q$, pj), '(results released)');
  perform pg_temp.sees(s1, 'select 1 from project_ai_reviews', 0, 'released or not, a student never reads the draft');
  perform pg_temp.eq((select count(*)::text from project_scores where project_id::text = pj), '0', 'and a draft is not a grade: nothing was scored');

  -- ------------------------------------------------------ taking it back
  perform pg_temp.ok(s2, format($q$delete from project_videos where project_id = %L and team_id = %L$q$, pj, t1),
    '(another team tries to remove it)');
  perform pg_temp.eq((select count(*)::text from project_videos where path = v1), '1', 'which removes nothing');
  perform pg_temp.ok(s2, format($q$delete from project_videos where project_id = %L and team_id = %L$q$, pj, t2),
    'a team takes its own video back, before anyone has graded it');
  perform pg_temp.ok(s2, format($q$delete from storage.objects where bucket_id = 'project-videos' and name = %L$q$, v2),
    'and the file with it');
  perform pg_temp.eq((select count(*)::text from storage.objects where name = v2), '0', '(gone)');

  perform pg_temp.ok(t, format($q$insert into project_scores (project_id, team_id, slot, category_id, score, reason)
    values (%L, %L, 1, %L, 4, 'Held up')$q$, pj, t1, rob), '(a grader starts on Team 1)');
  perform pg_temp.ok(s1, format($q$delete from project_videos where project_id = %L and team_id = %L$q$, pj, t1),
    '(Team 1 tries to take its video back)');
  perform pg_temp.eq((select count(*)::text from project_videos where path = v1), '1',
    'once grading has started, the video stays');
  perform pg_temp.ok(s1, format($q$delete from storage.objects where bucket_id = 'project-videos' and name = %L$q$, v1),
    '(and tries the file)');
  perform pg_temp.eq((select count(*)::text from storage.objects where name = v1), '1', 'which stays too');

  -- The grading switch for TFs governs their videos and drafts as it does their marks.
  update courses set tf_can_grade = false where id = '20000000-0000-4000-8000-0000000000c1';
  perform pg_temp.refused(t, format(add, pj, t2, v2), 'a TF who may not grade can''t add a video');
  perform pg_temp.refused(t, format(rev, pj, t2, v2), 'nor keep a draft', 'can''t review this project');
  perform pg_temp.sees(t, 'select 1 from project_videos', 1, 'but still watches');
  perform pg_temp.sees(t, 'select 1 from project_ai_reviews', 1, 'and still reads the draft');
  update courses set tf_can_grade = true where id = '20000000-0000-4000-8000-0000000000c1';

  perform pg_temp.ok(t, format($q$delete from project_videos where project_id = %L and team_id = %L$q$, pj, t1),
    'the staff can always remove one');
  perform pg_temp.eq((select count(*)::text from project_videos where project_id::text = pj), '0', '(gone)');

  -- Switched off again: nothing new comes in.
  perform pg_temp.ok(o, format($q$update projects set takes_video = false where id = %L$q$, pj), '(videos switched off)');
  perform pg_temp.refused(s1, format(add, pj, t1, pj || '/' || t1 || '/9-late.mp4'),
    'a project that stopped taking videos takes no more', 'doesn''t take a video');
end $$;

\echo 'All 0065 checks passed.'
rollback;
