-- What 0071 promises: On-platform work keeps every draft and note a student
-- makes, lets only that student add to them, and shows them to that student
-- and their class's staff, nobody else.
--
--   npm run test:sql -- 0071
--
-- 1. The bucket needs Assignments and is off for every class, old or new,
--    until it is switched on.
-- 2. A student saves drafts, numbered from 1; the same text twice is kept
--    once. Notes are tagged with the draft they were written beside.
-- 3. Only through the functions, only their own, only on an assignment of
--    their class that is open to them. Nothing changes or deletes a draft or
--    a note, the class's instructor included.
-- 4. The student reads their own; the instructor and TFs the class's; other
--    students, other instructors and platform admins nothing.
-- 5. With the bucket off (or Assignments off) nothing can be added, and
--    everything is still there to read; back on, numbering carries on.
-- 6. Limits: 100,000 characters a draft, 2,000 drafts, 500 notes.
-- 7. Running the file again changes nothing.
--
-- LOCAL DATABASE ONLY. Everything runs in one transaction that is rolled
-- back, and each check runs as the `authenticated` role with that person's
-- JWT claims.

\set ON_ERROR_STOP 1
begin;

-- --------------------------------------------------------------- harness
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

/** Switch a bucket in class C, as the admin page would (0067 tests the RPC). */
create function pg_temp.switch(b text, turn_on boolean) returns void language plpgsql as $$
begin
  insert into course_buckets (course_id, bucket_id, enabled)
  values ('20000000-0000-4000-8000-000000000001', b, turn_on)
  on conflict (course_id, bucket_id) do update set enabled = excluded.enabled;
end $$;

-- -------------------------------------------------------------- 1. bucket
do $$
begin
  perform pg_temp.eq((select requires::text || ' ' || on_for_new_classes::text
                        from buckets where id = 'on_platform_work'), '{assignments} false',
    'On-platform work needs Assignments and is off for new classes');
  perform pg_temp.eq((select count(*)::text from course_buckets where bucket_id = 'on_platform_work'), '0',
    'no class had it switched on by the migration');
  perform pg_temp.eq((select string_agg(c.relname || ':' || convert_from(substring(t.tgargs from 1 for position('\x00'::bytea in t.tgargs) - 1), 'UTF8'), ',' order by c.relname)
                        from pg_trigger t join pg_class c on c.oid = t.tgrelid
                       where t.tgname = 'trg_bucket_writes' and c.relname in ('work_drafts', 'work_notes')),
    'work_drafts:on_platform_work,work_notes:on_platform_work', 'both tables have the bucket guard');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C, T is its TF, A1, A2 and A3 are its students. OD owns D, where Z is a
-- student. P is a platform admin and nothing else.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@work.test'),
  ('00000000-0000-4000-8000-000000000002', 't@work.test'),
  ('00000000-0000-4000-8000-000000000003', 'od@work.test'),
  ('00000000-0000-4000-8000-000000000004', 'p@work.test'),
  ('00000000-0000-4000-8000-000000000011', 'a1@work.test'),
  ('00000000-0000-4000-8000-000000000012', 'a2@work.test'),
  ('00000000-0000-4000-8000-000000000013', 'a3@work.test'),
  ('00000000-0000-4000-8000-000000000031', 'z@work.test');
insert into platform_admins (user_id) values ('00000000-0000-4000-8000-000000000004');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-000000000001', 'Class C', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'Class D', '00000000-0000-4000-8000-000000000003');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-000000000001', 'T', 't@work.test', '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'A1', 'a1@work.test', '00000000-0000-4000-8000-000000000011'),
  ('10000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'A2', 'a2@work.test', '00000000-0000-4000-8000-000000000012'),
  ('10000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000001', 'A3', 'a3@work.test', '00000000-0000-4000-8000-000000000013'),
  ('10000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-000000000002', 'Z', 'z@work.test', '00000000-0000-4000-8000-000000000031');

-- H: an assignment, open. F: one that opens tomorrow. L: live questions.
-- E: a peer evaluation. X: an assignment in class D.
insert into activities (id, course_id, title, type, opens_at) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'H', 'assignment', null),
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'F', 'assignment', now() + interval '1 day'),
  ('50000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'L', 'live', null),
  ('50000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'E', 'teameval', null),
  ('50000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'X', 'assignment', null);

do $$
begin
  perform pg_temp.eq((select count(*)::text from course_buckets
                       where bucket_id = 'on_platform_work'
                         and course_id = '20000000-0000-4000-8000-000000000001'), '0',
    'a class made now doesn''t get it either');
end $$;

-- ------------------------------------------------------ 5a. off to start
do $$
declare
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.refused(A1, format('select save_work_draft(%s, %L)', H, 'Before'),
    'off in class C: a student can''t save a draft', 'switched off');
  perform pg_temp.refused(A1, format('select add_work_note(%s, %L)', H, 'Idea'),
    'or add a note', 'switched off');
end $$;
select pg_temp.switch('on_platform_work', true);

-- ------------------------------------------------- 2. drafts and notes
do $$
declare
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.eq(pg_temp.val(A1, format('select save_work_draft(%s, %L)', H, 'First try')), '1',
    'a first draft is number 1');
  perform pg_temp.eq(pg_temp.val(A1, format('select save_work_draft(%s, %L)', H, 'First try')), '1',
    'the same text again is the same draft');
  perform pg_temp.eq(pg_temp.val(A1, format('select save_work_draft(%s, %L)', H, 'First try, better')), '2',
    'a change is the next draft');
  perform pg_temp.eq(pg_temp.val(A1, format('select (add_work_note(%s, %L, %L)).draft_n', H, '  Check units  ', 'blue')), '2',
    'a note is tagged with the draft it was written beside');
  perform pg_temp.eq((select body || '/' || color from work_notes), 'Check units/blue',
    'kept without the spaces round it, in its colour');
  perform pg_temp.eq(pg_temp.val(A2, format('select save_work_draft(%s, %L)', H, 'Mine')), '1',
    'another student''s drafts are numbered on their own');
  perform pg_temp.eq(pg_temp.val(A2, format('select (add_work_note(%s, %L)).color', H, 'Plain')), 'yellow',
    'a note is yellow unless chosen');
  perform pg_temp.eq((select string_agg(s.name || '#' || d.n || ':' || d.body, ', ' order by s.name, d.n)
                        from work_drafts d join students s on s.id = d.student_id),
    'A1#1:First try, A1#2:First try, better, A2#1:Mine', 'each draft is kept, against its student');
  perform pg_temp.eq(pg_temp.val(A1, format('select save_work_draft(%s, %L)', H, '')), '3',
    'clearing the answer is a draft too');
end $$;

-- ------------------------------------------------------------ 3. who writes
do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  T  uuid := '00000000-0000-4000-8000-000000000002';
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  Z  uuid := '00000000-0000-4000-8000-000000000031';
  P  uuid := '00000000-0000-4000-8000-000000000004';
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.refused(A1, format('select save_work_draft(%L, %L)', '50000000-0000-4000-8000-000000000002', 'x'),
    'not on an assignment that isn''t open yet', 'open to you');
  perform pg_temp.refused(A1, format('select save_work_draft(%L, %L)', '50000000-0000-4000-8000-000000000003', 'x'),
    'not on live questions', 'open to you');
  perform pg_temp.refused(A1, format('select add_work_note(%L, %L)', '50000000-0000-4000-8000-000000000004', 'x'),
    'not on a peer evaluation', 'open to you');
  perform pg_temp.refused(A1, format('select save_work_draft(%L, %L)', '50000000-0000-4000-8000-000000000005', 'x'),
    'not on another class''s assignment', 'open to you');
  perform pg_temp.refused(Z, format('select save_work_draft(%s, %L)', H, 'x'),
    'a student of another class can''t write on C''s', 'open to you');
  perform pg_temp.refused(O, format('select save_work_draft(%s, %L)', H, 'x'),
    'the instructor has no draft of their own to save', 'open to you');
  perform pg_temp.refused(P, format('select add_work_note(%s, %L)', H, 'x'),
    'nor has a platform admin', 'open to you');
  perform pg_temp.refused(A1, format('select save_work_draft(%L, %L)', '50000000-0000-4000-8000-0000000000ff', 'x'),
    'nor is there anything to save on an activity that doesn''t exist', 'open to you');
  perform pg_temp.refused(A1, format('select save_work_draft(%s, null)', H),
    'a draft needs its text', 'needs its text');

  perform pg_temp.refused(A1, format(
    'insert into work_drafts (activity_id, student_id, n, body) values (%s, %L, 9, %L)',
    H, '10000000-0000-4000-8000-000000000011', 'sneaked'),
    'not straight into the table', 'row-level security');
  perform pg_temp.refused(A1, format(
    'insert into work_notes (activity_id, student_id, body) values (%s, %L, %L)',
    H, '10000000-0000-4000-8000-000000000011', 'sneaked'),
    'notes neither', 'row-level security');

  -- Updates and deletes find no row they're allowed to touch.
  perform pg_temp.ok(A1, 'update work_drafts set body = ''changed''', 'a student''s update of a draft...');
  perform pg_temp.ok(A1, 'delete from work_notes', 'and delete of a note...');
  perform pg_temp.ok(O, 'delete from work_drafts', 'the instructor''s delete...');
  perform pg_temp.ok(T, 'update work_notes set body = ''changed''', 'and a TF''s update...');
  perform pg_temp.eq((select count(*)::text || ' ' || count(*) filter (where body = 'changed') from work_drafts), '4 0',
    '...change no draft');
  perform pg_temp.eq((select count(*)::text || ' ' || count(*) filter (where body = 'changed') from work_notes), '2 0',
    '...and no note');

  perform pg_temp.refused(A1, format('select add_work_note(%s, %L)', H, '   '),
    'a note needs something in it', 'work_notes_body_check');
  perform pg_temp.refused(A1, format('select add_work_note(%s, %L)', H, repeat('x', 501)),
    'and at most 500 characters', 'work_notes_body_check');
  perform pg_temp.refused(A1, format('select add_work_note(%s, %L, %L)', H, 'x', 'purple'),
    'in one of the four colours', 'work_notes_color_check');
  perform pg_temp.refused(A1, format('select save_work_draft(%s, %L)', H, repeat('x', 100001)),
    'a draft is at most 100,000 characters', 'work_drafts_body_check');
  perform pg_temp.eq(pg_temp.val(A1, format('select save_work_draft(%s, %L)', H, repeat('x', 100000))), '4',
    '100,000 is fine');
end $$;

-- ------------------------------------------------------------- 4. who reads
do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  T  uuid := '00000000-0000-4000-8000-000000000002';
  OD uuid := '00000000-0000-4000-8000-000000000003';
  P  uuid := '00000000-0000-4000-8000-000000000004';
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  Z  uuid := '00000000-0000-4000-8000-000000000031';
begin
  perform pg_temp.sees(A1, 'select * from work_drafts', 4, 'a student sees their own drafts');
  perform pg_temp.sees(A1, 'select * from work_notes', 1, 'and their own notes');
  perform pg_temp.sees(A2, 'select * from work_drafts', 1, 'another student only theirs');
  perform pg_temp.sees(A2, 'select * from work_notes', 1, 'notes the same');
  perform pg_temp.sees(O, 'select * from work_drafts', 5, 'the instructor sees the class''s');
  perform pg_temp.sees(T, 'select * from work_notes', 2, 'a TF too');
  perform pg_temp.sees(OD, 'select * from work_drafts', 0, 'another class''s instructor nothing');
  perform pg_temp.sees(Z, 'select * from work_notes', 0, 'another class''s student nothing');
  perform pg_temp.sees(P, 'select * from work_drafts union all select null, activity_id, student_id, null, body, created_at from work_notes', 0,
    'a platform admin nothing');
end $$;

-- ---------------------------------------------- 4b. the reading functions
do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  OD uuid := '00000000-0000-4000-8000-000000000003';
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  H  text := '''50000000-0000-4000-8000-000000000001''';
  S1 text := '''10000000-0000-4000-8000-000000000011''';
begin
  perform pg_temp.eq(pg_temp.val(A1, format('select string_agg(n || ''='' || words, '' '' order by n) from work_draft_list(%s, %s)', H, S1)),
    '1=2 2=3 3=0 4=1', 'a student''s draft list: each number with its words, no text');
  perform pg_temp.eq(pg_temp.val(O, format('select count(*) from work_draft_list(%s, %s)', H, S1)), '4',
    'the instructor gets the same list');
  perform pg_temp.eq(pg_temp.val(A2, format('select count(*) from work_draft_list(%s, %s)', H, S1)), '0',
    'another student gets nothing of it');
  perform pg_temp.eq(pg_temp.val(O, format(
      'select string_agg(s.name || '':'' || w.drafts || ''/'' || w.notes, '' '' order by s.name) from work_summary(%s) w join students s on s.id = w.student_id', H)),
    'A1:4/1 A2:1/1', 'the class summary: drafts and notes per student');
  perform pg_temp.eq(pg_temp.val('00000000-0000-4000-8000-000000000013', format('select (add_work_note(%s, %L)).draft_n', H, 'Only a note')), null,
    'a note before any draft is tagged with none');
  perform pg_temp.eq(pg_temp.val(O, format(
      'select string_agg(s.name || '':'' || w.drafts || ''/'' || w.notes, '' '' order by s.name) from work_summary(%s) w join students s on s.id = w.student_id', H)),
    'A1:4/1 A2:1/1 A3:0/1', 'a student with notes and no drafts is in the summary too');
  perform pg_temp.eq(pg_temp.val(A1, format('select string_agg(drafts || ''/'' || notes, '' '') from work_summary(%s)', H)), '4/1',
    'a student''s summary is only their own');
  perform pg_temp.eq(pg_temp.val(OD, format('select count(*) from work_summary(%s)', H)), '0',
    'another class''s instructor''s is empty');
end $$;

-- ------------------------------------------------------ 5. off, then on
select pg_temp.switch('on_platform_work', false);
do $$
declare
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  O  uuid := '00000000-0000-4000-8000-000000000001';
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.refused(A1, format('select save_work_draft(%s, %L)', H, 'While off'),
    'switched off: no new draft', 'switched off');
  perform pg_temp.refused(A1, format('select add_work_note(%s, %L)', H, 'While off'),
    'and no new note', 'switched off');
  perform pg_temp.sees(A1, 'select * from work_drafts', 4, 'the student still reads every draft');
  perform pg_temp.sees(O, 'select * from work_notes', 3, 'the instructor every note');
end $$;

select pg_temp.switch('on_platform_work', true);
select pg_temp.switch('assignments', false);
do $$
begin
  perform pg_temp.refused('00000000-0000-4000-8000-000000000011',
    'select save_work_draft(''50000000-0000-4000-8000-000000000001'', ''No assignments'')',
    'on, but with Assignments off: no new draft', 'switched off');
end $$;

select pg_temp.switch('assignments', true);
do $$
declare
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.eq(pg_temp.val(A1, format('select save_work_draft(%s, %L)', H, 'Back on')), '5',
    'both back on: the next draft carries on the numbering');
  perform pg_temp.eq(pg_temp.val(A1, format('select (add_work_note(%s, %L)).draft_n', H, 'Later idea')), '5',
    'and a note is tagged with it');
end $$;

-- ------------------------------------------------------------- 6. limits
-- A2 has 2,000 drafts and 500 notes, written as the server would.
insert into work_drafts (activity_id, student_id, n, body)
select '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012', g, 'v' || g
  from generate_series(2, 2000) g;
insert into work_notes (activity_id, student_id, body)
select '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012', 'n' || g
  from generate_series(2, 500) g;
do $$
declare
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.eq(pg_temp.val(A2, format('select save_work_draft(%s, %L)', H, 'v2000')), '2000',
    'at 2,000 drafts, the last one again is still that one');
  perform pg_temp.refused(A2, format('select save_work_draft(%s, %L)', H, 'one more'),
    'but a 2,001st is refused, saying so', '2,000 saved drafts');
  perform pg_temp.refused(A2, format('select add_work_note(%s, %L)', H, 'one more'),
    'a 501st note too', '500 notes');
end $$;

-- ---------------------------------------------------------- 7. run again
select pg_temp.switch('on_platform_work', false);
update buckets set on_for_new_classes = true where id = 'on_platform_work';
\ir ../migrations/0071_on_platform_work.sql
do $$
begin
  perform pg_temp.eq((select count(*)::text from pg_trigger t join pg_class c on c.oid = t.tgrelid
                       where t.tgname = 'trg_bucket_writes' and c.relname in ('work_drafts', 'work_notes')), '2',
    'the file run again: one guard on each table');
  perform pg_temp.eq((select count(*)::text from work_drafts), '2005', 'every draft still there');
  perform pg_temp.eq((select count(*)::text from work_notes), '503', 'every note still there');
  perform pg_temp.eq((select enabled::text from course_buckets
                       where course_id = '20000000-0000-4000-8000-000000000001' and bucket_id = 'on_platform_work'),
    'false', 'no switch moved');
  perform pg_temp.eq((select on_for_new_classes::text from buckets where id = 'on_platform_work'), 'true',
    'and a choice made since about new classes stands');
  perform pg_temp.eq((select count(*)::text from pg_policies where tablename in ('work_drafts', 'work_notes')), '4',
    'the same four read rules, and no others');
end $$;

-- ------------------------------------------------------------ privileges
do $$
begin
  if has_function_privilege('authenticated', 'work_student_id(uuid)', 'execute') then
    raise exception 'FAIL  students can call work_student_id directly';
  end if;
  if has_function_privilege('anon', 'save_work_draft(uuid, text)', 'execute')
     or has_function_privilege('anon', 'add_work_note(uuid, text, text)', 'execute')
     or has_function_privilege('anon', 'work_draft_list(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'work_summary(uuid)', 'execute') then
    raise exception 'FAIL  someone signed out can call the work functions';
  end if;
  if exists (select 1 from pg_policies where tablename in ('work_drafts', 'work_notes') and cmd <> 'SELECT') then
    raise exception 'FAIL  a rule other than reading on the work tables';
  end if;
  raise notice 'ok    only the two writing functions write, and only for signed-in people';
end $$;

rollback;
