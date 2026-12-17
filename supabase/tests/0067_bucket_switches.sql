-- What 0067 promises: each class has a switch per bucket.
--
--   npm run test:sql -- 0067
--
-- 1. Every class that exists when it first runs gets every bucket that exists
--    today, on. Running it again turns nothing on and undoes no switch, even
--    after a new bucket exists.
-- 2. A class made later gets the buckets marked on for new classes, and no
--    others.
-- 3. bucket_on: on, and everything it needs is on. Teams off takes Project
--    grading with it; Teams back brings it back. A missing row is off, an
--    unknown bucket is off, and needs that go round in a circle don't hang.
-- 4. Only a platform admin switches, through set_course_bucket, and every
--    change is logged once. The instructor, a TF, a student and anyone else are
--    refused; nobody writes the rows directly; nobody makes themselves an admin.
-- 5. Everyone in the class reads its switches; nobody outside it does. The
--    change log is the instructor's and the admins'.
-- 6. Switching every bucket off and on again deletes and changes nothing else.
-- 7. Before deleting an activity or a student, the instructor can ask what
--    goes with it, table by table, including a bucket that is off. Nobody
--    else can ask.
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

/** A class's switches as "bucket=on" pairs, in order. */
create function pg_temp.switches(cid uuid) returns text language sql as $$
  select coalesce(string_agg(bucket_id || '=' || enabled::text, ',' order by bucket_id), '')
    from course_buckets where course_id = cid;
$$;

/** Row counts of every public table, except the switches themselves. */
create function pg_temp.counts() returns text language plpgsql as $$
declare t text; n bigint; out text := '';
begin
  for t in select tablename from pg_tables
            where schemaname = 'public'
              and tablename not in ('course_buckets', 'class_changes')
            order by tablename loop
    execute format('select count(*) from %I', t) into n;
    out := out || t || '=' || n || ' ';
  end loop;
  return out;
end $$;

-- ------------------------------------------------------ 1. the backfill
-- As if 0067 had never run: two classes, then the migration.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@buckets.test');
drop trigger courses_default_buckets on courses;
drop table course_buckets;
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000000a1', 'Old one', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-0000000000a2', 'Old two', '00000000-0000-4000-8000-000000000001');
\ir ../migrations/0067_bucket_switches.sql

do $$ begin
  perform pg_temp.eq(pg_temp.switches('20000000-0000-4000-8000-0000000000a1'),
    'assignments=true,instructor_ai=true,live_discussion=true,live_questions=true,peer_eval=true,projects=true,team_files=true,teams=true',
    'a class that was there gets every bucket, on');
  perform pg_temp.eq(pg_temp.switches('20000000-0000-4000-8000-0000000000a2'),
    pg_temp.switches('20000000-0000-4000-8000-0000000000a1'), 'and so does the other');
end $$;

-- A switch changes and a new bucket appears; running the file again keeps
-- the switch and turns the new bucket on nowhere.
update course_buckets set enabled = false
 where course_id = '20000000-0000-4000-8000-0000000000a1' and bucket_id = 'projects';
insert into buckets (id, requires, on_for_new_classes) values ('later_thing', '{}', false);
\ir ../migrations/0067_bucket_switches.sql
do $$ begin
  perform pg_temp.eq((select enabled::text from course_buckets
                       where course_id = '20000000-0000-4000-8000-0000000000a1' and bucket_id = 'projects'),
    'false', 'running the file again keeps a switch that was turned off');
  perform pg_temp.eq((select count(*)::text from course_buckets where bucket_id = 'later_thing'),
    '0', 'and turns a bucket added since on for no class');
  perform pg_temp.eq((select requires::text from buckets where id = 'live_discussion'),
    '{teams,assignments}', 'live discussion grading needs teams and assignments');
end $$;

-- ------------------------------------------------------- 2. new classes
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000000a3', 'New', '00000000-0000-4000-8000-000000000001');
do $$ begin
  perform pg_temp.eq(pg_temp.switches('20000000-0000-4000-8000-0000000000a3'),
    'assignments=true,instructor_ai=true,live_discussion=true,live_questions=true,peer_eval=true,projects=true,team_files=true,teams=true',
    'a new class gets the buckets marked on for new classes, and not the one that isn''t');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C, T is its TF, S its student. O2 owns D, with student S2. A is a
-- platform admin. Z is nobody.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000002', 't@buckets.test'),
  ('00000000-0000-4000-8000-000000000003', 's@buckets.test'),
  ('00000000-0000-4000-8000-000000000004', 'o2@buckets.test'),
  ('00000000-0000-4000-8000-000000000005', 's2@buckets.test'),
  ('00000000-0000-4000-8000-0000000000ad', 'a@buckets.test'),
  ('00000000-0000-4000-8000-000000000099', 'z@buckets.test');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-000000000001', 'C', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'D', '00000000-0000-4000-8000-000000000004');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-000000000001', 'T', 't@buckets.test', '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'S', 's@buckets.test', '00000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'S2', 's2@buckets.test', '00000000-0000-4000-8000-000000000005');
insert into platform_admins (user_id) values ('00000000-0000-4000-8000-0000000000ad');
-- Some work in C, so there is something to not delete.
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Teams');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'Team 1', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003');
insert into activities (id, course_id, title, type) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'L', 'live'),
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'A', 'challenge');

-- ------------------------------------------------------------ 3. bucket_on
do $$
declare c uuid := '20000000-0000-4000-8000-000000000001';
begin
  perform pg_temp.eq(bucket_on(c, 'projects')::text, 'true', 'project grading is on in C');
  update course_buckets set enabled = false where course_id = c and bucket_id = 'teams';
  perform pg_temp.eq(bucket_on(c, 'projects')::text, 'false', 'teams off takes project grading with it');
  perform pg_temp.eq(bucket_on(c, 'live_discussion')::text, 'false', 'and live discussion grading');
  perform pg_temp.eq(bucket_on(c, 'live_questions')::text, 'true', 'but not live questions, which doesn''t need teams');
  perform pg_temp.eq((select enabled::text from course_buckets where course_id = c and bucket_id = 'projects'),
    'true', 'project grading''s own switch is untouched');
  update course_buckets set enabled = true where course_id = c and bucket_id = 'teams';
  perform pg_temp.eq(bucket_on(c, 'projects')::text, 'true', 'teams back brings project grading back');
  update course_buckets set enabled = false where course_id = c and bucket_id = 'assignments';
  perform pg_temp.eq(bucket_on(c, 'live_discussion')::text, 'false', 'assignments off takes live discussion grading too');
  update course_buckets set enabled = true where course_id = c and bucket_id = 'assignments';
  delete from course_buckets where course_id = c and bucket_id = 'team_files';
  perform pg_temp.eq(bucket_on(c, 'team_files')::text, 'false', 'a missing row is off');
  insert into course_buckets (course_id, bucket_id) values (c, 'team_files');
  perform pg_temp.eq(bucket_on(c, 'no_such_bucket')::text, 'false', 'an unknown bucket is off');
  perform pg_temp.eq(bucket_on('20000000-0000-4000-8000-0000000000ff', 'teams')::text, 'false',
    'an unknown class has nothing on');
  -- Needs that go round in a circle: answered, not looped.
  insert into buckets (id, requires) values ('loop_a', '{loop_b}'), ('loop_b', '{loop_a}');
  insert into course_buckets (course_id, bucket_id) values (c, 'loop_a'), (c, 'loop_b');
  perform pg_temp.eq(bucket_on(c, 'loop_a')::text, 'true', 'needs that go round in a circle don''t hang');
  delete from course_buckets where bucket_id in ('loop_a', 'loop_b');
  delete from buckets where id in ('loop_a', 'loop_b');
end $$;

-- ------------------------------------------------------- 4. who switches
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'projects', false)$q$,
  'the instructor can''t switch a bucket', 'platform admin');
select pg_temp.refused('00000000-0000-4000-8000-000000000002',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'projects', false)$q$,
  'nor a TF', 'platform admin');
select pg_temp.refused('00000000-0000-4000-8000-000000000003',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'projects', false)$q$,
  'nor a student', 'platform admin');
select pg_temp.refused('00000000-0000-4000-8000-000000000099',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'projects', false)$q$,
  'nor someone outside the class', 'platform admin');

select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'projects', false)$q$,
  'a platform admin switches project grading off');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'projects', false)$q$,
  'switching it off again is fine');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'later_thing', true)$q$,
  'and turns a new bucket on for one class');
do $$ begin
  perform pg_temp.eq(bucket_on('20000000-0000-4000-8000-000000000001', 'projects')::text, 'false',
    'project grading is off in C');
  perform pg_temp.eq(bucket_on('20000000-0000-4000-8000-000000000001', 'later_thing')::text, 'true',
    'the new bucket is on in C');
  perform pg_temp.eq(bucket_on('20000000-0000-4000-8000-000000000002', 'later_thing')::text, 'false',
    'and nowhere else');
  perform pg_temp.eq((select string_agg(item_id || '=' || enabled || ' by ' || right(changed_by::text, 2), ', ' order by id)
                        from class_changes where course_id = '20000000-0000-4000-8000-000000000001'),
    'projects=false by ad, later_thing=true by ad', 'each change is logged once, with who made it');
  perform pg_temp.eq((select right(updated_by::text, 2) from course_buckets
                       where course_id = '20000000-0000-4000-8000-000000000001' and bucket_id = 'projects'),
    'ad', 'the switch says who set it');
end $$;

select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'no_such_bucket', true)$q$,
  'an unknown bucket can''t be switched', 'No bucket');
select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_bucket('20000000-0000-4000-8000-0000000000ff', 'teams', true)$q$,
  'nor a bucket in a class that doesn''t exist', 'No such class');

-- Nobody writes the rows directly, the instructor included.
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$insert into course_buckets (course_id, bucket_id) values ('20000000-0000-4000-8000-000000000001', 'later_thing')
     on conflict do nothing$q$,
  'the instructor can''t add a switch row');
select pg_temp.ok('00000000-0000-4000-8000-000000000001',
  $q$update course_buckets set enabled = true where course_id = '20000000-0000-4000-8000-000000000001'$q$,
  'the instructor''s update runs');
do $$ begin
  perform pg_temp.eq(bucket_on('20000000-0000-4000-8000-000000000001', 'projects')::text, 'false',
    'but changes nothing');
end $$;
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$delete from course_buckets where course_id = '20000000-0000-4000-8000-000000000001'$q$,
  'an admin''s direct delete runs');
do $$ begin
  perform pg_temp.eq((select count(*)::text from course_buckets where course_id = '20000000-0000-4000-8000-000000000001'),
    '9', 'but deletes nothing: switches change only through set_course_bucket');
end $$;
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$insert into class_changes (course_id, kind, item_id, enabled) values ('20000000-0000-4000-8000-000000000001', 'bucket', 'x', true)$q$,
  'nobody writes the change log by hand');
select pg_temp.refused('00000000-0000-4000-8000-000000000099',
  $q$insert into platform_admins (user_id) values ('00000000-0000-4000-8000-000000000099')$q$,
  'nobody makes themselves a platform admin');
do $$ begin
  perform pg_temp.as_user('00000000-0000-4000-8000-000000000001');
  perform pg_temp.eq(is_platform_admin()::text, 'false', 'the instructor isn''t a platform admin');
  perform pg_temp.as_user('00000000-0000-4000-8000-0000000000ad');
  perform pg_temp.eq(is_platform_admin()::text, 'true', 'the admin is');
  perform pg_temp.as_admin();
end $$;
select pg_temp.refused('00000000-0000-4000-8000-000000000099',
  $q$set local role anon; select bucket_on('20000000-0000-4000-8000-000000000001', 'teams')$q$,
  'someone not signed in can''t ask', 'permission denied');
select pg_temp.refused('00000000-0000-4000-8000-000000000099',
  $q$set local role anon; select set_course_bucket('20000000-0000-4000-8000-000000000001', 'teams', false)$q$,
  'nor switch', 'permission denied');

-- ----------------------------------------------------------- 5. who reads
select pg_temp.sees('00000000-0000-4000-8000-000000000001',
  $q$select 1 from course_buckets where course_id = '20000000-0000-4000-8000-000000000001'$q$, 9,
  'the instructor reads the class''s switches');
select pg_temp.sees('00000000-0000-4000-8000-000000000002',
  $q$select 1 from course_buckets where course_id = '20000000-0000-4000-8000-000000000001'$q$, 9,
  'so does the TF');
select pg_temp.sees('00000000-0000-4000-8000-000000000003',
  $q$select 1 from course_buckets where course_id = '20000000-0000-4000-8000-000000000001'$q$, 9,
  'and the student');
select pg_temp.sees('00000000-0000-4000-8000-000000000005',
  $q$select 1 from course_buckets where course_id = '20000000-0000-4000-8000-000000000001'$q$, 0,
  'a student in another class doesn''t');
select pg_temp.sees('00000000-0000-4000-8000-000000000099',
  $q$select 1 from course_buckets$q$, 0, 'nor does anyone outside');
select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select 1 from course_buckets where course_id = '20000000-0000-4000-8000-000000000002'$q$, 8,
  'a platform admin reads any class''s switches');
select pg_temp.sees('00000000-0000-4000-8000-000000000099',
  $q$select 1 from buckets where id = 'teams'$q$, 1, 'anyone signed in reads the list of buckets');
select pg_temp.sees('00000000-0000-4000-8000-000000000001',
  $q$select 1 from class_changes where course_id = '20000000-0000-4000-8000-000000000001'$q$, 2,
  'the instructor reads the class''s change log');
select pg_temp.sees('00000000-0000-4000-8000-000000000002',
  $q$select 1 from class_changes$q$, 0, 'a TF doesn''t');
select pg_temp.sees('00000000-0000-4000-8000-000000000003',
  $q$select 1 from class_changes$q$, 0, 'nor a student');
select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select 1 from class_changes where course_id = '20000000-0000-4000-8000-000000000001'$q$, 2,
  'a platform admin does');
select pg_temp.sees('00000000-0000-4000-8000-000000000001',
  $q$select 1 from platform_admins$q$, 0, 'the instructor can''t list the admins');

-- ------------------------------------------------- 6. off deletes nothing
create temp table before_counts as select pg_temp.counts() as c;
create temp table before_work as
  select (select string_agg(id::text, ',' order by id) from activities
           where course_id = '20000000-0000-4000-8000-000000000001') as acts,
         (select string_agg(student_id::text, ',') from team_members) as members;
do $$
declare b text;
begin
  perform pg_temp.as_user('00000000-0000-4000-8000-0000000000ad');
  for b in select id from buckets loop
    perform set_course_bucket('20000000-0000-4000-8000-000000000001', b, false);
  end loop;
  perform pg_temp.as_admin();
  perform pg_temp.eq((select count(*)::text from course_buckets
                       where course_id = '20000000-0000-4000-8000-000000000001' and enabled),
    '0', 'every bucket is off in C');
  perform pg_temp.eq((pg_temp.counts() = (select c from before_counts))::text, 'true',
    'and every table has the rows it had');
  perform pg_temp.as_user('00000000-0000-4000-8000-0000000000ad');
  for b in select id from buckets loop
    perform set_course_bucket('20000000-0000-4000-8000-000000000001', b, true);
  end loop;
  perform pg_temp.as_admin();
  perform pg_temp.eq((pg_temp.counts() = (select c from before_counts))::text, 'true',
    'switching them all back on changes nothing either');
  perform pg_temp.eq((select string_agg(id::text, ',' order by id) from activities
                       where course_id = '20000000-0000-4000-8000-000000000001'),
    (select acts from before_work), 'the same activities are there');
  perform pg_temp.eq((select string_agg(student_id::text, ',') from team_members),
    (select members from before_work), 'and the same team members');
end $$;

-- --------------------------------------- 7. what a delete takes with it
-- Activity L (live questions, which is off below) has a question and a
-- check-in with S's result on it. Deleting L, or S, takes those; the warning
-- counts them table by table.
insert into check_ins (id, activity_id, label, kind) values
  ('51000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'Individual', 'indiv');
select pg_temp.ok('00000000-0000-4000-8000-000000000001', $q$
  insert into check_in_results (id, check_in_id, subject_type, student_id, status, score) values
    ('52000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', 'student',
     '10000000-0000-4000-8000-000000000003', 'scored', 3)
$q$, '(the instructor grades S on L)');
insert into live_questions (id, activity_id, kind, options) values
  ('53000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'mc', '["A","B"]'),
  ('53000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000001', 'mc', '["A","B"]');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_bucket('20000000-0000-4000-8000-000000000001', 'live_questions', false)$q$,
  '(live questions switched off in C)');

create temp table under_activity (source text, n bigint);
create temp table under_student (source text, n bigint);
grant insert on under_activity, under_student to authenticated;
select pg_temp.ok('00000000-0000-4000-8000-000000000001',
  $q$insert into under_activity select * from recorded_under('activities', array['50000000-0000-4000-8000-000000000001']::uuid[])$q$,
  'the instructor asks what deleting L would take');
select pg_temp.ok('00000000-0000-4000-8000-000000000001',
  $q$insert into under_student select * from recorded_under('students', array['10000000-0000-4000-8000-000000000003']::uuid[])$q$,
  'and what removing S would take');
do $$ begin
  perform pg_temp.eq((select string_agg(source || '=' || n, ', ' order by source) from under_activity
                       where source in ('check_ins', 'check_in_results', 'live_questions', 'live_state')),
    'check_in_results=1, check_ins=1, live_questions=2, live_state=1',
    'every table under the activity, a bucket that is off included, and what hangs off its check-in');
  perform pg_temp.eq((select string_agg(source || '=' || n, ', ' order by source) from under_student
                       where source in ('check_in_results', 'team_members')),
    'check_in_results=1, team_members=1', 'every table under the student');
end $$;
-- The counts are what the delete really takes.
do $$
declare want text;
begin
  select string_agg(source || '=' || n, ', ' order by source) into want from under_activity;
  create temp table counts_before as
    select t.tablename::text as source,
           (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', t.tablename), false, true, '')))[1]::text::bigint as c
      from pg_tables t where t.schemaname = 'public';
  delete from activities where id = '50000000-0000-4000-8000-000000000001';
  perform pg_temp.eq((
    select string_agg(b.source || '=' || (b.c - a.c), ', ' order by b.source)
      from counts_before b
      join (select t.tablename::text as source,
                   (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', t.tablename), false, true, '')))[1]::text::bigint as c
              from pg_tables t where t.schemaname = 'public') a using (source)
     where b.c <> a.c and b.source <> 'activities'), want,
    'and match what deleting it actually removed');
end $$;

select pg_temp.refused('00000000-0000-4000-8000-000000000002',
  $q$select * from recorded_under('students', array['10000000-0000-4000-8000-000000000003']::uuid[])$q$,
  'a TF can''t ask', 'class you own');
select pg_temp.refused('00000000-0000-4000-8000-000000000004',
  $q$select * from recorded_under('students', array['10000000-0000-4000-8000-000000000003']::uuid[])$q$,
  'nor another class''s instructor', 'class you own');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$select * from recorded_under('courses', array['20000000-0000-4000-8000-000000000001']::uuid[])$q$,
  'only activities and students can be asked about', 'Only activities and students');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$select * from recorded_under_walk('students', array['10000000-0000-4000-8000-000000000003']::uuid[], 0)$q$,
  'the walk itself isn''t callable from the app', 'permission denied');

rollback;
