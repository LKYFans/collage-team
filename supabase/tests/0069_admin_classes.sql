-- What 0069 promises: platform admins set up classes for instructors.
--
--   npm run test:sql -- 0069
--
-- 1. Only a platform admin creates a class. It comes with exactly the buckets
--    asked for and what they need, its class rules, week 1 and its join codes,
--    and every switch is in the change log.
-- 2. A class for someone with a confirmed account is theirs at once. One for
--    an address nobody has signed in with waits, and the first person to sign
--    in with that address, once confirmed, gets it. Nobody else can, and only
--    an admin can say who a class is for.
-- 3. The admin page reads class details only: no student names, and no wider
--    read on the class's own tables.
-- 4. Admins add and remove admins, never the last one.
-- 5. The AI helper's allow-list and switch live here, and my_ai_access()
--    answers for the signed-in account.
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

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

/** A class's buckets that are on, in order. */
create function pg_temp.on_buckets(cid uuid) returns text language sql as $$
  select coalesce(string_agg(bucket_id, ',' order by bucket_id) filter (where enabled), '')
    from course_buckets where course_id = cid;
$$;

-- ------------------------------------------------------------- fixtures
-- A is a platform admin. I has signed in (confirmed). N signs in later with
-- the address a class waits for, first unconfirmed. Z is anybody else.
-- T is a TF on I's existing class E, S a student in it.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000ad', 'a@admin.test', now()),
  ('00000000-0000-4000-8000-000000000001', 'i@admin.test', now()),
  ('00000000-0000-4000-8000-000000000009', 'z@admin.test', now()),
  ('00000000-0000-4000-8000-000000000002', 't@admin.test', now()),
  ('00000000-0000-4000-8000-000000000003', 's@admin.test', now()),
  ('00000000-0000-4000-8000-000000000005', 'x@cs.school.edu', now()),
  ('00000000-0000-4000-8000-000000000006', 'x@notschool.edu', now());
update profiles set full_name = 'Ida Instructor' where id = '00000000-0000-4000-8000-000000000001';
insert into platform_admins (user_id) values ('00000000-0000-4000-8000-0000000000ad');

insert into courses (id, name, code, owner_id, tf_can_checkin) values
  ('20000000-0000-4000-8000-0000000000e1', 'Existing', 'EX', '00000000-0000-4000-8000-000000000001', true);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000000e1', 'Tess TF', 't@admin.test', '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-0000000000e1',
   'Sam Student', 's@admin.test', '00000000-0000-4000-8000-000000000003');

-- ----------------------------------------------- 1. creating a class
select pg_temp.refused('00000000-0000-4000-8000-000000000009',
  $q$select admin_create_course('Mine', 'Fall', 'M1', 'z@admin.test', '{assignments}')$q$,
  'someone who isn''t an admin can''t create a class', 'Only a platform admin');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$select admin_create_course('Mine', 'Fall', 'M1', 'i@admin.test', '{assignments}')$q$,
  'nor can an instructor, for themselves', 'Only a platform admin');

select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_create_course('  ', 'Fall', 'M1', 'i@admin.test', '{assignments}')$q$,
  'a class needs a name', 'needs a name');
select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_create_course('Bio', 'Fall', 'B1', 'not an email', '{assignments}')$q$,
  'and an instructor email that looks like one', 'look right');
select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_create_course('Bio', 'Fall', 'B1', 'i@admin.test', '{assignments,nope}')$q$,
  'a bucket that doesn''t exist is refused', 'No bucket called nope');
select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_create_course('Bio', 'Fall', 'B1', 'i@admin.test', '{assignments}', '{no.rule}')$q$,
  'and so is a rule that doesn''t exist', 'No class rule called no.rule');

create temp table made (label text primary key, id uuid);
grant all on made to authenticated;
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$insert into made values ('bio',
       admin_create_course(' Biology 101 ', 'Spring 2027', 'BIO101', ' I@Admin.Test ',
                           '{projects,live_questions}', '{common.handins_close}'))$q$,
  'an admin creates a class for an instructor who has signed in');

do $$
declare cid uuid := (select id from made where label = 'bio');
begin
  perform pg_temp.eq((select owner_id::text from courses where id = cid),
    '00000000-0000-4000-8000-000000000001', 'it is theirs at once');
  perform pg_temp.eq((select name || ' | ' || term || ' | ' || code || ' | ' || coalesce(pending_owner_email, 'none')
                        from courses where id = cid),
    'Biology 101 | Spring 2027 | BIO101 | none', 'with its name, term and code, waiting for nobody');
  perform pg_temp.eq(pg_temp.on_buckets(cid), 'live_questions,projects,teams',
    'it has the buckets asked for and what they need (projects needs teams), no more');
  perform pg_temp.eq((select count(*)::text from course_buckets where course_id = cid),
    (select count(*)::text from buckets), 'and a switch for every bucket, the rest off');
  perform pg_temp.eq((select string_agg(rule_id || '=' || enabled::text, ',' order by rule_id)
                        from course_rules where course_id = cid),
    'common.handins_close=true', 'it has the class rules asked for');
  perform pg_temp.eq((select string_agg(kind || ':' || item_id, ',' order by kind, item_id)
                        from class_changes where course_id = cid and enabled
                         and changed_by = '00000000-0000-4000-8000-0000000000ad'),
    'bucket:live_questions,bucket:projects,bucket:teams,rule:common.handins_close',
    'each switch turned on is in the change log, by the admin');
  perform pg_temp.eq((select string_agg(week::text, ',') from course_weeks where course_id = cid),
    '1', 'it has week 1');
  perform pg_temp.eq((select string_agg(kind, ',' order by kind) from course_invites
                       where course_id = cid and revoked_at is null and length(code) >= 8),
    'student,tf', 'and a student code and a TF code');
end $$;

select pg_temp.sees('00000000-0000-4000-8000-000000000001',
  $q$select 1 from courses where code = 'BIO101'$q$, 1, 'the instructor sees their new class');

select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_create_course('Bio again', 'Spring 2027', 'BIO101', 'i@admin.test', '{assignments}')$q$,
  'the same instructor can''t have two classes with one code', 'already has a class with the code BIO101');

select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$insert into made values ('wait',
       admin_create_course('Chemistry', 'Spring 2027', 'CHEM', ' New@Admin.Test ', '{assignments}'))$q$,
  'an admin creates a class for an address nobody has signed in with');
do $$
declare cid uuid := (select id from made where label = 'wait');
begin
  perform pg_temp.eq((select coalesce(owner_id::text, 'nobody') || ' | ' || pending_owner_email
                        from courses where id = cid),
    'nobody | new@admin.test', 'it waits for that address, owned by nobody');
  perform pg_temp.eq(pg_temp.on_buckets(cid), 'assignments', 'with only the bucket asked for');
end $$;

-- ------------------------------------------------- 2. claiming a class
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000004', 'new@admin.test');

do $$ begin
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000004', 'select claim_my_classes()'),
    '0', 'signing in with the address, not yet confirmed, claims nothing');
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000009', 'select claim_my_classes()'),
    '0', 'someone else signing in claims nothing');
  perform pg_temp.eq((select coalesce(owner_id::text, 'nobody') from courses
                       where id = (select id from made where label = 'wait')),
    'nobody', 'so the class still waits');
end $$;

update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-000000000004';
do $$ begin
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000004', 'select claim_my_classes()'),
    '1', 'once the address is confirmed, signing in claims the class');
  perform pg_temp.eq((select owner_id::text || ' | ' || coalesce(pending_owner_email, 'none') from courses
                       where id = (select id from made where label = 'wait')),
    '00000000-0000-4000-8000-000000000004 | none', 'it is theirs and waits for nobody');
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000004', 'select claim_my_classes()'),
    '0', 'signing in again claims nothing more');
end $$;
select pg_temp.sees('00000000-0000-4000-8000-000000000004',
  $q$select 1 from courses where code = 'CHEM'$q$, 1, 'and they see it');

-- A class that has an owner is never claimed, even with an address on it
-- (no path in the app makes one; written here by hand, past the guards).
insert into courses (id, name, code, owner_id, pending_owner_email) values
  ('20000000-0000-4000-8000-0000000000f1', 'Owned', 'OWN', '00000000-0000-4000-8000-000000000001', 'z@admin.test');
do $$ begin
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000009', 'select claim_my_classes()'),
    '0', 'a class with an owner is never claimed, whatever address is on it');
  perform pg_temp.eq((select owner_id::text from courses where code = 'OWN'),
    '00000000-0000-4000-8000-000000000001', 'it stays its owner''s');
end $$;
delete from courses where code = 'OWN';

-- The course guard on its own, past RLS: only the address a class waits for
-- may take it.
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$insert into made values ('wait2',
       admin_create_course('Physics', 'Spring 2027', 'PHYS', 'later@admin.test', '{assignments}'))$q$,
  '(another class waits for an address)');
do $$
declare got text;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-8000-000000000009', 'role', 'authenticated')::text, true);
  begin
    update courses set owner_id = '00000000-0000-4000-8000-000000000009', pending_owner_email = null
     where code = 'PHYS';
    got := null;
  exception when others then
    got := sqlerrm;
  end;
  perform set_config('request.jwt.claims', '', true);
  perform pg_temp.eq(coalesce(got, 'allowed'), 'Check-in permission covers the live week, not the course settings',
    'the guard refuses anyone else taking a waiting class');
end $$;
select pg_temp.ok('00000000-0000-4000-8000-000000000004',
  $q$update courses set name = 'Chemistry 1' where code = 'CHEM'$q$, 'and can edit it like any owner');

select pg_temp.refused('00000000-0000-4000-8000-000000000009',
  $q$insert into courses (name, owner_id, pending_owner_email)
     values ('Trap', '00000000-0000-4000-8000-000000000009', 'i@admin.test')$q$,
  'someone making their own course can''t say it is for someone else', 'Only a platform admin can say who');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$update courses set pending_owner_email = 'z@admin.test' where code = 'EX'$q$,
  'nor can an owner, on their own class', 'Only a platform admin can say who');
select pg_temp.refused('00000000-0000-4000-8000-000000000002',
  $q$update courses set name = 'Mine now' where code = 'EX'$q$,
  'a TF still only moves the live week (the guard still holds)', 'live week');
select pg_temp.ok('00000000-0000-4000-8000-000000000002',
  $q$update courses set live_week = 2 where code = 'EX'$q$, 'and may move it');

-- -------------------------------------------- 3. what the admin page reads
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$select * from admin_classes()$q$, 'an instructor can''t list every class', 'Only a platform admin');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$select * from admin_class_staff('20000000-0000-4000-8000-0000000000e1')$q$,
  'nor read a class''s staff through the admin page', 'Only a platform admin');
select pg_temp.refused('00000000-0000-4000-8000-000000000001',
  $q$select * from admin_class_changes('20000000-0000-4000-8000-0000000000e1')$q$,
  'nor its change log', 'Only a platform admin');

select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select * from admin_classes()$q$, 4, 'the admin lists every class');
do $$
declare got text;
begin
  perform pg_temp.as_user('00000000-0000-4000-8000-0000000000ad');
  select name || ' | ' || instructor_email || ' | ' || coalesce(instructor_name, '-') || ' | '
         || waiting_for_instructor::text || ' | ' || students || ' | ' || tfs || ' | '
         || array_to_string(buckets, ',') || ' | ' || (student_code is not null)::text
    into got from admin_classes() where code = 'EX';
  perform pg_temp.as_admin();
  perform pg_temp.eq(got,
    'Existing | i@admin.test | Ida Instructor | false | 1 | 1 | ' || pg_temp.on_buckets('20000000-0000-4000-8000-0000000000e1') || ' | false',
    'a class shows its instructor, counts, buckets and student code');
end $$;

do $$ begin
  perform pg_temp.eq(pg_get_function_result('admin_classes()'::regprocedure),
    'TABLE(id uuid, name text, code text, term text, created_at timestamp with time zone, instructor_email text, instructor_name text, waiting_for_instructor boolean, students integer, tfs integer, buckets text[], rules text[], student_code text)',
    'admin_classes returns class details and counts, no student names (change this test only on purpose)');
  perform pg_temp.eq(pg_get_function_result('admin_class_staff(uuid)'::regprocedure),
    'TABLE(role text, name text, email text, signed_in boolean)', 'admin_class_staff returns staff only');
  perform pg_temp.eq(pg_get_function_result('admin_class_changes(uuid)'::regprocedure),
    'TABLE(changed_at timestamp with time zone, kind text, item_id text, enabled boolean, changed_by text)',
    'admin_class_changes returns the switches only');
end $$;

select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select * from admin_class_staff('20000000-0000-4000-8000-0000000000e1')$q$, 2,
  'the admin sees the class''s instructor and TF');
select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select * from admin_class_staff('20000000-0000-4000-8000-0000000000e1') where email = 's@admin.test'$q$, 0,
  'and not its students');
select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select * from admin_class_changes((select id from made where label = 'bio'))
     where changed_by = 'a@admin.test'$q$, 4,
  'the admin reads a class''s change log, with who made each change');
select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select * from students where course_id = '20000000-0000-4000-8000-0000000000e1'$q$, 0,
  'being an admin gives no read on a class''s students');
select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select * from courses where code = 'EX'$q$, 0, 'nor on the class itself');

-- ------------------------------------------------- 4. platform admins
select pg_temp.refused('00000000-0000-4000-8000-000000000009',
  $q$select admin_add_admin('z@admin.test')$q$, 'nobody makes themselves an admin', 'Only a platform admin');
select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_add_admin('nobody@admin.test')$q$,
  'an admin can''t add an address nobody has signed in with', 'Nobody has signed in');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_add_admin(' I@admin.test ')$q$, 'an admin adds an admin by email');
select pg_temp.sees('00000000-0000-4000-8000-000000000001',
  $q$select * from admin_list_admins()$q$, 2, 'who can then see both admins');
select pg_temp.sees('00000000-0000-4000-8000-000000000001',
  $q$select * from admin_classes()$q$, 4, 'and every class');
select pg_temp.ok('00000000-0000-4000-8000-000000000001',
  $q$select admin_remove_admin('00000000-0000-4000-8000-000000000001')$q$, 'an admin can step down');
select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_remove_admin('00000000-0000-4000-8000-0000000000ad')$q$,
  'but the last admin can''t', 'at least one admin');

-- --------------------------------------------------- 5. the AI helper
do $$ begin
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000009', 'select my_ai_access()'),
    'unlisted', 'someone not on the list is unlisted');
end $$;
select pg_temp.refused('00000000-0000-4000-8000-000000000009',
  $q$select admin_allow_ai('z@admin.test')$q$, 'nobody adds themselves to the list', 'Only a platform admin');
select pg_temp.refused('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_allow_ai('nope')$q$, 'an entry must be an address or a domain', 'Give an email address');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_allow_ai(' Z@Admin.Test ')$q$, 'an admin adds an address');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_allow_ai('@school.edu')$q$, 'and a whole domain');
do $$ begin
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000009', 'select my_ai_access()'),
    'listed', 'the address is listed');
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000005', 'select my_ai_access()'),
    'listed', 'so is anyone at the domain or under it');
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000006', 'select my_ai_access()'),
    'unlisted', 'but not a domain that only ends the same way');
end $$;
select pg_temp.sees('00000000-0000-4000-8000-000000000009',
  $q$select * from ai_allowed$q$, 0, 'someone listed can''t read the list');
select pg_temp.sees('00000000-0000-4000-8000-0000000000ad',
  $q$select * from ai_allowed$q$, 2, 'an admin can');

update auth.users set email_confirmed_at = null where id = '00000000-0000-4000-8000-000000000009';
do $$ begin
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000009', 'select my_ai_access()'),
    'unlisted', 'an address that isn''t confirmed counts for nothing');
end $$;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-4000-8000-000000000009';

select pg_temp.refused('00000000-0000-4000-8000-000000000009',
  $q$select admin_set_ai(false)$q$, 'nobody else switches the AI helper', 'Only a platform admin');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_set_ai(false)$q$, 'an admin switches it off for the platform');
do $$ begin
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000009', 'select my_ai_access()'),
    'off', 'then it is off, even for someone listed');
end $$;

\ir ../migrations/0069_admin_classes.sql
do $$ begin
  perform pg_temp.eq((select ai_enabled::text from platform_settings), 'false',
    'running the file again keeps the switch where the admin left it');
  perform pg_temp.eq((select count(*)::text from ai_allowed), '2', 'and keeps the list');
  perform pg_temp.eq((select owner_id::text from courses where code = 'CHEM'),
    '00000000-0000-4000-8000-000000000004', 'and every class''s owner');
end $$;

select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_set_ai(true)$q$, 'an admin switches it back on');
select pg_temp.ok('00000000-0000-4000-8000-0000000000ad',
  $q$select admin_disallow_ai('z@admin.test')$q$, 'and takes an address off the list');
do $$ begin
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000009', 'select my_ai_access()'),
    'unlisted', 'which is then unlisted again');
end $$;

-- ------------------------------------------------------------ who calls what
select pg_temp.refused('00000000-0000-4000-8000-000000000009',
  $q$select my_confirmed_email()$q$, 'nobody calls the email lookup directly', 'permission denied');
do $$ begin
  perform pg_temp.eq(has_function_privilege('anon', 'claim_my_classes()', 'execute')::text, 'false',
    'someone signed out can''t claim');
  perform pg_temp.eq(has_function_privilege('anon', 'admin_classes()', 'execute')::text, 'false',
    'or call the admin reads');
  perform pg_temp.eq(has_function_privilege('anon', 'my_ai_access()', 'execute')::text, 'false',
    'or ask about the AI helper');
end $$;

rollback;
