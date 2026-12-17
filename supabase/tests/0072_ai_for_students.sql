-- What 0072 promises: AI for students keeps every question a student asks
-- the tutor and every answer, lets only that student add to them, and shows
-- them to that student and their class's staff, nobody else.
--
--   npm run test:sql -- 0072
--
-- 1. The bucket needs On-platform work and is off for every class, old or
--    new, until it is switched on. Every assignment has the tutor on until
--    its instructor turns it off.
-- 2. A student's question is kept against the draft they were on, and what
--    comes back is what the tutor needs: the assignment, that draft, and the
--    last ten answered questions, oldest first. The answer is kept against
--    its question.
-- 3. Only through the functions, only their own, only on an assignment of
--    their class that is open to them, with the tutor on for it. One answer
--    per question, within ten minutes. Nothing changes or deletes a
--    question or an answer, the class's instructor included.
-- 4. The student reads their own; the instructor and TFs the class's; other
--    students, other instructors and platform admins nothing.
-- 5. With the bucket off (or On-platform work off) nothing can be asked,
--    and everything is still there to read.
-- 6. Limits: 2,000 characters a question, 8,000 an answer, 100 questions a
--    day per assignment.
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

/** Switch a bucket in class C, as the admin page would (0067 tests the RPC). */
create function pg_temp.switch(b text, turn_on boolean) returns void language plpgsql as $$
begin
  insert into course_buckets (course_id, bucket_id, enabled)
  values ('20000000-0000-4000-8000-000000000001', b, turn_on)
  on conflict (course_id, bucket_id) do update set enabled = excluded.enabled;
end $$;

/** Ask as uid on H and return the new question's id. */
create function pg_temp.ask(uid uuid, q text) returns uuid language plpgsql as $$
begin
  return (pg_temp.val(uid, format('select ask_student_ai(%L, %L)->>''id''',
                                   '50000000-0000-4000-8000-000000000001', q)))::uuid;
end $$;

-- -------------------------------------------------------------- 1. bucket
do $$
begin
  perform pg_temp.eq((select requires::text || ' ' || on_for_new_classes::text
                        from buckets where id = 'ai_for_students'), '{on_platform_work} false',
    'AI for students needs On-platform work and is off for new classes');
  perform pg_temp.eq((select count(*)::text from course_buckets where bucket_id = 'ai_for_students'), '0',
    'no class had it switched on by the migration');
  perform pg_temp.eq((select string_agg(c.relname || ':' || convert_from(substring(t.tgargs from 1 for position('\x00'::bytea in t.tgargs) - 1), 'UTF8'), ',')
                        from pg_trigger t join pg_class c on c.oid = t.tgrelid
                       where t.tgname = 'trg_bucket_writes' and c.relname = 'student_ai_messages'),
    'student_ai_messages:ai_for_students', 'the table has the bucket guard');
  perform pg_temp.eq((select column_default || ' ' || is_nullable from information_schema.columns
                       where table_name = 'activities' and column_name = 'student_ai'), 'true NO',
    'every assignment has the tutor on unless turned off');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C, T is its TF, A1, A2 and A3 are its students. OD owns D, where Z is a
-- student. P is a platform admin and nothing else.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@tutor.test'),
  ('00000000-0000-4000-8000-000000000002', 't@tutor.test'),
  ('00000000-0000-4000-8000-000000000003', 'od@tutor.test'),
  ('00000000-0000-4000-8000-000000000004', 'p@tutor.test'),
  ('00000000-0000-4000-8000-000000000011', 'a1@tutor.test'),
  ('00000000-0000-4000-8000-000000000012', 'a2@tutor.test'),
  ('00000000-0000-4000-8000-000000000013', 'a3@tutor.test'),
  ('00000000-0000-4000-8000-000000000031', 'z@tutor.test');
insert into platform_admins (user_id) values ('00000000-0000-4000-8000-000000000004');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-000000000001', 'Class C', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'Class D', '00000000-0000-4000-8000-000000000003');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-000000000001', 'T', 't@tutor.test', '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'A1', 'a1@tutor.test', '00000000-0000-4000-8000-000000000011'),
  ('10000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'A2', 'a2@tutor.test', '00000000-0000-4000-8000-000000000012'),
  ('10000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000001', 'A3', 'a3@tutor.test', '00000000-0000-4000-8000-000000000013'),
  ('10000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-000000000002', 'Z', 'z@tutor.test', '00000000-0000-4000-8000-000000000031');

-- H: an assignment, open. F: one that opens tomorrow. L: live questions.
-- E: a peer evaluation. X: an assignment in class D. N: an assignment with
-- the tutor turned off.
insert into activities (id, course_id, title, topic, source_text, type, opens_at) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'H', 'Forces', 'Explain the push.', 'assignment', null),
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'F', null, null, 'assignment', now() + interval '1 day'),
  ('50000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'L', null, null, 'live', null),
  ('50000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'E', null, null, 'teameval', null),
  ('50000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'X', null, null, 'assignment', null),
  ('50000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', 'N', null, null, 'assignment', null);
update activities set student_ai = false where id = '50000000-0000-4000-8000-000000000006';

-- ------------------------------------------------------ 5a. off to start
do $$
declare
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.refused(A1, format('select ask_student_ai(%s, %L)', H, 'Before'),
    'off in class C: a student can''t ask', 'switched off for this class');
end $$;
select pg_temp.switch('ai_for_students', true);
do $$
begin
  perform pg_temp.refused('00000000-0000-4000-8000-000000000011',
    'select ask_student_ai(''50000000-0000-4000-8000-000000000001'', ''Before'')',
    'on, but with On-platform work off: still can''t', 'switched off for this class');
end $$;
select pg_temp.switch('on_platform_work', true);

-- ----------------------------------------------- 2. asking and answering
do $$
declare
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  H  text := '''50000000-0000-4000-8000-000000000001''';
  q1 uuid;
  q2 uuid;
  got json;
begin
  got := pg_temp.val(A1, format('select ask_student_ai(%s, %L)', H, '  Where do I start?  '))::json;
  q1 := (got->>'id')::uuid;
  perform pg_temp.eq((got->>'created_at' is not null)::text, 'true', 'the question comes back with its time');
  perform pg_temp.eq(concat_ws('|', got->>'draft_n', got->>'title', got->>'topic', got->>'brief', got->>'draft', got->>'history'),
    'H|Forces|Explain the push.|[]', 'before any draft: no draft, the assignment, no history');
  perform pg_temp.eq((select body || '/' || role || '/' || coalesce(draft_n::text, '-') from student_ai_messages where id = q1),
    'Where do I start?/student/-', 'the question is kept without the spaces round it');
  perform pg_temp.eq(pg_temp.val(A1, format('select (answer_student_ai(%L, %L)).draft_n', q1, '  What do you know?  ')), null,
    'the answer is kept against the same draft as its question');
  perform pg_temp.eq((select body || '/' || role from student_ai_messages where question_id = q1),
    'What do you know?/tutor', 'and names its question');

  perform pg_temp.val(A1, format('select save_work_draft(%s, %L)', H, 'Mass times acceleration'));
  got := pg_temp.val(A1, format('select ask_student_ai(%s, %L)', H, 'Is this right?'))::json;
  q2 := (got->>'id')::uuid;
  perform pg_temp.eq(concat_ws('|', got->>'draft_n', got->>'draft', (got->'history')::text),
    '1|Mass times acceleration|[{"question" : "Where do I start?", "answer" : "What do you know?"}]',
    'after a draft: that draft, and the answered question before');
  perform pg_temp.eq(pg_temp.val(A1, format('select json_array_length(ask_student_ai(%s, %L)->''history'')', H, 'And now?')), '1',
    'a question with no answer yet isn''t history');
  -- One transaction here, so one created_at for all: ordered by role and draft.
  perform pg_temp.eq((select string_agg(role || coalesce(draft_n::text, '-'), ' ' order by role, draft_n nulls first) from student_ai_messages),
    'student- student1 student1 tutor-', 'each question and answer is kept against its draft');
end $$;

-- ------------------------------------------------------------ 3. who writes
do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  T  uuid := '00000000-0000-4000-8000-000000000002';
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  Z  uuid := '00000000-0000-4000-8000-000000000031';
  P  uuid := '00000000-0000-4000-8000-000000000004';
  H  text := '''50000000-0000-4000-8000-000000000001''';
  q  uuid;
  a  uuid;
begin
  perform pg_temp.refused(A1, format('select ask_student_ai(%L, %L)', '50000000-0000-4000-8000-000000000002', 'x'),
    'not on an assignment that isn''t open yet', 'open to you');
  perform pg_temp.refused(A1, format('select ask_student_ai(%L, %L)', '50000000-0000-4000-8000-000000000003', 'x'),
    'not on live questions', 'open to you');
  perform pg_temp.refused(A1, format('select ask_student_ai(%L, %L)', '50000000-0000-4000-8000-000000000004', 'x'),
    'not on a peer evaluation', 'open to you');
  perform pg_temp.refused(A1, format('select ask_student_ai(%L, %L)', '50000000-0000-4000-8000-000000000005', 'x'),
    'not on another class''s assignment', 'open to you');
  perform pg_temp.refused(A1, format('select ask_student_ai(%L, %L)', '50000000-0000-4000-8000-000000000006', 'x'),
    'not on an assignment the instructor turned the tutor off for', 'off for this assignment');
  perform pg_temp.refused(Z, format('select ask_student_ai(%s, %L)', H, 'x'),
    'a student of another class can''t ask on C''s', 'open to you');
  perform pg_temp.refused(O, format('select ask_student_ai(%s, %L)', H, 'x'),
    'the instructor has no work of their own here', 'open to you');
  perform pg_temp.refused(P, format('select ask_student_ai(%s, %L)', H, 'x'),
    'nor has a platform admin', 'open to you');
  perform pg_temp.refused(A1, format('select ask_student_ai(%s, %L)', H, '   '),
    'a question needs something in it', 'question first');
  perform pg_temp.refused(A1, format('select ask_student_ai(%s, null)', H),
    'not nothing either', 'question first');
  perform pg_temp.refused(A1, format('select ask_student_ai(%s, %L)', H, repeat('x', 2001)),
    'at most 2,000 characters', 'too long');

  q := (select id from student_ai_messages where body = 'Is this right?');
  perform pg_temp.refused(A2, format('select answer_student_ai(%L, %L)', q, 'Forged'),
    'another student can''t answer it', 'question of yours');
  perform pg_temp.refused(O, format('select answer_student_ai(%L, %L)', q, 'Forged'),
    'nor the instructor', 'question of yours');
  perform pg_temp.refused(A1, format('select answer_student_ai(%L, %L)', q, '   '),
    'an answer needs its text', 'needs its text');
  perform pg_temp.ok(A1, format('select answer_student_ai(%L, %L)', q, repeat('y', 9000)), 'a long answer is kept...');
  perform pg_temp.eq((select char_length(body) || '/' || draft_n from student_ai_messages where question_id = q), '8000/1',
    '...to its first 8,000 characters, against its question''s draft');
  perform pg_temp.refused(A1, format('select answer_student_ai(%L, %L)', q, 'Again'),
    'one answer per question', 'already has its answer');
  begin
    insert into student_ai_messages (activity_id, student_id, role, body, question_id)
    values ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'tutor', 'Second', q);
    raise exception 'FAIL  a second answer to one question went in past the functions';
  exception when unique_violation then
    raise notice 'ok    one answer per question, even written past the functions (two answers at once)';
  end;
  a := (select id from student_ai_messages where question_id = q);
  perform pg_temp.refused(A1, format('select answer_student_ai(%L, %L)', a, 'x'),
    'an answer can''t be answered', 'question of yours');
  q := (select id from student_ai_messages where body = 'And now?');
  update student_ai_messages set created_at = now() - interval '11 minutes' where id = q;
  perform pg_temp.refused(A1, format('select answer_student_ai(%L, %L)', q, 'Late'),
    'nor a question asked more than ten minutes ago', 'too long ago');

  perform pg_temp.refused(A1, format(
    'insert into student_ai_messages (activity_id, student_id, role, body) values (%s, %L, %L, %L)',
    H, '10000000-0000-4000-8000-000000000011', 'student', 'sneaked'),
    'not straight into the table', 'row-level security');
  perform pg_temp.ok(A1, 'update student_ai_messages set body = ''changed''', 'a student''s update...');
  perform pg_temp.ok(A1, 'delete from student_ai_messages', 'and delete...');
  perform pg_temp.ok(O, 'delete from student_ai_messages', 'the instructor''s delete...');
  perform pg_temp.ok(T, 'update student_ai_messages set body = ''changed''', 'and a TF''s update...');
  perform pg_temp.eq((select count(*)::text || ' ' || count(*) filter (where body = 'changed') from student_ai_messages), '5 0',
    '...change nothing');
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
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.ask(A2, 'Mine');
  perform pg_temp.sees(A1, 'select * from student_ai_messages', 5, 'a student sees their own conversation');
  perform pg_temp.sees(A2, 'select * from student_ai_messages', 1, 'another student only theirs');
  perform pg_temp.sees(O, 'select * from student_ai_messages', 6, 'the instructor sees the class''s');
  perform pg_temp.sees(T, 'select * from student_ai_messages', 6, 'a TF too');
  perform pg_temp.sees(OD, 'select * from student_ai_messages', 0, 'another class''s instructor nothing');
  perform pg_temp.sees(Z, 'select * from student_ai_messages', 0, 'another class''s student nothing');
  perform pg_temp.sees(P, 'select * from student_ai_messages', 0, 'a platform admin nothing');

  perform pg_temp.eq(pg_temp.val(O, format(
      'select string_agg(s.name || '':'' || w.questions, '' '' order by s.name) from student_ai_summary(%s) w join students s on s.id = w.student_id', H)),
    'A1:3 A2:1', 'the class summary counts questions, not answers');
  perform pg_temp.eq(pg_temp.val(A1, format('select string_agg(questions::text, '' '') from student_ai_summary(%s)', H)), '3',
    'a student''s summary is only their own');
  perform pg_temp.eq(pg_temp.val(OD, format('select count(*) from student_ai_summary(%s)', H)), '0',
    'another class''s instructor''s is empty');
end $$;

-- ------------------------------------------------------ 5. off, then on
do $$
declare
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  q  uuid := pg_temp.ask('00000000-0000-4000-8000-000000000011', 'Asked just before');
begin
  perform pg_temp.switch('ai_for_students', false);
  perform pg_temp.refused(A1, 'select ask_student_ai(''50000000-0000-4000-8000-000000000001'', ''While off'')',
    'switched off: no new question', 'switched off for this class');
  perform pg_temp.refused(A1, format('select answer_student_ai(%L, %L)', q, 'While off'),
    'and no answer to one asked just before', 'switched off');
  perform pg_temp.sees(A1, 'select * from student_ai_messages', 6, 'the student still reads every question and answer');
  perform pg_temp.sees('00000000-0000-4000-8000-000000000001', 'select * from student_ai_messages', 7, 'the instructor too');

  perform pg_temp.switch('ai_for_students', true);
  perform pg_temp.switch('on_platform_work', false);
  perform pg_temp.refused(A1, 'select ask_student_ai(''50000000-0000-4000-8000-000000000001'', ''No work'')',
    'on, but with On-platform work off: no new question', 'switched off for this class');
  perform pg_temp.switch('on_platform_work', true);
  perform pg_temp.ok(A1, format('select answer_student_ai(%L, %L)', q, 'Back'), 'both back on: the answer goes in');
end $$;

-- ------------------------------------------------------- 5b. the history
-- A3 has twelve answered questions, written as the server would.
insert into student_ai_messages (id, activity_id, student_id, role, body, created_at)
select ('70000000-0000-4000-8000-0000000000' || lpad(g::text, 2, '0'))::uuid,
       '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000013', 'student', 'q' || g,
       now() - interval '1 hour' + g * interval '1 minute'
  from generate_series(1, 12) g;
insert into student_ai_messages (activity_id, student_id, role, body, question_id, created_at)
select '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000013', 'tutor', 'a' || g,
       ('70000000-0000-4000-8000-0000000000' || lpad(g::text, 2, '0'))::uuid,
       now() - interval '1 hour' + g * interval '1 minute' + interval '5 seconds'
  from generate_series(1, 12) g;
do $$
declare got json;
begin
  got := pg_temp.val('00000000-0000-4000-8000-000000000013',
    'select ask_student_ai(''50000000-0000-4000-8000-000000000001'', ''Thirteenth'')')::json;
  perform pg_temp.eq((select string_agg(h->>'question' || '=' || (h->>'answer'), ' ') from json_array_elements(got->'history') h),
    'q3=a3 q4=a4 q5=a5 q6=a6 q7=a7 q8=a8 q9=a9 q10=a10 q11=a11 q12=a12',
    'the history is the last ten answered questions, oldest first');
end $$;

-- ------------------------------------------------------------- 6. limits
-- A2 has asked 100 questions today, written as the server would, and has an
-- answer (answers don't count).
insert into student_ai_messages (activity_id, student_id, role, body)
select '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012', 'student', 'n' || g
  from generate_series(2, 100) g;
insert into student_ai_messages (activity_id, student_id, role, body, question_id)
select activity_id, student_id, 'tutor', 'An answer', id from student_ai_messages where body = 'Mine';
do $$
declare
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  H  text := '''50000000-0000-4000-8000-000000000001''';
begin
  perform pg_temp.refused(A2, format('select ask_student_ai(%s, %L)', H, 'one more'),
    'a 101st question in a day is refused, saying so', '100 questions');
  update student_ai_messages set created_at = now() - interval '25 hours'
   where body in ('n2', 'n3') and student_id = '10000000-0000-4000-8000-000000000012';
  perform pg_temp.ok(A2, format('select ask_student_ai(%s, %L)', H, 'next day'), 'questions over a day old don''t count');
  perform pg_temp.ok(A2, format('select ask_student_ai(%s, %L)', H, repeat('x', 2000)), '2,000 characters is fine');
  perform pg_temp.refused(A2, format('select ask_student_ai(%s, %L)', H, 'and one more'),
    'and then the day is full again', '100 questions');
end $$;

-- ---------------------------------------------------------- 7. run again
select pg_temp.switch('ai_for_students', false);
update buckets set on_for_new_classes = true where id = 'ai_for_students';
\ir ../migrations/0072_ai_for_students.sql
do $$
begin
  perform pg_temp.eq((select count(*)::text from pg_trigger t join pg_class c on c.oid = t.tgrelid
                       where t.tgname = 'trg_bucket_writes' and c.relname = 'student_ai_messages'), '1',
    'the file run again: one guard on the table');
  perform pg_temp.eq((select count(*)::text from student_ai_messages), '135', 'every question and answer still there');
  perform pg_temp.eq((select enabled::text from course_buckets
                       where course_id = '20000000-0000-4000-8000-000000000001' and bucket_id = 'ai_for_students'),
    'false', 'no switch moved');
  perform pg_temp.eq((select on_for_new_classes::text from buckets where id = 'ai_for_students'), 'true',
    'and a choice made since about new classes stands');
  perform pg_temp.eq((select string_agg(title, ' ') from activities where not student_ai), 'N',
    'an assignment with the tutor off keeps it off');
  perform pg_temp.eq((select count(*)::text from pg_policies where tablename = 'student_ai_messages'), '2',
    'the same two read rules, and no others');
end $$;

-- ------------------------------------------------------------ privileges
do $$
begin
  if has_function_privilege('anon', 'ask_student_ai(uuid, text)', 'execute')
     or has_function_privilege('anon', 'answer_student_ai(uuid, text)', 'execute')
     or has_function_privilege('anon', 'student_ai_summary(uuid)', 'execute') then
    raise exception 'FAIL  someone signed out can call the tutor functions';
  end if;
  if exists (select 1 from pg_policies where tablename = 'student_ai_messages' and cmd <> 'SELECT') then
    raise exception 'FAIL  a rule other than reading on student_ai_messages';
  end if;
  raise notice 'ok    only the two writing functions write, and only for signed-in people';
end $$;

rollback;
