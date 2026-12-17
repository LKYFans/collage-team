-- What 0068 promises: class rules, switched per class.
--
--   npm run test:sql -- 0068
--
-- 1. Every class that exists when it first runs gets every rule, on, so AP 50
--    works as before. Running it again keeps every switch and turns a rule
--    added since on nowhere. A class made later has none: the standard way.
-- 2. Only a platform admin switches a rule, through set_course_rule, and each
--    change is logged. The class reads its rules; nobody outside it does.
-- 3. The standard kind of activity exists, with who hands in stored on it.
-- 4. A class names its own two check-in scores, and only two.
-- 5. Hand-ins close at the deadline only where that rule is on: with it on a
--    late hand-in is refused, with it off it goes in.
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

/** A class's rules as "rule=on" pairs, in order. */
create function pg_temp.rules(cid uuid) returns text language sql as $$
  select coalesce(string_agg(rule_id || '=' || enabled::text, ',' order by rule_id), '')
    from course_rules where course_id = cid;
$$;

-- ------------------------------------------------------ 1. the backfill
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@rules.test');
drop table course_rules;
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000000a1', 'Old', '00000000-0000-4000-8000-000000000001');
\ir ../migrations/0068_class_rules.sql

do $$ begin
  perform pg_temp.eq(pg_temp.rules('20000000-0000-4000-8000-0000000000a1'),
    'ap50.activity_kinds=true,ap50.amplify_elsewhere=true,ap50.checkin_sheet=true,ap50.combo_one_pdf=true,ap50.combo_rubric=true,ap50.earlier_weeks_late=true,ap50.week_worth_30=true,common.handins_close=true',
    'a class that was there gets every rule, on');
end $$;

update course_rules set enabled = false
 where course_id = '20000000-0000-4000-8000-0000000000a1' and rule_id = 'ap50.week_worth_30';
insert into class_rules (id, rule_set, bucket_id) values ('common.later_rule', 'common', 'assignments');
\ir ../migrations/0068_class_rules.sql
do $$ begin
  perform pg_temp.eq((select enabled::text from course_rules
                       where course_id = '20000000-0000-4000-8000-0000000000a1' and rule_id = 'ap50.week_worth_30'),
    'false', 'running the file again keeps a rule that was turned off');
  perform pg_temp.eq((select count(*)::text from course_rules where rule_id = 'common.later_rule'),
    '0', 'and turns a rule added since on for no class');
end $$;

insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000000a2', 'New', '00000000-0000-4000-8000-000000000001');
do $$ begin
  perform pg_temp.eq(pg_temp.rules('20000000-0000-4000-8000-0000000000a2'), '',
    'a class made later has no rules: it works the standard way');
  perform pg_temp.eq(course_rule_on('20000000-0000-4000-8000-0000000000a2', 'common.handins_close')::text,
    'false', 'so its hand-ins don''t close');
  perform pg_temp.eq(course_rule_on('20000000-0000-4000-8000-0000000000a1', 'common.handins_close')::text,
    'true', 'while the old class''s do');
  perform pg_temp.eq(course_rule_on('20000000-0000-4000-8000-0000000000a1', 'no.such_rule')::text,
    'false', 'an unknown rule is off');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C (every rule on, made before) and N (none, made after). T is C's
-- TF, S its student, Z nobody, A a platform admin.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000002', 't@rules.test'),
  ('00000000-0000-4000-8000-000000000003', 's@rules.test'),
  ('00000000-0000-4000-8000-000000000004', 'sn@rules.test'),
  ('00000000-0000-4000-8000-0000000000ad', 'a@rules.test'),
  ('00000000-0000-4000-8000-000000000099', 'z@rules.test');
insert into platform_admins (user_id) values ('00000000-0000-4000-8000-0000000000ad');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-000000000001', 'C', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'N', '00000000-0000-4000-8000-000000000001');
insert into course_rules (course_id, rule_id)
  select '20000000-0000-4000-8000-000000000001', id from class_rules where id <> 'common.later_rule';
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-000000000001', 'T', 't@rules.test', '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'S', 's@rules.test', '00000000-0000-4000-8000-000000000003'),
  ('10000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 'SN', 'sn@rules.test', '00000000-0000-4000-8000-000000000004');

-- --------------------------------------------------------- 2. switching
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$select set_course_rule('20000000-0000-4000-8000-000000000001', 'ap50.week_worth_30', false)$q$,
  'the instructor can''t switch a rule', 'platform admin');
select pg_temp.refused('00000000-0000-4000-8000-000000000002',
  $q$select set_course_rule('20000000-0000-4000-8000-000000000001', 'ap50.week_worth_30', false)$q$,
  'nor a TF', 'platform admin');
select pg_temp.refused('00000000-0000-4000-8000-000000000003',
  $q$select set_course_rule('20000000-0000-4000-8000-000000000001', 'ap50.week_worth_30', false)$q$,
  'nor a student', 'platform admin');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_rule('20000000-0000-4000-8000-000000000001', 'ap50.week_worth_30', false)$q$,
  'a platform admin switches a rule off');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_rule('20000000-0000-4000-8000-000000000001', 'ap50.week_worth_30', false)$q$,
  'switching it off again is fine');
select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_rule('20000000-0000-4000-8000-000000000001', 'ap50.no_such', true)$q$,
  'an unknown rule can''t be switched', 'No class rule');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$insert into course_rules (course_id, rule_id) values ('20000000-0000-4000-8000-000000000002', 'ap50.week_worth_30')$q$,
  'nobody writes the rows directly');
do $$ begin
  perform pg_temp.eq(course_rule_on('20000000-0000-4000-8000-000000000001', 'ap50.week_worth_30')::text,
    'false', 'the rule is off in C');
  perform pg_temp.eq((select string_agg(kind || ':' || item_id || '=' || enabled, ', ' order by id) from class_changes
                       where course_id = '20000000-0000-4000-8000-000000000001'),
    'rule:ap50.week_worth_30=false', 'and the change is logged once, as a rule');
end $$;
select pg_temp.sees('00000000-0000-4000-8000-000000000002',
  $q$select 1 from course_rules where course_id = '20000000-0000-4000-8000-000000000001'$q$, 8,
  'the TF reads the class''s rules');
select pg_temp.sees('00000000-0000-4000-8000-000000000003',
  $q$select 1 from course_rules where course_id = '20000000-0000-4000-8000-000000000001'$q$, 8,
  'so does the student');
select pg_temp.sees('00000000-0000-4000-8000-000000000099',
  $q$select 1 from course_rules$q$, 0, 'someone outside reads none');
select pg_temp.sees('00000000-0000-4000-8000-000000000099',
  $q$select 1 from class_rules$q$, 9, 'anyone signed in reads the list of rules');
select pg_temp.refused('00000000-0000-4000-8000-000000000099',
  $q$set local role anon; select course_rule_on('20000000-0000-4000-8000-000000000001', 'common.handins_close')$q$,
  'someone not signed in can''t ask', 'permission denied');

-- ---------------------------------------------- 3. the standard kind
select pg_temp.ok('00000000-0000-4000-8000-000000000001',
  $q$insert into activities (id, course_id, title, type, scope)
     values ('50000000-0000-4000-8000-0000000000e1', '20000000-0000-4000-8000-000000000002', 'Essay', 'assignment', 'both')$q$,
  'the instructor makes an assignment handed in by each student and each team');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$insert into activities (course_id, title, type, scope)
     values ('20000000-0000-4000-8000-000000000002', 'Bad', 'assignment', 'everyone')$q$,
  'who hands in is one of three', 'check');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$insert into activities (course_id, title, type) values ('20000000-0000-4000-8000-000000000002', 'Bad', 'essay')$q$,
  'and the kinds are still a fixed list', 'check');

-- ------------------------------------------------ 4. check-in score names
select pg_temp.ok('00000000-0000-4000-8000-000000000001',
  $q$update courses set checkin_scores = array['Clarity', 'Teamwork'] where id = '20000000-0000-4000-8000-000000000002'$q$,
  'the instructor names the two check-in scores');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$update courses set checkin_scores = array['Only one'] where id = '20000000-0000-4000-8000-000000000002'$q$,
  'there are exactly two', 'check');
-- A TF who runs check-ins may set the live week and nothing else on the class.
update courses set tf_can_checkin = true where id = '20000000-0000-4000-8000-000000000001';
select pg_temp.refused('00000000-0000-4000-8000-000000000002',
  $q$update courses set checkin_scores = array['A', 'B'] where id = '20000000-0000-4000-8000-000000000001'$q$,
  'a TF who runs check-ins can''t rename the scores', 'live week');
update courses set tf_can_checkin = false where id = '20000000-0000-4000-8000-000000000001';

-- --------------------------------------------------- 5. late hand-ins
-- One activity in each class, due yesterday, each with an individual check-in.
insert into activities (id, course_id, title, type, due_at) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Late in C', 'combo', now() - interval '1 day'),
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'Late in N', 'assignment', now() - interval '1 day');
insert into check_ins (id, activity_id, label, kind) values
  ('51000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'Individual', 'indiv'),
  ('51000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 'Individual', 'indiv');

select pg_temp.refused('00000000-0000-4000-8000-000000000003',
  $q$insert into check_in_results (check_in_id, subject_type, student_id)
     values ('51000000-0000-4000-8000-000000000001', 'student', '10000000-0000-4000-8000-000000000003')$q$,
  'with hand-ins closing at the deadline, a late hand-in is refused', 'deadline');
select pg_temp.ok('00000000-0000-4000-8000-000000000004',
  $q$insert into check_in_results (check_in_id, subject_type, student_id)
     values ('51000000-0000-4000-8000-000000000002', 'student', '10000000-0000-4000-8000-000000000004')$q$,
  'without the rule, the same late hand-in goes in');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select set_course_rule('20000000-0000-4000-8000-000000000001', 'common.handins_close', false)$q$,
  '(the admin switches the deadline rule off in C)');
select pg_temp.ok('00000000-0000-4000-8000-000000000003',
  $q$insert into check_in_results (check_in_id, subject_type, student_id)
     values ('51000000-0000-4000-8000-000000000001', 'student', '10000000-0000-4000-8000-000000000003')$q$,
  'and then it goes in in C too');

rollback;
