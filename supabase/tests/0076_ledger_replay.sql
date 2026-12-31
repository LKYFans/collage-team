-- What 0076 promises: every logged edit of a doc or a note keeps the words it
-- left, written by the database with the row; the text is append-only and read
-- by whoever reads the row, so never by a teammate; and a student's sittings are
-- counted from the rows the caller may read.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0076_ledger_replay.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0076. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.
--
-- On course C, Ada and Bo are Team 1. O owns it and T is a TF. X is an
-- instructor somewhere else.

\set ON_ERROR_STOP 1
begin;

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

/** What `q` returns as `uid`, as text. */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(uid);
  execute q into v;
  perform pg_temp.as_admin();
  return v;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

-- --------------------------------------------------------------- fixtures
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000076a1', 'o@lr.test'),
  ('00000000-0000-4000-8000-0000000076a2', 't@lr.test'),
  ('00000000-0000-4000-8000-0000000076a3', 'ada@lr.test'),
  ('00000000-0000-4000-8000-0000000076a4', 'bo@lr.test'),
  ('00000000-0000-4000-8000-0000000076a9', 'x@lr.test');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000076c1', 'C', '00000000-0000-4000-8000-0000000076a1'),
  ('20000000-0000-4000-8000-0000000076c9', 'Elsewhere', '00000000-0000-4000-8000-0000000076a9');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000076c1', 'T', 't@lr.test', '00000000-0000-4000-8000-0000000076a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000076b1', '20000000-0000-4000-8000-0000000076c1', 'Ada', 'ada@lr.test',
   '00000000-0000-4000-8000-0000000076a3', 1),
  ('10000000-0000-4000-8000-0000000076b2', '20000000-0000-4000-8000-0000000076c1', 'Bo', 'bo@lr.test',
   '00000000-0000-4000-8000-0000000076a4', 2);
insert into projects (id, course_id, title) values
  ('60000000-0000-4000-8000-0000000076f1', '20000000-0000-4000-8000-0000000076c1', 'Term project');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000076d1', '20000000-0000-4000-8000-0000000076c1', 'Class');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000076e1', '30000000-0000-4000-8000-0000000076d1', 'Team 1', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000076e1', '10000000-0000-4000-8000-0000000076b1'),
  ('40000000-0000-4000-8000-0000000076e1', '10000000-0000-4000-8000-0000000076b2');

/** Every kept text of Ada's, oldest first. */
create function pg_temp.texts() returns text language sql as $$
  select string_agg(e.kind || '=' || x.body, ' | ' order by e.id)
    from ledger_texts x join ledger_events e on e.id = x.event_id
   where e.student_id = '10000000-0000-4000-8000-0000000076b1';
$$;

do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000076a1';
  t   uuid := '00000000-0000-4000-8000-0000000076a2';
  ada uuid := '00000000-0000-4000-8000-0000000076a3';
  bo  uuid := '00000000-0000-4000-8000-0000000076a4';
  x   uuid := '00000000-0000-4000-8000-0000000076a9';
  p   uuid := '60000000-0000-4000-8000-0000000076f1';
  ada_s uuid := '10000000-0000-4000-8000-0000000076b1';
  s0  uuid := '70000000-0000-4000-8000-000000007600';
  s1  uuid := '70000000-0000-4000-8000-000000007601';
  s2  uuid := '70000000-0000-4000-8000-000000007602';
  doc  uuid := '50000000-0000-4000-8000-000000007601';
  note uuid := '50000000-0000-4000-8000-000000007602';
  add_block text := $q$insert into workspace_blocks (id, workspace_id, session_id, kind, x, y, w, h, z, title)
                       values (%L, %L, %L, %L, 10, 20, 400, 300, 1, %L)$q$;
  write text := $q$update workspace_blocks set body = %L, session_id = %L where id = %L$q$;
  sessions text := format($q$select string_agg(right(session_id::text, 1) || ' ' || extract(epoch from ended_at - started_at)::int || 's ' || prompts, ', ')
                               from ledger_sessions(%L, %L)$q$, p, ada_s);
  ws uuid;
begin
  ws := pg_temp.val(ada, format('select (accept_recording(%L, %L)).id', p, s0))::uuid;
  perform pg_temp.eq(pg_temp.val(ada, sessions), null, 'accepting the notice is not a sitting');

  -- ---- each logged edit keeps its words, whatever logged it
  perform pg_temp.ok(ada, format('select ledger_log(%L, ''session_started'', %L)', ws, s1), 'Ada comes in');
  perform pg_temp.ok(ada, format(add_block, doc, ws, s1, 'doc', 'Doc 1'), 'adds a doc');
  perform pg_temp.ok(ada, format(add_block, note, ws, s1, 'note', 'Note 1'), 'and a note');
  perform pg_temp.ok(ada, format(write, 'One', s1, doc), 'types in the doc');
  perform pg_temp.ok(ada, format(write, 'One two', s1, doc), 'and on');
  perform pg_temp.eq(pg_temp.texts(), null, 'nothing is kept before it is logged');
  update workspace_blocks set edit_started_at = now() - interval '31 seconds' where id = doc;
  perform pg_temp.ok(ada, format(write, 'One two three', s1, doc), 'a save half a minute on logs it');
  perform pg_temp.eq(pg_temp.texts(), 'doc_edited=One two three', 'with what the doc says then');
  perform pg_temp.ok(ada, format(write, '', s1, doc), 'she empties the doc');
  perform pg_temp.ok(ada, format(write, 'Glue?', s1, note), 'and writes a note');
  perform pg_temp.ok(ada, format('select ledger_log(%L, ''session_ended'', %L)', ws, s1), 'then leaves, which logs both');
  perform pg_temp.eq((select string_agg(e.kind || '=' || k.body, ' | ' order by e.kind)
                        from ledger_texts k join ledger_events e on e.id = k.event_id
                       where e.student_id = ada_s and k.body <> 'One two three'),
    'doc_edited= | note_edited=Glue?', 'each with its own words, an empty doc''s too');
  perform pg_temp.ok(ada, format(write, 'Glue, or bolts', s1, note), 'she types again');
  perform pg_temp.ok(ada, format('update workspace_blocks set removed_at = now(), session_id = %L where id = %L', s1, note), 'and removes the note');
  perform pg_temp.eq((select k.body from ledger_texts k join ledger_events e on e.id = k.event_id
                       where e.student_id = ada_s order by k.event_id desc limit 1), 'Glue, or bolts',
    'its last words are kept, though it is gone');
  perform pg_temp.eq((select count(*)::text from ledger_events e left join ledger_texts k on k.event_id = e.id
                       where e.student_id = ada_s
                         and (e.kind in ('doc_edited', 'note_edited')) is distinct from (k.event_id is not null)), '0',
    'every edit has a text, and nothing else does');

  -- ---- nobody writes one by hand, or changes one
  perform pg_temp.refused(ada, 'insert into ledger_texts (event_id, body) select id, ''mine'' from ledger_events limit 1',
    'Ada can''t add a text', 'permission denied');
  perform pg_temp.refused(ada, 'update ledger_texts set body = ''mine'' ', 'or change one', 'permission denied');
  perform pg_temp.refused(o, 'delete from ledger_texts', 'nor can the instructor delete one', 'permission denied');
  perform pg_temp.eq(concat_ws(' ', has_table_privilege('service_role', 'ledger_texts', 'insert')::text,
    has_table_privilege('service_role', 'ledger_texts', 'update')::text, has_table_privilege('service_role', 'ledger_texts', 'delete')::text),
    'false false false', 'nor the service role');

  -- ---- who reads them
  perform pg_temp.eq(pg_temp.val(ada, 'select count(*) from ledger_texts'), '4', 'Ada reads her own');
  perform pg_temp.eq(concat_ws(' ', pg_temp.val(o, 'select count(*) from ledger_texts'), pg_temp.val(t, 'select count(*) from ledger_texts')),
    '4 4', 'so do the instructor and a TF');
  perform pg_temp.eq(concat_ws(' ', pg_temp.val(bo, 'select count(*) from ledger_texts'), pg_temp.val(x, 'select count(*) from ledger_texts')),
    '0 0', 'a teammate does not, nor another course''s instructor');

  -- ---- sittings
  update ledger_events set occurred_at = occurred_at - interval '1 day' where student_id = ada_s;
  update ledger_events set occurred_at = occurred_at - interval '90 seconds' where student_id = ada_s and kind = 'session_started';
  perform pg_temp.ok(ada, format('select ledger_log(%L, ''session_started'', %L)', ws, s2), 'the next day she comes back');
  perform pg_temp.eq(pg_temp.val(o, sessions), '2 0s 0, 1 90s 0', 'two sittings, newest first, with how long each was');
  perform pg_temp.eq(pg_temp.val(ada, sessions), '2 0s 0, 1 90s 0', 'and she sees the same');
  perform pg_temp.eq(concat_ws(' ', pg_temp.val(bo, sessions), pg_temp.val(x, sessions)), '', 'a teammate sees none, nor another instructor');

  -- ---- what this file does for edits logged before it
  delete from ledger_texts;
end $$;

\ir ../migrations/0076_ledger_replay.sql

do $$
begin
  perform pg_temp.eq((select string_agg(e.kind || '=' || k.body, ' | ' order by e.kind)
                        from ledger_texts k join ledger_events e on e.id = k.event_id
                       where e.student_id = '10000000-0000-4000-8000-0000000076b1'), 'doc_edited= | note_edited=Glue, or bolts',
    'an edit logged before this file gets its text when it is the block''s last');
end $$;

rollback;
