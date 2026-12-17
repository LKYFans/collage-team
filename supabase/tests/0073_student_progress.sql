-- What 0073 promises: Student progress adds a bucket that changes nothing
-- until it is switched on, and one read-only count of each student's drafts,
-- notes and questions to the tutor, which only people who could read those
-- rows anyway can see.
--
--   npm run test:sql -- 0073
--
-- 1. The bucket needs nothing and is off for every class, old or new.
-- 2. class_work_counts() counts, per assignment and student of the class
--    asked about: drafts, notes, and the student's own questions to the
--    tutor (not the tutor's answers). Nothing from another class.
-- 3. It reads as the caller: the instructor and TFs get the class, a student
--    their own rows, other students, other instructors and platform admins
--    nothing.
-- 4. Running the file again changes nothing.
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

-- -------------------------------------------------------------- 1. bucket
do $$
begin
  perform pg_temp.eq((select requires::text || ' ' || on_for_new_classes::text
                        from buckets where id = 'student_progress'), '{} false',
    'Student progress needs nothing and is off for new classes');
  perform pg_temp.eq((select count(*)::text from course_buckets where bucket_id = 'student_progress'), '0',
    'no class had it switched on by the migration');
  perform pg_temp.eq((select p.prosecdef::text || ' ' || p.provolatile::text from pg_proc p
                       where p.oid = 'class_work_counts(uuid)'::regprocedure), 'false s',
    'the count reads as the caller and changes nothing');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C, T is its TF, A1 and A2 are its students. OD owns D, where Z is a
-- student. P is a platform admin and nothing else.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@progress.test'),
  ('00000000-0000-4000-8000-000000000002', 't@progress.test'),
  ('00000000-0000-4000-8000-000000000003', 'od@progress.test'),
  ('00000000-0000-4000-8000-000000000004', 'p@progress.test'),
  ('00000000-0000-4000-8000-000000000011', 'a1@progress.test'),
  ('00000000-0000-4000-8000-000000000012', 'a2@progress.test'),
  ('00000000-0000-4000-8000-000000000031', 'z@progress.test');
insert into platform_admins (user_id) values ('00000000-0000-4000-8000-000000000004');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-000000000001', 'Class C', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'Class D', '00000000-0000-4000-8000-000000000003');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-000000000001', 'T', 't@progress.test', '00000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'A1', 'a1@progress.test', '00000000-0000-4000-8000-000000000011'),
  ('10000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'A2', 'a2@progress.test', '00000000-0000-4000-8000-000000000012'),
  ('10000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-000000000002', 'Z', 'z@progress.test', '00000000-0000-4000-8000-000000000031');

-- H and J: assignments in C. X: an assignment in D.
insert into activities (id, course_id, title, type) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'H', 'assignment'),
  ('50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'J', 'assignment'),
  ('50000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'X', 'assignment');

-- Written as the server would. A1 on H: 3 drafts, 2 notes, 2 questions, one
-- answered. A1 on J: a note. A2 on H: a draft and a question. Z on X: a draft
-- and a note.
insert into work_drafts (activity_id, student_id, n, body) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 1, 'one'),
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 2, 'two'),
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 3, 'three'),
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012', 1, 'one'),
  ('50000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000031', 1, 'one');
insert into work_notes (activity_id, student_id, body) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'idea'),
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'another'),
  ('50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000011', 'on J'),
  ('50000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000031', 'on X');
insert into student_ai_messages (id, activity_id, student_id, role, body) values
  ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'student', 'Where do I start?'),
  ('60000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'student', 'And then?'),
  ('60000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000012', 'student', 'Help?');
insert into student_ai_messages (activity_id, student_id, role, body, question_id) values
  ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000011', 'tutor', 'What do you know?',
   '60000000-0000-4000-8000-000000000001');

/** class_work_counts(cid) as uid, one "activity student drafts/notes/questions" per row. */
create function pg_temp.counts(uid uuid, cid text) returns text language plpgsql as $$
begin
  return pg_temp.val(uid, format(
    'select coalesce(string_agg(a.title || '' '' || s.name || '' '' || c.drafts || ''/'' || c.notes || ''/'' || c.questions,
                                '', '' order by a.title, s.name), ''none'')
       from class_work_counts(%L) c
       join activities a on a.id = c.activity_id
       join students s on s.id = c.student_id', cid));
end $$;

-- ------------------------------------------------------- 2. the counts
do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  OD uuid := '00000000-0000-4000-8000-000000000003';
  C  text := '20000000-0000-4000-8000-000000000001';
  D  text := '20000000-0000-4000-8000-000000000002';
begin
  perform pg_temp.eq(pg_temp.counts(O, C), 'H A1 3/2/2, H A2 1/0/1, J A1 0/1/0',
    'the instructor: drafts, notes and questions per assignment and student, not the tutor''s answers');
  perform pg_temp.eq(pg_temp.counts(OD, D), 'X Z 1/1/0', 'class D''s instructor: class D''s');
  perform pg_temp.eq((select count(*)::text from class_work_counts(C::uuid) c
                       where c.activity_id = '50000000-0000-4000-8000-000000000005'), '0',
    'nothing from another class, even for someone who can read everything');
  perform pg_temp.eq((select count(*)::text from class_work_counts(gen_random_uuid())), '0',
    'a class that doesn''t exist: nothing');
end $$;

-- ------------------------------------------------------------- 3. who reads
do $$
declare
  O  uuid := '00000000-0000-4000-8000-000000000001';
  T  uuid := '00000000-0000-4000-8000-000000000002';
  OD uuid := '00000000-0000-4000-8000-000000000003';
  P  uuid := '00000000-0000-4000-8000-000000000004';
  A1 uuid := '00000000-0000-4000-8000-000000000011';
  A2 uuid := '00000000-0000-4000-8000-000000000012';
  Z  uuid := '00000000-0000-4000-8000-000000000031';
  C  text := '20000000-0000-4000-8000-000000000001';
begin
  perform pg_temp.eq(pg_temp.counts(T, C), 'H A1 3/2/2, H A2 1/0/1, J A1 0/1/0', 'the TF: the same as the instructor');
  perform pg_temp.eq(pg_temp.counts(A1, C), 'H A1 3/2/2, J A1 0/1/0', 'a student: their own, nobody else''s');
  perform pg_temp.eq(pg_temp.counts(A2, C), 'H A2 1/0/1', 'the other student: theirs');
  perform pg_temp.eq(pg_temp.counts(Z, C), 'none', 'a student of another class: nothing');
  perform pg_temp.eq(pg_temp.counts(OD, C), 'none', 'another class''s instructor: nothing');
  perform pg_temp.eq(pg_temp.counts(P, C), 'none', 'a platform admin: nothing');
end $$;

-- ---------------------------------------------- switching it changes nothing
-- The counts come from the other buckets' rows, which stay readable when
-- they are off. Switching this one only shows or hides the page.
select pg_temp.switch('student_progress', true);
select pg_temp.switch('on_platform_work', false);
do $$
begin
  perform pg_temp.eq(pg_temp.counts('00000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
    'H A1 3/2/2, H A2 1/0/1, J A1 0/1/0', 'with On-platform work off: the same counts');
end $$;

-- ---------------------------------------------------------- 4. run again
update buckets set on_for_new_classes = true where id = 'student_progress';
\ir ../migrations/0073_student_progress.sql
do $$
begin
  perform pg_temp.eq((select count(*)::text from buckets where id = 'student_progress'), '1', 'the file run again: one bucket');
  perform pg_temp.eq((select on_for_new_classes::text from buckets where id = 'student_progress'), 'true',
    'and a choice made since about new classes stands');
  perform pg_temp.eq((select enabled::text from course_buckets
                       where course_id = '20000000-0000-4000-8000-000000000001' and bucket_id = 'student_progress'),
    'true', 'no switch moved');
  perform pg_temp.eq(pg_temp.counts('00000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
    'H A1 3/2/2, H A2 1/0/1, J A1 0/1/0', 'the same counts');
end $$;

-- ------------------------------------------------------------ privileges
do $$
begin
  if has_function_privilege('anon', 'class_work_counts(uuid)', 'execute') then
    raise exception 'FAIL  someone signed out can call class_work_counts';
  end if;
  if not has_function_privilege('authenticated', 'class_work_counts(uuid)', 'execute') then
    raise exception 'FAIL  people signed in can''t call class_work_counts';
  end if;
  raise notice 'ok    only people signed in can count';
end $$;

rollback;
