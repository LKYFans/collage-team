-- What 0070 promises: a bucket that is off refuses students' writes in the
-- database, and nothing else changes.
--
--   npm run test:sql -- 0070
--
-- 1. Every table of every bucket has the guard, keyed on its own bucket, and
--    can be traced back to its class; no table of the basics has it except
--    check_in_results. Every kind of activity is in exactly one bucket.
-- 2. With a bucket off, a student's write to its tables is refused, whether
--    straight into a table or through a function (a live vote, a peer
--    evaluation); so is uploading or deleting its files. The student still reads what
--    is there. Switched back on, the same write goes through.
-- 3. A hand-in to an activity whose bucket is off is refused, though
--    check_in_results is in the basics.
-- 4. Teams off doesn't stop a team handing in an assignment, which records
--    the team as it stood.
-- 5. The class's instructor and TFs still write; so does the server, with
--    nobody signed in.
-- 6. Every table, one by one: its own bucket off refuses a student's update
--    and delete past row-level security (as a function would write), and lets
--    staff through; back on, the student gets through.
-- 7. Running the file again changes nothing.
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

/** The first column of q's first row, as text, run as uid. */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare got text;
begin
  perform pg_temp.as_user(uid);
  execute q into got;
  perform pg_temp.as_admin();
  return got;
exception when others then
  perform pg_temp.as_admin();
  raise exception 'FAIL  running % — unexpected error: %', q, sqlerrm;
end $$;

/**
 * Runs q with uid's claims but without switching role, so row-level security
 * doesn't apply: the way a security definer function writes for someone.
 * Always rolled back. Returns the error, or null when it went through.
 */
create function pg_temp.past_rls(uid uuid, q text) returns text language plpgsql as $$
declare got text;
begin
  begin
    perform set_config('request.jwt.claims',
      json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
    execute q;
    raise exception 'went through';
  exception when others then
    got := sqlerrm;
  end;
  perform set_config('request.jwt.claims', '', true);
  return nullif(got, 'went through');
end $$;

/** Switch a bucket in class C, as the admin page would (0067 tests the RPC). */
-- A bucket off for new classes (On-platform work) has no row in C until
-- it is first switched, as on the admin page.
create function pg_temp.switch(b text, turn_on boolean) returns void language plpgsql as $$
begin
  insert into course_buckets (course_id, bucket_id, enabled)
  values ('20000000-0000-4000-8000-000000000001', b, turn_on)
  on conflict (course_id, bucket_id) do update set enabled = excluded.enabled;
end $$;

-- Which bucket each table belongs to: docs/buckets.md, as in 0064's test.
create temp table bucket_of (tbl text primary key, bucket text not null) on commit drop;
insert into bucket_of values
  ('courses', 'basics'), ('profiles', 'basics'), ('students', 'basics'),
  ('course_invites', 'basics'), ('course_tfs', 'basics'), ('tf_invitation_declines', 'basics'),
  ('course_weeks', 'basics'), ('activities', 'basics'), ('check_ins', 'basics'),
  ('check_in_results', 'basics'), ('tutorial_absences', 'basics'),
  ('buckets', 'basics'), ('course_buckets', 'basics'), ('class_changes', 'basics'),
  ('platform_admins', 'basics'), ('class_rules', 'basics'), ('course_rules', 'basics'),
  ('platform_settings', 'basics'), ('ai_allowed', 'basics'),
  ('activity_questions', 'assignments'), ('rubric_items', 'assignments'),
  ('submission_marks', 'assignments'), ('submission_files', 'assignments'),
  ('submission_pages', 'assignments'), ('hand_in_reopens', 'assignments'),
  ('feedback_images', 'assignments'), ('recordings', 'assignments'),
  ('team_sets', 'teams'), ('teams', 'teams'), ('team_members', 'teams'), ('activity_rosters', 'teams'),
  ('tutorial_marks', 'live_discussion'), ('tutorial_graders', 'live_discussion'),
  ('live_state', 'live_questions'), ('live_questions', 'live_questions'), ('live_keys', 'live_questions'),
  ('live_responses', 'live_questions'), ('live_votes', 'live_questions'), ('live_locks', 'live_questions'),
  ('live_attempts', 'live_questions'), ('live_leader_votes', 'live_questions'),
  ('live_team_setup', 'live_questions'), ('live_explanations', 'live_questions'),
  ('projects', 'projects'), ('project_categories', 'projects'),
  ('project_gradings', 'projects'), ('project_scores', 'projects'),
  ('te_settings', 'peer_eval'), ('te_categories', 'peer_eval'),
  ('te_questions', 'peer_eval'), ('te_ratings', 'peer_eval'),
  ('te_comments', 'peer_eval'), ('te_submissions', 'peer_eval'),
  ('te_notes', 'peer_eval'),
  ('team_resources', 'team_files'), ('team_folders', 'team_files'),
  -- On-platform work
  ('work_drafts', 'on_platform_work'), ('work_notes', 'on_platform_work'),
  -- AI for students
  ('student_ai_messages', 'ai_for_students'),
  -- Formative checks
  ('quiz_settings', 'formative_checks'), ('quiz_questions', 'formative_checks'),
  ('quiz_keys', 'formative_checks'), ('quiz_attempts', 'formative_checks'),
  ('quiz_answers', 'formative_checks');

-- The guard's bucket on each table: '' follows the activity's bucket only.
create temp view guarded as
  select c.relname::text as tbl,
         convert_from(substring(t.tgargs from 1 for position('\x00'::bytea in t.tgargs) - 1), 'UTF8') as arg
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where t.tgname = 'trg_bucket_writes' and c.relnamespace = 'public'::regnamespace;

-- ---------------------------------------------------- 1. the guard is on
do $$
declare
  bad text;
  missing text;
begin
  select string_agg(t.tablename, ', ' order by t.tablename) into missing
    from pg_tables t
   where t.schemaname = 'public'
     and t.tablename <> 'local_applied_migrations'  -- scripts/local-db.sh's own
     and not exists (select 1 from bucket_of b where b.tbl = t.tablename);
  if missing is not null then
    raise exception 'FAIL  tables with no bucket: % — add them to docs/buckets.md, this file and 0064''s test', missing;
  end if;
  raise notice 'ok    every table belongs to the basics or one bucket';

  -- A bucket's table: guarded with its bucket. activity_rosters: the activity's.
  select string_agg(format('%s (%s, guard %s)', b.tbl, b.bucket, coalesce(g.arg, 'none')), '; ') into bad
    from bucket_of b left join guarded g on g.tbl = b.tbl
   where b.bucket <> 'basics'
     and g.arg is distinct from case when b.tbl = 'activity_rosters' then '' else b.bucket end;
  if bad is not null then raise exception 'FAIL  bucket tables not guarded by their bucket: %', bad; end if;
  raise notice 'ok    every bucket table has the guard, keyed on its own bucket';

  -- Before each row, on insert, update and delete: a guard that misses one
  -- lets that write through. (tgtype: 1 row, 2 before, 4 insert, 8 delete, 16 update.)
  select string_agg(c.relname::text, ', ' order by c.relname) into bad
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where t.tgname = 'trg_bucket_writes' and c.relnamespace = 'public'::regnamespace
     and t.tgtype & 31 <> 31;
  if bad is not null then raise exception 'FAIL  guards that miss a kind of write: %', bad; end if;
  raise notice 'ok    every guard runs before each row is inserted, updated or deleted';

  select string_agg(b.tbl, ', ') into bad
    from bucket_of b join guarded g on g.tbl = b.tbl
   where b.bucket = 'basics' and not (b.tbl = 'check_in_results' and g.arg = '');
  if bad is not null then raise exception 'FAIL  basics tables with a bucket guard: %', bad; end if;
  perform pg_temp.eq((select arg from guarded where tbl = 'check_in_results'), '',
    'in the basics only hand-ins are guarded, by the activity''s bucket');

  -- The guard finds a row's class through one of these; one must be set.
  select string_agg(g.tbl, ', ') into bad
    from guarded g
   where not exists (
     select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = g.tbl and c.is_nullable = 'NO'
        and c.column_name in ('course_id', 'activity_id', 'result_id', 'check_in_id',
                              'project_id', 'team_set_id', 'team_id'));
  if bad is not null then raise exception 'FAIL  guarded tables the guard can''t trace to a class: %', bad; end if;
  raise notice 'ok    every guarded table has a column, never empty, that leads to its class';

  -- Every kind activities.type allows is in exactly one bucket.
  select string_agg(format('%s (%s)', k, n), ', ') into bad
    from (select m[1] as k,
                 (select count(*) from buckets b where m[1] = any (b.activity_types)) as n
            from pg_constraint c,
                 regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''::text', 'g') m
           where c.conrelid = 'public.activities'::regclass and c.contype = 'c'
             and pg_get_constraintdef(c.oid) like '%type = ANY%') x
   where n <> 1;
  if bad is not null then raise exception 'FAIL  kinds of activity not in exactly one bucket: %', bad; end if;
  raise notice 'ok    every kind of activity is in exactly one bucket';

  perform pg_temp.eq((select string_agg(cmd, ',' order by cmd) from pg_policies
                       where schemaname = 'storage' and tablename = 'objects'
                         and permissive = 'RESTRICTIVE' and policyname like 'bucket off:%'), 'DELETE,INSERT',
    'files: restrictive upload and delete policies');
  -- Updates have no bucket check, so nothing but the instructor's own
  -- activity files may be updated in place.
  perform pg_temp.eq((select string_agg(policyname, ',') from pg_policies
                       where schemaname = 'storage' and tablename = 'objects'
                         and permissive = 'PERMISSIVE' and cmd in ('UPDATE', 'ALL')), 'owner writes activity files',
    'and no student can change a stored file in place');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C, T is its TF, A1 and A2 are team A, B1 team B. OD owns D.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@enforce.test'),
  ('00000000-0000-4000-8000-000000000002', 't@enforce.test'),
  ('00000000-0000-4000-8000-000000000003', 'od@enforce.test'),
  ('00000000-0000-4000-8000-000000000011', 'a1@enforce.test'),
  ('00000000-0000-4000-8000-000000000012', 'a2@enforce.test'),
  ('00000000-0000-4000-8000-000000000021', 'b1@enforce.test');
insert into courses (id, name, owner_id, tf_can_checkin, tf_can_grade) values
  ('20000000-0000-4000-8000-000000000001', 'Class C', '00000000-0000-4000-8000-000000000001', true, true),
  ('20000000-0000-4000-8000-000000000002', 'Class D', '00000000-0000-4000-8000-000000000003', false, false);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-000000000001', 'T', 't@enforce.test', '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'A1', 'a1@enforce.test', '00000000-0000-4000-8000-000000000011'),
  ('10000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'A2', 'a2@enforce.test', '00000000-0000-4000-8000-000000000012'),
  ('10000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000001', 'B1', 'b1@enforce.test', '00000000-0000-4000-8000-000000000021');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Teams');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-00000000000a', '30000000-0000-4000-8000-000000000001', 'Team A', 0),
  ('40000000-0000-4000-8000-00000000000b', '30000000-0000-4000-8000-000000000001', 'Team B', 1);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000011'),
  ('40000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000012'),
  ('40000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-000000000021');
update courses set current_team_set_id = '30000000-0000-4000-8000-000000000001'
 where id = '20000000-0000-4000-8000-000000000001';

-- H: an assignment each student hands in. G: one each team hands in.
-- L: live questions. E: a peer evaluation.
insert into activities (id, course_id, title, type, scope, due_at) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'H', 'assignment', 'indiv', null),
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'G', 'assignment', 'team', null),
  ('50000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'L', 'live', 'indiv', null),
  ('50000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'E', 'teameval', 'indiv', now() + interval '1 day');
insert into check_ins (id, activity_id, label, kind) values
  ('51000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'Individual', 'indiv'),
  ('51000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 'Team', 'team'),
  ('51000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000003', 'Individual', 'indiv');

insert into live_questions (id, activity_id, position, kind, stem, options) values
  ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003', 0, 'mc', 'Which?', '["one","two"]');
insert into live_keys (question_id, activity_id, correct_option) values
  ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003', 0);
insert into live_explanations (question_id, activity_id, body) values
  ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003', 'Because.');

insert into te_categories (id, activity_id, position, name, levels) values
  ('61000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000004', 0, 'Effort', '["a","b","c","d","e"]');
insert into te_questions (id, activity_id, position, audience, prompt) values
  ('62000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000004', 0, 'self', 'Reflection'),
  ('62000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000004', 1, 'peer', 'One thing');

insert into projects (id, course_id, title, team_set_id) values
  ('63000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Pitch', '30000000-0000-4000-8000-000000000001');
insert into project_categories (id, project_id, position, name) values
  ('64000000-0000-4000-8000-000000000001', '63000000-0000-4000-8000-000000000001', 0, 'Clarity');

-- ----------------------------------------------- 2-5. what students can do
do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  T  uuid := '00000000-0000-4000-8000-000000000002';
  OD uuid := '00000000-0000-4000-8000-000000000003';
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  C  text := '20000000-0000-4000-8000-000000000001';
  sA1 text := '10000000-0000-4000-8000-000000000011';
  sA2 text := '10000000-0000-4000-8000-000000000012';
  tA text := '40000000-0000-4000-8000-00000000000a';
  H  text := '50000000-0000-4000-8000-000000000001';
  L  text := '50000000-0000-4000-8000-000000000003';
  E  text := '50000000-0000-4000-8000-000000000004';
  ciH text := '51000000-0000-4000-8000-000000000001';
  ciG text := '51000000-0000-4000-8000-000000000002';
  ciL text := '51000000-0000-4000-8000-000000000003';
  r1 text := '52000000-0000-4000-8000-000000000001';
  q1 text := '60000000-0000-4000-8000-000000000001';
  c1 text := '61000000-0000-4000-8000-000000000001';
  qs text := '62000000-0000-4000-8000-000000000001';
  P  text := '63000000-0000-4000-8000-000000000001';
  f1 text := '65000000-0000-4000-8000-000000000001';
  rs1 text := '66000000-0000-4000-8000-000000000001';
  rs2 text := '66000000-0000-4000-8000-000000000002';
  sub_path text := C || '/' || H || '/' || r1 || '/a.pdf';
  rec_path text := C || '/' || H || '/' || r1 || '/a.webm';
  res_path text := C || '/files/' || tA || '/doc.pdf';
  r2 text := '52000000-0000-4000-8000-000000000002';
  eval_of text := 'select save_team_eval(%L, %L, %L)';
begin
  -- ---- the helpers
  perform pg_temp.eq(pg_temp.val(O, format('select is_class_staff(%L)', C)), 'true', 'the instructor is staff');
  perform pg_temp.eq(pg_temp.val(T, format('select is_class_staff(%L)', C)), 'true', 'a TF is staff');
  perform pg_temp.eq(pg_temp.val(A1, format('select is_class_staff(%L)', C)), 'false', 'a student isn''t');
  perform pg_temp.eq(pg_temp.val(OD, format('select is_class_staff(%L)', C)), 'false', 'nor is another class''s instructor');
  perform pg_temp.eq(pg_temp.val(A1, format('select activity_bucket(%L)', H)), 'assignments', 'an assignment is in Assignments');
  perform pg_temp.eq(pg_temp.val(A1, format('select activity_bucket(%L)', L)), 'live_questions', 'a live activity in Live questions');
  perform pg_temp.eq(pg_temp.val(A1, format('select activity_bucket(%L)', E)), 'peer_eval', 'a team evaluation in Peer evaluation');
  perform pg_temp.eq(pg_temp.val(A1, 'select activity_bucket(''59999999-0000-4000-8000-000000000000'')'), null,
    'no such activity, no bucket');

  -- ---- Assignments
  perform pg_temp.ok(A1, format('insert into check_in_results (id, check_in_id, subject_type, student_id, status) values (%L, %L, ''student'', %L, ''draft'')',
    r1, ciH, sA1), 'Assignments on: A1 starts a hand-in');
  perform pg_temp.switch('assignments', false);
  perform pg_temp.refused(A1, format('update check_in_results set status = ''submitted'', text = ''done'' where id = %L', r1),
    'Assignments off: A1 can''t hand it in', 'switched off');
  perform pg_temp.refused(A2, format('insert into check_in_results (check_in_id, subject_type, student_id, status) values (%L, ''student'', %L, ''draft'')',
    ciH, sA2), 'nor can A2 start one', 'switched off');
  perform pg_temp.refused(A1, format('insert into submission_files (result_id, path, page_count, created_by) values (%L, %L, 1, %L)', r1, sub_path, A1),
    'nor add a PDF', 'switched off');
  perform pg_temp.refused(A1, format('insert into recordings (result_id, path, created_by) values (%L, %L, %L)', r1, rec_path, A1),
    'nor a recording', 'switched off');
  perform pg_temp.refused(A1, format('insert into storage.objects (bucket_id, name) values (''submissions'', %L)', sub_path),
    'nor upload the PDF', 'bucket off');
  perform pg_temp.refused(A1, format('insert into storage.objects (bucket_id, name) values (''recordings'', %L)', rec_path),
    'nor the recording', 'bucket off');
  perform pg_temp.sees(A1, format('select 1 from check_in_results where id = %L', r1), 1, 'A1 still reads their hand-in');
  perform pg_temp.ok(O, format('update check_in_results set feedback = ''Start again'' where id = %L', r1),
    'the instructor still writes to it');
  perform pg_temp.ok(T, format('update check_in_results set feedback = ''Start again, please'' where id = %L', r1),
    'and so does a TF who grades');
  perform pg_temp.switch('assignments', true);
  perform pg_temp.ok(A1, format('update check_in_results set status = ''submitted'', text = ''done'' where id = %L', r1),
    'Assignments back on: A1 hands it in');
  perform pg_temp.ok(A1, format($q$
    insert into storage.objects (bucket_id, name) values ('submissions', %L), ('recordings', %L);
    insert into submission_files (result_id, path, page_count, created_by) values (%L, %L, 1, %L);
    insert into recordings (result_id, path, created_by) values (%L, %L, %L);
  $q$, sub_path, rec_path, r1, sub_path, A1, r1, rec_path, A1),
    'and uploads a PDF and a recording');

  -- ---- an activity's bucket, on a table of the basics
  perform pg_temp.switch('live_questions', false);
  perform pg_temp.refused(A1, format('insert into check_in_results (check_in_id, subject_type, student_id, status) values (%L, ''student'', %L, ''draft'')',
    ciL, sA1), 'Live questions off: no hand-in to a live activity, Assignments on or not', 'switched off');
  perform pg_temp.switch('live_questions', true);
  perform pg_temp.ok(A1, format('insert into check_in_results (id, check_in_id, subject_type, student_id, status) values (%L, %L, ''student'', %L, ''draft'')',
    r2, ciL, sA1), 'back on: it goes in');
  perform pg_temp.switch('live_questions', false);
  perform pg_temp.eq(pg_temp.past_rls(A1, format('update check_in_results set check_in_id = %L where id = %L', ciG, r2)),
    'That part of the class is switched off just now, so nothing in it can change.',
    'a write that moves a row out of a bucket that is off is refused too');
  perform pg_temp.switch('live_questions', true);

  -- ---- Teams
  perform pg_temp.switch('teams', false);
  perform pg_temp.ok(A1, format('insert into check_in_results (check_in_id, subject_type, team_id, status, text) values (%L, ''team'', %L, ''submitted'', ''ours'')',
    ciG, tA), 'Teams off: team A still hands in its assignment');
  perform pg_temp.sees(O, 'select 1 from activity_rosters where activity_id = ''50000000-0000-4000-8000-000000000002''', 3,
    'and the hand-in records the teams as they stood');
  perform pg_temp.refused(A1, format(eval_of, E,
      jsonb_build_array(jsonb_build_object('category_id', c1, 'ratee_id', sA2, 'score', 4)), '[]'),
    'Teams off takes Peer evaluation with it: no evaluation saved', 'switched off');
  perform pg_temp.ok(O, format('update teams set name = ''Team Able'' where id = %L', tA), 'the instructor still renames a team');
  perform pg_temp.switch('teams', true);

  -- ---- Live questions
  perform pg_temp.ok(A1, format('insert into live_responses (question_id, activity_id, student_id, answer) values (%L, %L, %L, ''A'')', q1, L, sA1),
    'Live questions on: A1 answers');
  perform pg_temp.switch('live_questions', false);
  perform pg_temp.refused(A2, format('insert into live_responses (question_id, activity_id, student_id, answer) values (%L, %L, %L, ''B'')', q1, L, sA2),
    'Live questions off: A2 can''t answer', 'switched off');
  perform pg_temp.refused(A1, format('update live_responses set answer = ''B'' where question_id = %L and student_id = %L', q1, sA1),
    'nor A1 change an answer', 'switched off');
  perform pg_temp.sees(A1, format('select 1 from live_responses where student_id = %L', sA1), 1, 'A1 still reads their answer');
  perform pg_temp.ok(O, format('update live_explanations set body = ''Because, really.'' where question_id = %L', q1),
    'the instructor still edits an explanation');
  perform pg_temp.switch('live_questions', true);
  perform pg_temp.ok(A2, format('insert into live_responses (question_id, activity_id, student_id, answer) values (%L, %L, %L, ''B'')', q1, L, sA2),
    'back on: A2 answers');
  perform pg_temp.ok(O, format('select start_live_team(%L)', L), 'the instructor starts team mode');
  perform pg_temp.ok(A1, format('select cast_vote(%L, ''A'')', q1), 'A1 votes');
  perform pg_temp.switch('live_questions', false);
  perform pg_temp.refused(A2, format('select cast_vote(%L, ''A'')', q1), 'off: A2 can''t vote', 'switched off');
  perform pg_temp.refused(A1, format('select lock_team_answer(%L)', q1), 'nor A1 lock the answer', 'switched off');
  perform pg_temp.refused(A1, format('select vote_live_leader(%L, %L)', L, sA1), 'nor vote for a leader', 'switched off');
  perform pg_temp.switch('live_questions', true);
  perform pg_temp.ok(A2, format('select cast_vote(%L, ''A'')', q1), 'back on: A2 votes');
  perform pg_temp.ok(A1, format('select vote_live_leader(%L, %L)', L, sA1), 'A1 votes for a leader');
  perform pg_temp.ok(A1, format('select lock_team_answer(%L)', q1), 'and team A locks its answer');

  -- ---- Peer evaluation
  perform pg_temp.ok(A1, format(eval_of, E,
      jsonb_build_array(jsonb_build_object('category_id', c1, 'ratee_id', sA2, 'score', 4)),
      jsonb_build_array(jsonb_build_object('question_id', qs, 'subject_id', sA1, 'body', 'mine'))),
    'Peer evaluation on: A1 saves an evaluation');
  perform pg_temp.switch('peer_eval', false);
  perform pg_temp.refused(A2, format(eval_of, E,
      jsonb_build_array(jsonb_build_object('category_id', c1, 'ratee_id', sA1, 'score', 5)), '[]'),
    'off: A2 can''t save one', 'switched off');
  perform pg_temp.refused(A1, format(eval_of, E,
      jsonb_build_array(jsonb_build_object('category_id', c1, 'ratee_id', sA2, 'score', 2)), '[]'),
    'nor A1 change theirs', 'switched off');
  perform pg_temp.sees(A1, format('select 1 from te_ratings where activity_id = %L', E), 1, 'A1 still reads their rating');
  perform pg_temp.ok(O, format('update te_settings set anonymize = false where activity_id = %L', E),
    'the instructor still changes its settings');
  perform pg_temp.switch('peer_eval', true);
  perform pg_temp.ok(A2, format(eval_of, E,
      jsonb_build_array(jsonb_build_object('category_id', c1, 'ratee_id', sA1, 'score', 5)), '[]'),
    'back on: A2 saves one');

  -- ---- Team files
  perform pg_temp.ok(A1, format($q$
    insert into team_folders (id, team_id, name, created_by) values (%L, %L, 'Notes', %L);
    insert into team_resources (id, team_id, title, path, created_by) values
      (%L, %L, 'Doc', %L, %L), (%L, %L, 'Draft', %L, %L);
    insert into storage.objects (bucket_id, name) values ('resources', %L);
  $q$, f1, tA, A1, rs1, tA, res_path, A1, rs2, tA, res_path || '.2', A1, res_path),
    'Team files on: A1 adds a folder and two files');
  perform pg_temp.switch('team_files', false);
  perform pg_temp.refused(A1, format('insert into team_folders (team_id, name, created_by) values (%L, ''More'', %L)', tA, A1),
    'off: no new folder', 'switched off');
  perform pg_temp.refused(A1, format('update team_resources set title = ''Doc 2'' where id = %L', rs1),
    'no renaming a file', 'switched off');
  perform pg_temp.refused(A1, format('delete from team_resources where id = %L', rs1),
    'no deleting one', 'switched off');
  perform pg_temp.refused(A1, format('insert into storage.objects (bucket_id, name) values (''resources'', %L)', res_path || '.3'),
    'no uploading', 'bucket off');
  perform pg_temp.ok(A1, format('delete from storage.objects where bucket_id = ''resources'' and name = %L', res_path),
    '(A1 tries to delete the stored file)');
  perform pg_temp.eq((select count(*)::text from storage.objects where bucket_id = 'resources' and name = res_path), '1',
    'and it is still there');
  perform pg_temp.sees(A1, format('select 1 from team_resources where team_id = %L', tA), 2, 'A1 still reads the team''s files');
  perform pg_temp.ok(O, format('delete from team_resources where id = %L', rs2), 'the instructor still removes one');
  perform pg_temp.switch('team_files', true);
  perform pg_temp.ok(A1, format('update team_resources set title = ''Doc 2'' where id = %L', rs1), 'back on: A1 renames a file');
  perform pg_temp.ok(A1, format('delete from storage.objects where bucket_id = ''resources'' and name = %L', res_path),
    'and deletes the stored file');
  perform pg_temp.eq((select count(*)::text from storage.objects where bucket_id = 'resources' and name = res_path), '0',
    'which is gone');

  -- ---- Project grading and Live discussion grading: staff write, students never
  perform pg_temp.switch('projects', false);
  perform pg_temp.ok(O, format('update projects set title = ''Pitch day'' where id = %L', P), 'Project grading off: the instructor still edits a project');
  perform pg_temp.switch('projects', true);
  perform pg_temp.switch('live_discussion', false);
  perform pg_temp.ok(T, format('insert into tutorial_marks (activity_id, team_id, slot, accuracy, discussion) values (%L, %L, 1, 3, 4)', H, tA),
    'Live discussion grading off: a TF still marks the sheet');
  perform pg_temp.switch('live_discussion', true);

  -- ---- nobody signed in: the server and the SQL editor
  perform pg_temp.switch('team_files', false);
  insert into team_folders (team_id, name) values (tA::uuid, 'From the server');
  raise notice 'ok    with nobody signed in a write goes through, the bucket off';
  perform pg_temp.switch('team_files', true);
end $$;

-- ------------------------------------------- 6. every table, one by one
-- A row in every guarded table that the steps above didn't fill, written
-- with triggers off.
set session_replication_role = replica;
insert into activity_questions (id, activity_id, label)
  select '67000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'Q1'
   where not exists (select 1 from activity_questions);
insert into rubric_items (id, activity_id, row_index, description)
  select '68000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 0, 'Right'
   where not exists (select 1 from rubric_items);
insert into submission_marks (result_id, question_index, rubric_item_id)
  select '52000000-0000-4000-8000-000000000001', 0, (select id from rubric_items limit 1)
   where not exists (select 1 from submission_marks);
insert into submission_pages (result_id, question_id, page)
  select '52000000-0000-4000-8000-000000000001', (select id from activity_questions limit 1), 1
   where not exists (select 1 from submission_pages);
insert into hand_in_reopens (activity_id, student_id)
  select '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011'
   where not exists (select 1 from hand_in_reopens);
insert into feedback_images (result_id, path)
  select '52000000-0000-4000-8000-000000000001',
         '20000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001/52000000-0000-4000-8000-000000000001/f.png'
   where not exists (select 1 from feedback_images);
insert into tutorial_graders (activity_id, team_id, instructor)
  select '50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-00000000000a', true
   where not exists (select 1 from tutorial_graders);
insert into project_gradings (project_id, team_id, slot)
  select '63000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-00000000000a', 1
   where not exists (select 1 from project_gradings);
insert into project_scores (project_id, team_id, slot, category_id)
  select '63000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-00000000000a', 1, '64000000-0000-4000-8000-000000000001'
   where not exists (select 1 from project_scores);
insert into te_comments (activity_id, question_id, author_id, subject_id, body)
  select '50000000-0000-4000-8000-000000000004', '62000000-0000-4000-8000-000000000001',
         '10000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011', 'mine'
   where not exists (select 1 from te_comments);
insert into te_notes (activity_id, question_id, body)
  select '50000000-0000-4000-8000-000000000004', '62000000-0000-4000-8000-000000000002', 'A note'
   where not exists (select 1 from te_notes);
insert into te_submissions (activity_id, student_id)
  select '50000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000011'
   where not exists (select 1 from te_submissions);
insert into live_votes (question_id, activity_id, team_id, student_id, answer)
  select '60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003',
         '40000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-000000000021', 'A'
   where not exists (select 1 from live_votes);
insert into live_locks (question_id, activity_id, team_id, answer)
  select '60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-00000000000b', 'A'
   where not exists (select 1 from live_locks);
insert into live_attempts (question_id, activity_id, team_id, attempt, answer)
  select '60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-00000000000b', 1, 'A'
   where not exists (select 1 from live_attempts);
insert into live_leader_votes (activity_id, team_id, student_id, candidate_id)
  select '50000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-00000000000b',
         '10000000-0000-4000-8000-000000000021', '10000000-0000-4000-8000-000000000021'
   where not exists (select 1 from live_leader_votes);
insert into live_team_setup (activity_id, team_id)
  select '50000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-00000000000b'
   where not exists (select 1 from live_team_setup);
-- Tables later migrations guard (0071 on) are swept here too.
insert into work_drafts (activity_id, student_id, n, body)
  select '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 1, 'Draft'
   where not exists (select 1 from work_drafts);
insert into work_notes (activity_id, student_id, body)
  select '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'Note'
   where not exists (select 1 from work_notes);
insert into student_ai_messages (activity_id, student_id, role, body)
  select '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'student', 'Question'
   where not exists (select 1 from student_ai_messages);
insert into activities (id, course_id, title, type)
  select '50000000-0000-4000-8000-000000000009', '20000000-0000-4000-8000-000000000001', 'Q', 'quiz'
   where not exists (select 1 from activities where id = '50000000-0000-4000-8000-000000000009');
insert into quiz_settings (activity_id)
  select '50000000-0000-4000-8000-000000000009'
   where not exists (select 1 from quiz_settings);
insert into quiz_questions (id, activity_id, kind)
  select '79000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009', 'mc'
   where not exists (select 1 from quiz_questions);
insert into quiz_keys (question_id, activity_id, correct)
  select '79000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009', '{0}'
   where not exists (select 1 from quiz_keys);
insert into quiz_attempts (id, activity_id, student_id, n)
  select '79000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000011', 1
   where not exists (select 1 from quiz_attempts);
insert into quiz_answers (attempt_id, activity_id, question_id, answer)
  select '79000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000009', '79000000-0000-4000-8000-000000000001', 'A'
   where not exists (select 1 from quiz_answers);
set session_replication_role = origin;

do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  g record;
  row_ jsonb;
  place record;
  b text;
  col text;
  one text;
  got text;
  n int := 0;
begin
  for g in select * from guarded order by tbl loop
    execute format('select to_jsonb(x) from public.%I x limit 1', g.tbl) into row_;
    if row_ is null then
      raise exception 'FAIL  no row in % to try — give it one above', g.tbl;
    end if;
    select * into place from bucket_row_place(row_);
    if place.cid is distinct from '20000000-0000-4000-8000-000000000001'::uuid then
      raise exception 'FAIL  a row of % traced to class %, not C', g.tbl, place.cid;
    end if;
    -- The bucket to switch: the table's own, or for '' its row's activity's.
    b := coalesce(nullif(g.arg, ''), activity_bucket(place.aid));
    -- Everything b needs is on (0072's needs a bucket that starts off), so b
    -- is the only thing switched off below.
    perform pg_temp.switch(w.r, true)
       from (with recursive need(id) as (
               select r from buckets x, unnest(x.requires) r where x.id = b
               union
               select r from need n join buckets x on x.id = n.id, unnest(x.requires) r)
             select id as r from need) w;
    select a.attname into col from pg_attribute a
     where a.attrelid = ('public.' || g.tbl)::regclass and a.attnum > 0 and not a.attisdropped
     order by a.attnum limit 1;
    one := format('(select ctid from public.%I limit 1)', g.tbl);

    perform pg_temp.switch(b, false);
    got := pg_temp.past_rls(A1, format('update public.%I set %I = %I where ctid = %s', g.tbl, col, col, one));
    if got is null or got not like '%switched off%' then
      raise exception 'FAIL  % with % off: a student''s update % ', g.tbl, b, coalesce('failed otherwise: ' || got, 'went through');
    end if;
    got := pg_temp.past_rls(A1, format('delete from public.%I where ctid = %s', g.tbl, one));
    if got is null or got not like '%switched off%' then
      raise exception 'FAIL  % with % off: a student''s delete % ', g.tbl, b, coalesce('failed otherwise: ' || got, 'went through');
    end if;
    got := pg_temp.past_rls(O, format('update public.%I set %I = %I where ctid = %s', g.tbl, col, col, one));
    if got like '%switched off%' then
      raise exception 'FAIL  % with % off: the instructor was refused', g.tbl, b;
    end if;
    perform pg_temp.switch(b, true);
    got := pg_temp.past_rls(A1, format('update public.%I set %I = %I where ctid = %s', g.tbl, col, col, one));
    if got like '%switched off%' then
      raise exception 'FAIL  % with % back on: a student is still refused', g.tbl, b;
    end if;
    n := n + 1;
  end loop;
  raise notice 'ok    all % guarded tables: a student refused with only their bucket off, staff never, a student again once on', n;
end $$;

-- ------------------------------------------------------- 7. run it again
select pg_temp.switch('projects', false);
create temp table guarded_before on commit drop as select * from guarded;
\ir ../migrations/0070_bucket_enforcement.sql
do $$
begin
  perform pg_temp.eq((select string_agg(tbl || ':' || arg, ',' order by tbl) from guarded),
                     (select string_agg(tbl || ':' || arg, ',' order by tbl) from guarded_before),
    'the file run again: the same tables guarded, by the same buckets');
  perform pg_temp.eq((select count(*)::text from pg_trigger where tgname = 'trg_bucket_writes'),
                     (select count(*)::text from guarded_before), 'with no second trigger');
  perform pg_temp.eq((select array_to_string(activity_types, ',') from buckets where id = 'assignments'),
    'assignment,challenge,combo,skills,amplify', 'the kinds are as they were');
  perform pg_temp.eq((select enabled::text from course_buckets
                       where course_id = '20000000-0000-4000-8000-000000000001' and bucket_id = 'projects'), 'false',
    'and no switch moved');
end $$;

-- ------------------------------------------------------------ privileges
do $$
begin
  if has_function_privilege('authenticated', 'bucket_row_place(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'guard_bucket_write()', 'execute') then
    raise exception 'FAIL  the guard''s internals are callable';
  end if;
  if has_function_privilege('anon', 'bucket_writes_open(uuid, uuid, text)', 'execute')
     or has_function_privilege('anon', 'storage_writes_open(text, text)', 'execute')
     or has_function_privilege('anon', 'activity_bucket(uuid)', 'execute')
     or has_function_privilege('anon', 'is_class_staff(uuid)', 'execute') then
    raise exception 'FAIL  someone signed out can call the bucket checks';
  end if;
  raise notice 'ok    the guard''s internals are nobody''s, and nobody signed out asks';
end $$;

rollback;
