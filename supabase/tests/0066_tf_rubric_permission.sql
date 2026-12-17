-- What 0066 promises: rubric editing is set on each TF, not by an address.
--
--   npm run test:sql -- 0066
--
-- 1. Carried over: the TF rows the old rule let in get the new setting, found
--    by the row's address or by the linked account's, whatever its case, on
--    every class; nobody else does. Re-running the file keeps what an
--    instructor set since, and the function no longer reads an address.
-- 2. A TF writes rubric criteria and questions only with the setting on and
--    grading on for TFs, and only on that class.
-- 3. Only the instructor changes the setting: a TF can't turn it on for
--    themselves. Students and people outside the class can't write a rubric.
--
-- The old rule is rebuilt here naming a made-up address, the shape 0037 had.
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
    json_build_object('sub', uid::text, 'role', 'authenticated',
                      'email', (select email from auth.users where id = uid))::text, true);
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

-- What can_write_rubric says for this person on this class.
create function pg_temp.may(uid uuid, cid uuid) returns text language plpgsql as $$
declare got boolean;
begin
  perform pg_temp.as_user(uid);
  got := can_write_rubric(cid);
  perform pg_temp.as_admin();
  return got::text;
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C1 (TFs grade), C2 (TFs don't) and C3. N is the TF the old rule
-- named: on C1 under a different address but linked to N's account, and
-- invited to C2 under the named address in capitals, not yet signed in.
-- P is another TF on C1. S is a student on C1, Z nobody.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'o@rubric.test'),
  ('00000000-0000-4000-8000-000000000002', 'Named.TF@rubric.test'),
  ('00000000-0000-4000-8000-000000000003', 'p@rubric.test'),
  ('00000000-0000-4000-8000-000000000011', 's@rubric.test'),
  ('00000000-0000-4000-8000-000000000099', 'z@rubric.test');
insert into courses (id, name, owner_id, tf_can_grade) values
  ('20000000-0000-4000-8000-000000000001', 'C1', '00000000-0000-4000-8000-000000000001', true),
  ('20000000-0000-4000-8000-000000000002', 'C2', '00000000-0000-4000-8000-000000000001', false),
  ('20000000-0000-4000-8000-000000000003', 'C3', '00000000-0000-4000-8000-000000000001', true);
insert into students (id, course_id, name, email, user_id) values
  ('10000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'S', 's@rubric.test',
   '00000000-0000-4000-8000-000000000011');
insert into activities (id, course_id, title) values
  ('50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Essay 1'),
  ('50000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', 'Essay 3');

-- ------------------------------------------------- 1. the old rule, rebuilt
alter table course_tfs drop column can_edit_rubric;
create or replace function can_write_rubric(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select owns_course(cid)
      or (lower(coalesce(auth.jwt() ->> 'email', '')) = 'named.tf@rubric.test'
          and can_grade_course(cid));
$$;
insert into course_tfs (id, course_id, name, email, user_id) values
  ('21000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'N', 'n.other@rubric.test',
   '00000000-0000-4000-8000-000000000002'),
  ('21000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'N', 'NAMED.TF@rubric.test', null),
  ('21000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'P', 'p@rubric.test',
   '00000000-0000-4000-8000-000000000003');

do $$ begin
  perform pg_temp.eq(pg_temp.may('00000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001'),
    'true', '(before: the old rule lets N write C1''s rubric)');
  perform pg_temp.eq(pg_temp.may('00000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001'),
    'false', '(and not P)');
end $$;

\ir ../migrations/0066_tf_rubric_permission.sql

do $$ begin
  perform pg_temp.eq((select string_agg(name || '/' || course_id::text || '=' || can_edit_rubric::text, ', ' order by id)
                        from course_tfs),
    'N/20000000-0000-4000-8000-000000000001=true, N/20000000-0000-4000-8000-000000000002=true, P/20000000-0000-4000-8000-000000000001=false',
    'carried over to the named TF''s rows on every class, by linked account or by address, and to nobody else');
  perform pg_temp.eq((select (prosrc ilike '%email%')::text from pg_proc
                       where oid = 'public.can_write_rubric(uuid)'::regprocedure),
    'false', 'can_write_rubric no longer reads an address');
  perform pg_temp.eq(pg_temp.may('00000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001'),
    'true', 'N can still write C1''s rubric');
  perform pg_temp.eq(pg_temp.may('00000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001'),
    'false', 'P still can''t');
end $$;

-- The instructor changes them; running the file again leaves that alone.
update course_tfs set can_edit_rubric = not can_edit_rubric
 where id in ('21000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000003');
\ir ../migrations/0066_tf_rubric_permission.sql
do $$ begin
  perform pg_temp.eq((select string_agg(can_edit_rubric::text, ',' order by id) from course_tfs
                       where id in ('21000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000003')),
    'false,true', 'running the file again keeps what the instructor set');
end $$;
update course_tfs set can_edit_rubric = not can_edit_rubric
 where id in ('21000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000003');

-- ------------------------------------------------------------ the checks
do $$
declare
  O   uuid := '00000000-0000-4000-8000-000000000001';
  N   uuid := '00000000-0000-4000-8000-000000000002';
  P   uuid := '00000000-0000-4000-8000-000000000003';
  S   uuid := '00000000-0000-4000-8000-000000000011';
  Z   uuid := '00000000-0000-4000-8000-000000000099';
  c1  uuid := '20000000-0000-4000-8000-000000000001';
  c2  uuid := '20000000-0000-4000-8000-000000000002';
  c3  uuid := '20000000-0000-4000-8000-000000000003';
  A1  text := '''50000000-0000-4000-8000-000000000001''';
  A3  text := '''50000000-0000-4000-8000-000000000003''';
  PR  text := '''21000000-0000-4000-8000-000000000003''';
  pid uuid := '21000000-0000-4000-8000-000000000003';
  rub text := 'insert into rubric_items (activity_id, row_index, description) values (%s, %s, ''Cites a source'')';
  qn  text := 'insert into activity_questions (activity_id, label) values (%s, %s)';
begin
  -- 2. with the setting and grading on
  perform pg_temp.ok(N, format(rub, A1, 1), 'a TF with the setting writes a rubric row');
  perform pg_temp.ok(N, format(qn, A1, '''Q1'''), 'and a question');
  perform pg_temp.ok(N, 'update rubric_items set description = ''Cites two sources'' where activity_id = ' || A1, '(N edits it)');
  perform pg_temp.eq((select description from rubric_items where activity_id = '50000000-0000-4000-8000-000000000001'), 'Cites two sources', 'and edits a rubric row');

  -- 2. without it
  perform pg_temp.refused(P, format(rub, A1, 2), 'a TF without the setting can''t write a rubric row', 'row-level security');
  perform pg_temp.refused(P, format(qn, A1, '''Q2'''), 'or a question', 'row-level security');

  -- 3. only the instructor turns it on
  perform pg_temp.ok(P, 'update course_tfs set can_edit_rubric = true where id = ' || PR, '(P tries to turn it on for themselves)');
  perform pg_temp.eq((select can_edit_rubric::text from course_tfs where id = pid), 'false', 'a TF can''t turn it on for themselves');
  perform pg_temp.ok(O, 'update course_tfs set can_edit_rubric = true where id = ' || PR, 'the instructor turns it on for P');
  perform pg_temp.ok(P, format(rub, A1, 3), 'and P can write a rubric row');

  -- 2. grading stays a condition
  update courses set tf_can_grade = false where id = c1;
  perform pg_temp.eq(pg_temp.may(N, c1), 'false', 'with grading off for TFs, the setting alone isn''t enough');
  perform pg_temp.refused(N, format(rub, A1, 4), '(so N''s write is refused)', 'row-level security');
  update courses set tf_can_grade = true where id = c1;
  perform pg_temp.eq(pg_temp.may(N, c2), 'false', 'N''s row on C2 has it, but C2 doesn''t let TFs grade');

  -- 2. only on that class
  perform pg_temp.eq(pg_temp.may(N, c3), 'false', 'nor on a class they aren''t a TF on');
  perform pg_temp.refused(N, format(rub, A3, 1), '(so a write to C3 is refused)', 'row-level security');

  -- 3. everyone else
  perform pg_temp.eq(pg_temp.may(O, c1), 'true', 'the instructor always can');
  perform pg_temp.ok(O, format(rub, A3, 1), '(and does, on C3)');
  perform pg_temp.refused(S, format(rub, A1, 5), 'a student can''t', 'row-level security');
  perform pg_temp.refused(Z, format(rub, A1, 5), 'nor someone outside the class', 'row-level security');
end $$;

rollback;
