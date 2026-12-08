-- What 0064 promises the teaching team: the course's owner and its TFs read
-- every team's trail on the course (chats, messages, uploads, sources, marks);
-- an instructor of another course, and anyone on no course, read none of it;
-- a student reads only their own team's; staff can't write what students
-- recorded, and can't redact. A message its author redacted reaches staff
-- as a row with no text, never what it said.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0064_staff_reads.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0064. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims. Counted as A5 by
-- `npm run eval:trace` (docs/trace/EVALS.md, "Database checks").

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

/** A scalar query's answer, as this person. */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform pg_temp.as_user(uid);
  execute q into r;
  perform pg_temp.as_admin();
  return r;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C1 and has T as a TF. X owns C2 and teaches nothing on C1. On C1:
-- S1 and S2 on Team 1, S3 on Team 2. Z is on no course.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000064a1', 'o@trace.test'),
  ('00000000-0000-4000-8000-0000000064a2', 't@trace.test'),
  ('00000000-0000-4000-8000-0000000064a3', 'x@trace.test'),
  ('00000000-0000-4000-8000-0000000064a5', 's1@trace.test'),
  ('00000000-0000-4000-8000-0000000064a6', 's2@trace.test'),
  ('00000000-0000-4000-8000-0000000064a7', 's3@trace.test'),
  ('00000000-0000-4000-8000-0000000064a9', 'z@trace.test');

insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000064c1', 'C1', '00000000-0000-4000-8000-0000000064a1'),
  ('20000000-0000-4000-8000-0000000064c2', 'C2', '00000000-0000-4000-8000-0000000064a3');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000064c1', 'T', 't@trace.test', '00000000-0000-4000-8000-0000000064a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000064b1', '20000000-0000-4000-8000-0000000064c1', 'S1', 's1@trace.test',
   '00000000-0000-4000-8000-0000000064a5', 1),
  ('10000000-0000-4000-8000-0000000064b2', '20000000-0000-4000-8000-0000000064c1', 'S2', 's2@trace.test',
   '00000000-0000-4000-8000-0000000064a6', 2),
  ('10000000-0000-4000-8000-0000000064b3', '20000000-0000-4000-8000-0000000064c1', 'S3', 's3@trace.test',
   '00000000-0000-4000-8000-0000000064a7', 3);
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000064d1', '20000000-0000-4000-8000-0000000064c1', 'Now');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000064e1', '30000000-0000-4000-8000-0000000064d1', 'Team 1', 0),
  ('40000000-0000-4000-8000-0000000064e2', '30000000-0000-4000-8000-0000000064d1', 'Team 2', 1);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000064e1', '10000000-0000-4000-8000-0000000064b1'),
  ('40000000-0000-4000-8000-0000000064e1', '10000000-0000-4000-8000-0000000064b2'),
  ('40000000-0000-4000-8000-0000000064e2', '10000000-0000-4000-8000-0000000064b3');
update courses set current_team_set_id = '30000000-0000-4000-8000-0000000064d1'
 where id = '20000000-0000-4000-8000-0000000064c1';

-- Each team's trail, as the capture path would have written it.
insert into progress_terms (course_id, week1_starts_on) values ('20000000-0000-4000-8000-0000000064c1', '2026-11-02');
insert into progress_milestones (id, course_id, title, due_at) values
  ('50000000-0000-4000-8000-0000000064f1', '20000000-0000-4000-8000-0000000064c1', 'Claim registered', '2026-11-20 17:00+00');
insert into progress_projects (team_id, title) values
  ('40000000-0000-4000-8000-0000000064e1', 'Zendesk: seats or resolutions?'),
  ('40000000-0000-4000-8000-0000000064e2', 'Klarna: build or buy?');
insert into progress_marks (milestone_id, team_id, done_at, claim) values
  ('50000000-0000-4000-8000-0000000064f1', '40000000-0000-4000-8000-0000000064e1', '2026-11-19 12:00+00',
   'Price AI-resolved tickets per resolution.');
insert into progress_sources (id, team_id, title, added_by) values
  ('60000000-0000-4000-8000-0000000064a1', '40000000-0000-4000-8000-0000000064e1', 'Digital economics',
   '10000000-0000-4000-8000-0000000064b1'),
  ('60000000-0000-4000-8000-0000000064a2', '40000000-0000-4000-8000-0000000064e2', 'Generative AI at work',
   '10000000-0000-4000-8000-0000000064b3');
insert into progress_chats (id, team_id, student_id, title, started_at) values
  ('70000000-0000-4000-8000-0000000064c1', '40000000-0000-4000-8000-0000000064e1',
   '10000000-0000-4000-8000-0000000064b1', 'Framing the decision', '2026-11-10 10:00+00'),
  ('70000000-0000-4000-8000-0000000064c2', '40000000-0000-4000-8000-0000000064e2',
   '10000000-0000-4000-8000-0000000064b3', 'Build or buy', '2026-11-11 10:00+00');
insert into progress_uploads (id, chat_id, captured_at, via) values
  ('80000000-0000-4000-8000-0000000064d1', '70000000-0000-4000-8000-0000000064c1', '2026-11-10 11:00+00', 'extension'),
  ('80000000-0000-4000-8000-0000000064d2', '70000000-0000-4000-8000-0000000064c2', '2026-11-11 11:00+00', 'export');
insert into progress_messages (id, chat_id, upload_id, position, role, sent_at, body) values
  ('90000000-0000-4000-8000-0000000064e1', '70000000-0000-4000-8000-0000000064c1',
   '80000000-0000-4000-8000-0000000064d1', 0, 'student', '2026-11-10 10:00+00', 'SENTINEL-STAFF-REDACTED words S1 takes back'),
  ('90000000-0000-4000-8000-0000000064e2', '70000000-0000-4000-8000-0000000064c1',
   '80000000-0000-4000-8000-0000000064d1', 1, 'claude', '2026-11-10 10:01+00', 'A reply that stays.'),
  ('90000000-0000-4000-8000-0000000064e3', '70000000-0000-4000-8000-0000000064c2',
   '80000000-0000-4000-8000-0000000064d2', 0, 'student', '2026-11-11 10:00+00', 'Team 2 words.');
insert into progress_chat_sources (chat_id, source_id) values
  ('70000000-0000-4000-8000-0000000064c1', '60000000-0000-4000-8000-0000000064a1');

-- ------------------------------------------------------------ the checks
do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000064a1';
  t   uuid := '00000000-0000-4000-8000-0000000064a2';
  x   uuid := '00000000-0000-4000-8000-0000000064a3';
  s1  uuid := '00000000-0000-4000-8000-0000000064a5';
  s2  uuid := '00000000-0000-4000-8000-0000000064a6';
  s3  uuid := '00000000-0000-4000-8000-0000000064a7';
  z   uuid := '00000000-0000-4000-8000-0000000064a9';
  c1  text := '20000000-0000-4000-8000-0000000064c1';
  e1  text := '40000000-0000-4000-8000-0000000064e1';
  e2  text := '40000000-0000-4000-8000-0000000064e2';
  ch1 text := '70000000-0000-4000-8000-0000000064c1';
  msg text := '90000000-0000-4000-8000-0000000064e1';
  -- Every table that holds a team's trail, with how many rows the whole course has.
  trail constant text[] := array[
    'progress_chats:2', 'progress_messages:3', 'progress_uploads:2', 'progress_sources:2',
    'progress_chat_sources:1', 'progress_marks:1', 'progress_projects:2', 'progress_milestones:1', 'progress_terms:1'];
  tbl text;
  n   int;
  who record;
begin
  -- Who counts as staff on C1.
  perform pg_temp.eq(pg_temp.val(o, format('select progress_staff(%L)', c1)), 'true', 'the owner is staff on the course');
  perform pg_temp.eq(pg_temp.val(t, format('select progress_staff(%L)', c1)), 'true', 'a TF is staff on the course');
  perform pg_temp.eq(pg_temp.val(x, format('select progress_staff(%L)', c1)), 'false', 'another course''s instructor is not');
  perform pg_temp.eq(pg_temp.val(s1, format('select progress_staff(%L)', c1)), 'false', 'nor is a student');

  -- The owner and the TF read every team's trail; outsiders read none of it.
  foreach tbl in array trail loop
    n := split_part(tbl, ':', 2)::int;
    tbl := split_part(tbl, ':', 1);
    perform pg_temp.sees(o, format('select 1 from %I', tbl), n, format('the owner reads every team''s %s', tbl));
    perform pg_temp.sees(t, format('select 1 from %I', tbl), n, format('a TF reads every team''s %s', tbl));
    perform pg_temp.sees(x, format('select 1 from %I', tbl), 0, format('another course''s instructor reads no %s', tbl));
    perform pg_temp.sees(z, format('select 1 from %I', tbl), 0, format('somebody on no course reads no %s', tbl));
  end loop;

  -- A student reads their own team's trail only.
  perform pg_temp.sees(s3, 'select 1 from progress_chats', 1, 'a Team 2 student lists only Team 2''s chat');
  perform pg_temp.sees(s3, format('select 1 from progress_messages where chat_id = %L', ch1), 0,
    'and reads none of Team 1''s messages');
  perform pg_temp.sees(s2, format('select 1 from progress_messages where chat_id = %L', ch1), 2,
    'a teammate reads the whole of a Team 1 chat');

  -- Staff can't write anything a student recorded.
  for who in select * from (values (o, 'the owner'), (t, 'a TF')) v(uid, name) loop
    perform pg_temp.refused(who.uid, format($q$insert into progress_chats (team_id, student_id, title, started_at)
      values (%L, '10000000-0000-4000-8000-0000000064b1', 'Planted', now())$q$, e1),
      format('%s can''t add a chat to a team', who.name), 'permission denied');
    perform pg_temp.refused(who.uid, format('update progress_messages set body = %L where id = %L', 'Edited', msg),
      format('%s can''t edit a message', who.name), 'permission denied');
    perform pg_temp.refused(who.uid, format('delete from progress_messages where chat_id = %L', ch1),
      format('%s can''t delete messages', who.name), 'permission denied');
    perform pg_temp.refused(who.uid, format('delete from progress_chats where id = %L', ch1),
      format('%s can''t delete a chat', who.name), 'permission denied');
    perform pg_temp.refused(who.uid, format($q$insert into progress_sources (team_id, title) values (%L, 'Planted')$q$, e1),
      format('%s can''t add a source to a team', who.name), 'permission denied');
    perform pg_temp.refused(who.uid, format('update progress_uploads set via = %L where chat_id = %L', 'export', ch1),
      format('%s can''t change how a chat arrived', who.name), 'permission denied');
    perform pg_temp.refused(who.uid, format('delete from progress_chat_sources where chat_id = %L', ch1),
      format('%s can''t unlink a chat''s sources', who.name), 'permission denied');
    perform pg_temp.refused(who.uid, format('select redact_progress_message(%L)', msg),
      format('%s can''t redact a student''s message', who.name), 'Only the person whose chat it is');
  end loop;

  -- The course side is the owner's alone: a TF or another instructor writes none of it.
  perform pg_temp.refused(t, format($q$insert into progress_milestones (course_id, title, due_at) values (%L, 'Planted', now())$q$, c1),
    'a TF can''t add a milestone', 'row-level security');
  perform pg_temp.refused(x, format($q$insert into progress_milestones (course_id, title, due_at) values (%L, 'Planted', now())$q$, c1),
    'another course''s instructor can''t add one either', 'row-level security');
  perform pg_temp.ok(t, format('update progress_marks set claim = %L where team_id = %L', 'Rewritten', e1),
    '(a TF tries to rewrite a team''s claim)');
  perform pg_temp.eq((select claim from progress_marks where team_id = e1::uuid), 'Price AI-resolved tickets per resolution.',
    'and the claim is unchanged');
  perform pg_temp.ok(x, format('delete from progress_marks where team_id = %L', e1), '(another instructor tries to delete it)');
  perform pg_temp.eq((select count(*)::text from progress_marks where team_id = e1::uuid), '1', 'and it is still there');

  -- A teammate can't redact in someone else's chat; its author can.
  perform pg_temp.refused(s2, format('select redact_progress_message(%L)', msg), 'a teammate can''t redact it',
    'Only the person whose chat it is');
  perform pg_temp.ok(s1, format('select redact_progress_message(%L)', msg), '(its author redacts it)');

  -- After that, staff see that the message was there and was redacted, and nothing it said.
  for who in select * from (values (o, 'the owner'), (t, 'a TF')) v(uid, name) loop
    perform pg_temp.sees(who.uid, format('select 1 from progress_messages where chat_id = %L', ch1), 2,
      format('%s still sees both messages in the chat', who.name));
    perform pg_temp.sees(who.uid, format('select 1 from progress_messages where id = %L and body is null and redacted_at is not null', msg), 1,
      format('%s sees the redacted one as redacted, with no text', who.name));
    perform pg_temp.sees(who.uid, $q$select 1 from progress_messages where body like '%SENTINEL-%'$q$, 0,
      format('%s finds none of its words anywhere', who.name));
    perform pg_temp.refused(who.uid, format('update progress_messages set body = %L where id = %L', 'Restored', msg),
      format('%s can''t put text back', who.name), 'permission denied');
  end loop;
end $$;

rollback;
