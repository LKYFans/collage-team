-- What 0064 promises: no bucket deletes another bucket's data.
--
--   npm run test:sql -- 0064
--
-- 1. The schema: every table belongs to the basics or to one bucket (the
--    "Its data" lines in docs/buckets.md; src/buckets/bucketMap.test.ts
--    checks the two lists agree). A foreign key may cascade a delete only
--    within one bucket, or from the basics into a bucket (deleting a class,
--    a student or an activity takes what hangs off it). Nothing cascades
--    from a bucket into another bucket or into the basics. A table that
--    isn't on the list fails the check, so a new table must be given a home.
-- 2. A team with anything recorded against it can't be deleted, and neither
--    can its set; a team with nothing can. Archiving keeps everything.
-- 3. Re-forming into a new set leaves every row that points at the old
--    teams as it was, in every table, counted from the schema.
-- 4. team_recorded_work counts each table, for staff of the class only.
-- 5. Deleting a whole class still works.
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

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

-- Rows in every table that points at teams (except team_members), for these
-- teams: what re-forming and archiving must leave alone. Read from the schema.
create function pg_temp.team_rows(team_ids uuid[]) returns jsonb language plpgsql as $$
declare r record; cnt bigint; out jsonb := '{}';
begin
  for r in
    select c.conrelid::regclass::text as tbl, a.attname::text as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = 'public.teams'::regclass
       and c.conrelid <> 'public.team_members'::regclass
     order by 1
  loop
    execute format('select count(*) from %s where %I = any($1)', r.tbl, r.col) into cnt using team_ids;
    out := out || jsonb_build_object(r.tbl, cnt);
  end loop;
  return out;
end $$;

-- ---------------------------------------------------- 1. the bucket map
-- Keep in step with the "Its data" lines in docs/buckets.md.
create temp table bucket_of (tbl text primary key, bucket text not null) on commit drop;
insert into bucket_of values
  -- the basics
  ('courses', 'basics'), ('profiles', 'basics'), ('students', 'basics'),
  ('course_invites', 'basics'), ('course_tfs', 'basics'), ('tf_invitation_declines', 'basics'),
  ('course_weeks', 'basics'), ('activities', 'basics'), ('check_ins', 'basics'),
  ('check_in_results', 'basics'), ('tutorial_absences', 'basics'),
  ('buckets', 'basics'), ('course_buckets', 'basics'), ('class_changes', 'basics'),
  ('platform_admins', 'basics'), ('class_rules', 'basics'), ('course_rules', 'basics'),
  ('platform_settings', 'basics'), ('ai_allowed', 'basics'),
  -- Assignments
  ('activity_questions', 'assignments'), ('rubric_items', 'assignments'),
  ('submission_marks', 'assignments'), ('submission_files', 'assignments'),
  ('submission_pages', 'assignments'), ('hand_in_reopens', 'assignments'),
  ('feedback_images', 'assignments'), ('recordings', 'assignments'),
  -- Teams
  ('team_sets', 'teams'), ('teams', 'teams'), ('team_members', 'teams'), ('activity_rosters', 'teams'),
  -- Live discussion grading
  ('tutorial_marks', 'live_discussion'), ('tutorial_graders', 'live_discussion'),
  -- Live questions
  ('live_state', 'live_questions'), ('live_questions', 'live_questions'), ('live_keys', 'live_questions'),
  ('live_responses', 'live_questions'), ('live_votes', 'live_questions'), ('live_locks', 'live_questions'),
  ('live_attempts', 'live_questions'), ('live_leader_votes', 'live_questions'),
  ('live_team_setup', 'live_questions'), ('live_explanations', 'live_questions'),
  -- Project grading
  ('projects', 'projects'), ('project_categories', 'projects'),
  ('project_gradings', 'projects'), ('project_scores', 'projects'),
  -- Peer evaluation
  ('te_settings', 'peer_evaluation'), ('te_categories', 'peer_evaluation'),
  ('te_questions', 'peer_evaluation'), ('te_ratings', 'peer_evaluation'),
  ('te_comments', 'peer_evaluation'), ('te_submissions', 'peer_evaluation'),
  ('te_notes', 'peer_evaluation'),
  -- Team files
  ('team_resources', 'team_files'), ('team_folders', 'team_files'),
  -- On-platform work
  ('work_drafts', 'on_platform_work'), ('work_notes', 'on_platform_work'),
  -- AI for students
  ('student_ai_messages', 'ai_for_students'),
  -- Formative checks
  ('quiz_settings', 'formative_checks'), ('quiz_questions', 'formative_checks'),
  ('quiz_keys', 'formative_checks'), ('quiz_attempts', 'formative_checks'),
  ('quiz_answers', 'formative_checks');

do $$
declare missing text; bad text;
begin
  -- Every table has a home. (local_applied_migrations is scripts/local-db.sh's.)
  select string_agg(t.tablename, ', ' order by t.tablename) into missing
    from pg_tables t
   where t.schemaname = 'public'
     and t.tablename <> 'local_applied_migrations'
     and not exists (select 1 from bucket_of b where b.tbl = t.tablename);
  if missing is not null then
    raise exception 'FAIL  tables with no bucket: % — add them to docs/buckets.md and to this file', missing;
  end if;
  raise notice 'ok    every table belongs to the basics or one bucket';

  -- No cascade out of a bucket into anything that isn't the same bucket.
  select string_agg(format('%s → %s (%s → %s)', p.tbl, ch.tbl, p.bucket, ch.bucket), '; ')
    into bad
    from pg_constraint c
    join bucket_of p  on p.tbl  = c.confrelid::regclass::text
    join bucket_of ch on ch.tbl = c.conrelid::regclass::text
   where c.contype = 'f' and c.connamespace = 'public'::regnamespace
     and c.confdeltype = 'c'
     and p.bucket <> ch.bucket
     and p.bucket <> 'basics';
  if bad is not null then
    raise exception 'FAIL  a delete in one bucket cascades into another: %', bad;
  end if;
  raise notice 'ok    no delete cascades from one bucket into another, or into the basics';

  -- The teams case in particular: only membership goes with a team.
  select string_agg(c.conrelid::regclass::text, ', ') into bad
    from pg_constraint c
   where c.contype = 'f' and c.confrelid = 'public.teams'::regclass
     and c.confdeltype = 'c' and c.conrelid <> 'public.team_members'::regclass;
  if bad is not null then
    raise exception 'FAIL  deleting a team still deletes rows in: %', bad;
  end if;
  raise notice 'ok    deleting a team cascades only to its membership';
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C (T is a TF). Q owns C2. S1 and S2 are students on C, Z nobody.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@safe.test'),
  ('00000000-0000-4000-8000-000000000002', 't@safe.test'),
  ('00000000-0000-4000-8000-000000000003', 'q@safe.test'),
  ('00000000-0000-4000-8000-000000000011', 's1@safe.test'),
  ('00000000-0000-4000-8000-000000000012', 's2@safe.test'),
  ('00000000-0000-4000-8000-000000000099', 'z@safe.test');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-000000000001', 'C', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'C2', '00000000-0000-4000-8000-000000000003');
insert into course_tfs (id, course_id, name, email, user_id) values
  ('21000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'T', 't@safe.test',
   '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'S1', 's1@safe.test',
   '00000000-0000-4000-8000-000000000011', 1),
  ('10000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'S2', 's2@safe.test',
   '00000000-0000-4000-8000-000000000012', 2);

-- One set: Team 1 (S1 and S2, with work recorded in every table that points
-- at teams) and Team 2 (empty, nothing recorded).
insert into team_sets (id, course_id, name, team_size) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'First half', 2);
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'Team 1', 0),
  ('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', 'Team 2', 1);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011'),
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012');
update courses set current_team_set_id = '30000000-0000-4000-8000-000000000001'
 where id = '20000000-0000-4000-8000-000000000001';

insert into activities (id, course_id, title) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Week 1');
insert into check_ins (id, activity_id, label, kind) values
  ('51000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'Team', 'team');
insert into live_questions (id, activity_id, kind, options) values
  ('52000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'mc', '["A","B"]');
insert into projects (id, course_id, title) values
  ('53000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Fair');

-- Team 1's recorded work, one row in each table that points at teams.
-- (The gradebook row as the instructor: its guard lets only a grader score.)
select pg_temp.ok('00000000-0000-4000-8000-000000000001', $q$
  insert into check_in_results (check_in_id, subject_type, team_id, status, score)
    values ('51000000-0000-4000-8000-000000000001', 'team', '40000000-0000-4000-8000-000000000001', 'scored', 3)
$q$, '(the instructor scores Team 1)');
-- (Grading the team froze its roster for the activity already, 0045.)
insert into activity_rosters (activity_id, team_id, student_id) values
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011')
  on conflict do nothing;
insert into tutorial_marks (activity_id, team_id, slot, accuracy) values
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 1, 4);
insert into tutorial_absences (activity_id, team_id, student_id) values
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012');
insert into tutorial_graders (activity_id, team_id, tf_id) values
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000001');
insert into team_folders (id, team_id, name) values
  ('54000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Whiteboards');
insert into team_resources (team_id, activity_id, title, path, folder_id) values
  ('40000000-0000-4000-8000-000000000001', null, 'Board',
   '20000000-0000-4000-8000-000000000001/50000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/board.jpg',
   '54000000-0000-4000-8000-000000000001');
insert into live_team_setup (activity_id, team_id, leader_id) values
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011');
insert into live_leader_votes (activity_id, team_id, student_id, candidate_id) values
  ('50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000011');
insert into live_votes (question_id, activity_id, team_id, student_id, answer) values
  ('52000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
   '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'A');
insert into live_attempts (question_id, activity_id, team_id, attempt, answer, correct) values
  ('52000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
   '40000000-0000-4000-8000-000000000001', 1, 'A', true);
insert into live_locks (question_id, activity_id, team_id, answer, correct) values
  ('52000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
   '40000000-0000-4000-8000-000000000001', 'A', true);
insert into project_gradings (project_id, team_id, slot, grader_name) values
  ('53000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 1, 'T');

-- ------------------------------------------------------------ the checks
do $$
declare
  o  uuid := '00000000-0000-4000-8000-000000000001';
  t  uuid := '00000000-0000-4000-8000-000000000002';
  q  uuid := '00000000-0000-4000-8000-000000000003';
  s1 uuid := '00000000-0000-4000-8000-000000000011';
  z  uuid := '00000000-0000-4000-8000-000000000099';
  t1 uuid := '40000000-0000-4000-8000-000000000001';
  t2 uuid := '40000000-0000-4000-8000-000000000002';
  set1 uuid := '30000000-0000-4000-8000-000000000001';
  set2 uuid := '30000000-0000-4000-8000-000000000002';
  before jsonb;
  tables int;
begin
  -- The fixtures reach every table, so the checks below cover them all.
  select count(*) into tables from pg_constraint c
   where c.contype = 'f' and c.confrelid = 'public.teams'::regclass
     and c.conrelid <> 'public.team_members'::regclass;
  perform pg_temp.eq((select count(*)::text from jsonb_each(pg_temp.team_rows(array[t1])) e
                       where e.value::int > 0), tables::text,
    'Team 1 has a row in every table that points at teams');
  before := pg_temp.team_rows(array[t1]);

  -- 4. Counting what's recorded.
  perform pg_temp.as_user(o);
  perform pg_temp.eq((select count(*)::text from team_recorded_work(array[t1])), tables::text,
    'the owner sees every table Team 1 has work in');
  perform pg_temp.eq((select count(*)::text from team_recorded_work(array[t2])), '0',
    'and nothing for Team 2');
  perform pg_temp.as_admin();
  perform pg_temp.as_user(t);
  perform pg_temp.eq((select coalesce(sum(n), 0)::text from team_recorded_work(array[t1, t2])),
    (select sum(value::int)::text from jsonb_each_text(before)), 'a TF on the class gets the same counts');
  perform pg_temp.as_admin();
  perform pg_temp.refused(s1, format('select * from team_recorded_work(array[%L]::uuid[])', t1),
    'a student can''t count them', 'aren''t on a class you teach');
  perform pg_temp.refused(q, format('select * from team_recorded_work(array[%L]::uuid[])', t1),
    'another class''s instructor can''t', 'aren''t on a class you teach');
  perform pg_temp.refused(z, format('select * from team_recorded_work(array[%L]::uuid[])', t1),
    'nor can anyone else', 'aren''t on a class you teach');
  if has_function_privilege('anon', 'team_recorded_work(uuid[])', 'execute') then
    raise exception 'FAIL  anon can call team_recorded_work';
  end if;
  raise notice 'ok    anon can''t call it';

  -- 2. Deleting.
  perform pg_temp.refused(o, format('delete from teams where id = %L', t1),
    'a team with recorded work can''t be deleted', 'foreign key');
  perform pg_temp.refused(o, format('delete from team_sets where id = %L', set1),
    'nor can its set', 'foreign key');
  perform pg_temp.eq(pg_temp.team_rows(array[t1])::text, before::text, 'and nothing of Team 1''s went');
  perform pg_temp.ok(o, format('delete from teams where id = %L', t2), 'a team with nothing recorded can be deleted');

  -- 3. Re-forming, as the Teams screen does it when the set has work: a new
  --    set, made current, with new teams. The old set and its teams stay.
  perform pg_temp.ok(o, format($q$
    insert into team_sets (id, course_id, name, team_size)
      values (%L, '20000000-0000-4000-8000-000000000001', 'First half 2', 1);
    insert into teams (id, team_set_id, name, position) values
      ('40000000-0000-4000-8000-000000000011', %L, 'Team 1', 0),
      ('40000000-0000-4000-8000-000000000012', %L, 'Team 2', 1);
    insert into team_members (team_id, student_id) values
      ('40000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011'),
      ('40000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000012');
    update courses set current_team_set_id = %L where id = '20000000-0000-4000-8000-000000000001';
  $q$, set2, set2, set2, set2), 'the owner re-forms into a new set and makes it current');
  perform pg_temp.eq(pg_temp.team_rows(array[t1])::text, before::text,
    'every row pointing at the old team is as it was');
  perform pg_temp.eq((select count(*)::text from team_members where team_id = t1), '2',
    'and the old team still has its members, for the weeks it was used');

  -- Archiving: out of the lists, members gone, work kept.
  perform pg_temp.ok(o, format($q$
    update teams set archived_at = now() where id = %L;
    delete from team_members where team_id = %L;
  $q$, t1, t1), 'the owner archives the old team');
  perform pg_temp.eq(pg_temp.team_rows(array[t1])::text, before::text, 'its work is all still there');
  perform pg_temp.ok(t, format('update teams set archived_at = null where id = %L', t1),
    '(a TF tries to unarchive it)');
  perform pg_temp.eq((select (archived_at is not null)::text from teams where id = t1), 'true',
    'only the owner archives or unarchives: it''s still archived');
end $$;

-- 5. Deleting the whole class still deletes everything in it.
do $$
begin
  delete from courses where id = '20000000-0000-4000-8000-000000000001';
  perform pg_temp.eq((select count(*)::text from team_sets where course_id = '20000000-0000-4000-8000-000000000001'),
    '0', 'deleting the class still works, and takes its team sets');
  perform pg_temp.eq(pg_temp.team_rows(array['40000000-0000-4000-8000-000000000001'::uuid])::text,
    (select jsonb_object_agg(k, 0)::text from jsonb_object_keys(
       pg_temp.team_rows(array['40000000-0000-4000-8000-000000000001'::uuid])) k),
    'and everything that pointed at its teams');
end $$;

\echo 'All team data safety checks passed.'
rollback;
