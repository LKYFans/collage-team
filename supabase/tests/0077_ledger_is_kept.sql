-- What 0077 promises: the ledger, its texts and its messages outlive the student
-- and the project they are about, with the names they had; typing nobody had
-- logged is logged on the way out; staff still read all of it and a removed
-- student reads none; nobody edits it; and deleting the course deletes it.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0077_ledger_is_kept.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0077. Everything runs in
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
  ('00000000-0000-4000-8000-0000000077a1', 'o@lk.test'),
  ('00000000-0000-4000-8000-0000000077a2', 't@lk.test'),
  ('00000000-0000-4000-8000-0000000077a3', 'ada@lk.test'),
  ('00000000-0000-4000-8000-0000000077a4', 'bo@lk.test'),
  ('00000000-0000-4000-8000-0000000077a9', 'x@lk.test');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000077c1', 'C', '00000000-0000-4000-8000-0000000077a1'),
  ('20000000-0000-4000-8000-0000000077c9', 'Elsewhere', '00000000-0000-4000-8000-0000000077a9');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000077c1', 'T', 't@lk.test', '00000000-0000-4000-8000-0000000077a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000077b1', '20000000-0000-4000-8000-0000000077c1', 'Ada', 'ada@lk.test',
   '00000000-0000-4000-8000-0000000077a3', 1),
  ('10000000-0000-4000-8000-0000000077b2', '20000000-0000-4000-8000-0000000077c1', 'Bo', 'bo@lk.test',
   '00000000-0000-4000-8000-0000000077a4', 2);
insert into projects (id, course_id, title) values
  ('60000000-0000-4000-8000-0000000077f1', '20000000-0000-4000-8000-0000000077c1', 'Bridge'),
  ('60000000-0000-4000-8000-0000000077f2', '20000000-0000-4000-8000-0000000077c1', 'Tower');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000077d1', '20000000-0000-4000-8000-0000000077c1', 'Class');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000077e1', '30000000-0000-4000-8000-0000000077d1', 'Team 1', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000077e1', '10000000-0000-4000-8000-0000000077b1'),
  ('40000000-0000-4000-8000-0000000077e1', '10000000-0000-4000-8000-0000000077b2');
delete from ledger_server_key;
insert into ledger_server_key (digest) values (encode(sha256(convert_to('a-secret-only-the-app-server-holds-0123456789', 'UTF8')), 'hex'));

/** Everything on course C's record: rows, texts, messages. */
create function pg_temp.kept() returns text language sql as $$
  select concat_ws(' ', (select count(*) from ledger_events where course_id = '20000000-0000-4000-8000-0000000077c1'),
    (select count(*) from ledger_texts k join ledger_events e on e.id = k.event_id where e.course_id = '20000000-0000-4000-8000-0000000077c1'),
    (select count(*) from ai_messages where course_id = '20000000-0000-4000-8000-0000000077c1'));
$$;

do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000077a1';
  t   uuid := '00000000-0000-4000-8000-0000000077a2';
  ada uuid := '00000000-0000-4000-8000-0000000077a3';
  bo  uuid := '00000000-0000-4000-8000-0000000077a4';
  x   uuid := '00000000-0000-4000-8000-0000000077a9';
  c   uuid := '20000000-0000-4000-8000-0000000077c1';
  bridge uuid := '60000000-0000-4000-8000-0000000077f1';
  tower  uuid := '60000000-0000-4000-8000-0000000077f2';
  ada_s uuid := '10000000-0000-4000-8000-0000000077b1';
  bo_s  uuid := '10000000-0000-4000-8000-0000000077b2';
  s1  uuid := '70000000-0000-4000-8000-000000007701';
  s2  uuid := '70000000-0000-4000-8000-000000007702';
  chat uuid := '50000000-0000-4000-8000-000000007701';
  doc  uuid := '50000000-0000-4000-8000-000000007702';
  bo_doc uuid := '50000000-0000-4000-8000-000000007703';
  bo_tower uuid := '50000000-0000-4000-8000-000000007704';
  add_block text := $q$insert into workspace_blocks (id, workspace_id, session_id, kind, x, y, w, h, z, title)
                       values (%L, %L, %L, %L, 10, 20, 400, 300, 1, %L)$q$;
  write text := $q$update workspace_blocks set body = %L where id = %L$q$;
  -- What a reader sees of Ada's record: rows, texts, messages, sittings.
  sees text := format($q$select concat_ws(' ', (select count(*) from ledger_events where student_id = %1$L),
      (select count(*) from ledger_texts k join ledger_events e on e.id = k.event_id where e.student_id = %1$L),
      (select count(*) from ai_messages where block_id = %2$L), (select count(*) from ledger_sessions(%3$L, %1$L)))$q$, ada_s, chat, bridge);
  ws uuid;
  mine text;
  n int;
begin
  -- ---- Ada works, and is still typing when she goes
  ws := pg_temp.val(ada, format('select (accept_recording(%L, %L)).id', bridge, s1))::uuid;
  perform pg_temp.ok(ada, format(add_block, chat, ws, s1, 'chat', 'Claude chat 1'), 'Ada adds a chat');
  perform pg_temp.eq(pg_temp.val(ada, format('select count(*) from record_ai_turn(%L, %L, %L, ''Why?'', ''Because.'', ''m'', 0)',
    'a-secret-only-the-app-server-holds-0123456789', chat, s1)), '2', 'and asks Claude');
  perform pg_temp.ok(ada, format(add_block, doc, ws, s1, 'doc', 'Doc 1'), 'she adds a doc');
  perform pg_temp.ok(ada, format(write, 'Half a sent', doc), 'and types in it');
  perform pg_temp.eq((select string_agg(distinct student_name || ', ' || project_title, '; ') from ledger_events where student_id = ada_s),
    'Ada, Bridge', 'every row carries her name and the project''s');
  perform pg_temp.eq((select string_agg(distinct course_id::text, ' ') from ai_messages where block_id = chat), c::text, 'and every message its course');
  perform pg_temp.eq(pg_temp.val(bo, 'select count(*) from ai_messages'), '2', 'Bo, on her team, reads her chat');

  -- ---- off the roster
  perform pg_temp.ok(o, format('delete from students where id = %L', ada_s), 'the instructor takes Ada off the roster');
  perform pg_temp.eq((select count(*)::text from workspaces where id = ws), '0', 'her workspace goes');
  perform pg_temp.eq((select string_agg(e.kind || coalesce('=' || k.body, ''), ' ' order by e.id) from ledger_events e
                        left join ledger_texts k on k.event_id = e.id where e.student_id = ada_s),
    'recording_acknowledged block_added prompt_sent ai_replied block_added doc_edited=Half a sent',
    'her record stays, to the last thing she typed');
  perform pg_temp.eq(pg_temp.val(o, sees), '6 1 2 1', 'the instructor reads her rows, texts, messages and session');
  perform pg_temp.eq(pg_temp.val(t, sees), '6 1 2 1', 'so does a TF');
  perform pg_temp.eq(pg_temp.val(o, format('select content from ai_messages m join ledger_events e on e.message_id = m.id where e.student_id = %L and e.kind = ''prompt_sent''', ada_s)),
    'Why?', 'a prompt in full');
  perform pg_temp.eq(pg_temp.val(o, format('select student_name || '' '' || team_name || '' '' || prompts from ledger_overview(%L)', bridge)),
    'Ada Team 1 1', 'and the overview still names her');
  perform pg_temp.eq(pg_temp.val(ada, sees), '0 0 0 0', 'Ada herself reads none of it now');
  perform pg_temp.eq(pg_temp.val(bo, sees), '0 0 0 0', 'nor does Bo, her chat gone with her canvas');
  perform pg_temp.eq(pg_temp.val(x, sees), '0 0 0 0', 'nor another course''s instructor');

  -- ---- the same student added back is somebody new to the ledger
  insert into students (id, course_id, name, email, user_id, position) values
    ('10000000-0000-4000-8000-0000000077b9', c, 'Ada', 'ada@lk.test', ada, 3);
  perform pg_temp.eq(pg_temp.val(ada, sees), '0 0 0 0', 'put back on the roster, she still doesn''t read the old record');
  perform pg_temp.eq(pg_temp.val(o, sees), '6 1 2 1', 'and it is as it was');

  -- ---- the project goes
  ws := pg_temp.val(bo, format('select (accept_recording(%L, %L)).id', bridge, s2))::uuid;
  perform pg_temp.ok(bo, format(add_block, bo_doc, ws, s2, 'doc', 'Doc 1'), 'Bo works on it too');
  perform pg_temp.ok(bo, format(write, 'Mine', bo_doc), 'and is typing');
  perform pg_temp.eq(pg_temp.val(o, format('select count(*) from past_ledgers(%L)', c)), '0', 'no project of the course is gone yet');
  update projects set title = 'Bridges' where id = bridge;
  perform pg_temp.ok(bo, format('select ledger_log(%L, ''session_started'', %L)', ws, s2), '(the project is renamed, and Bo does one more thing)');
  perform pg_temp.ok(bo, format(write, 'Mine, all', bo_doc), 'he types on');
  perform pg_temp.ok(o, format('delete from projects where id = %L', bridge), 'the instructor deletes the project');
  perform pg_temp.eq((select string_agg(k.body, ' | ' order by k.event_id) from ledger_texts k join ledger_events e on e.id = k.event_id where e.student_id = bo_s),
    'Mine | Mine, all', 'Bo''s last words are on the record too');
  perform pg_temp.eq(pg_temp.val(o, format('select title || '' '' || (project_id = %L) from past_ledgers(%L)', bridge, c)), 'Bridges true',
    'its ledger is listed under the name on its last row');
  perform pg_temp.eq(pg_temp.val(t, format('select count(*) from past_ledgers(%L)', c)), '1', 'for a TF too');
  perform pg_temp.eq(pg_temp.val(o, format('select string_agg(student_name || '' '' || actions, '', '' order by student_name) from ledger_overview(%L)', bridge)),
    'Ada 6, Bo 5', 'and reads as it did');
  perform pg_temp.eq(pg_temp.val(o, sees), '6 1 2 1', 'Ada''s part of it included');
  perform pg_temp.refused(bo, format('select * from past_ledgers(%L)', c), 'the list is the staff''s', 'staff');
  perform pg_temp.refused(x, format('select * from past_ledgers(%L)', c), 'of this course', 'staff');
  perform pg_temp.refused(x, format('select * from ledger_overview(%L)', bridge), 'and so is what is in it', 'staff');
  perform pg_temp.eq(pg_temp.val(bo, format('select count(*) from ledger_events where project_id = %L', bridge)), '5', 'Bo, still on the roster, can read his own');

  -- ---- nobody changes it
  perform pg_temp.refused(o, 'delete from ledger_events', 'the instructor can''t delete a row', 'permission denied');
  perform pg_temp.refused(o, 'update ledger_events set student_name = ''Somebody''', 'or change a name', 'permission denied');
  perform pg_temp.refused(o, 'delete from ai_messages', 'or delete a message', 'permission denied');
  perform pg_temp.refused(o, 'update ai_messages set content = ''x''', 'or change one', 'permission denied');
  perform pg_temp.refused(o, 'delete from ledger_texts', 'or delete a text', 'permission denied');

  -- ---- the course goes, with somebody in the middle of a sentence
  ws := pg_temp.val(bo, format('select (accept_recording(%L, %L)).id', tower, s2))::uuid;
  perform pg_temp.ok(bo, format(add_block, bo_tower, ws, s2, 'doc', 'Doc 1'), 'Bo starts on another project');
  perform pg_temp.ok(bo, format(write, 'Tall', bo_tower), 'and is typing');
  select count(*) into n from ledger_events where course_id <> c;
  perform pg_temp.ok(o, format('delete from courses where id = %L', c), 'the instructor deletes the course');
  perform pg_temp.eq(pg_temp.kept(), '0 0 0', 'and the whole record goes with it');
  perform pg_temp.eq((select count(*)::text from ai_messages where block_id = chat), '0', 'every message');
  perform pg_temp.eq((select count(*)::text from ledger_events), n::text, 'and nobody else''s');
end $$;

-- ---- rows written before this file get their names from it
insert into courses (id, name, owner_id) values ('20000000-0000-4000-8000-0000000077c2', 'D', '00000000-0000-4000-8000-0000000077a1');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000077b3', '20000000-0000-4000-8000-0000000077c2', 'Di', 'di@lk.test', '00000000-0000-4000-8000-0000000077a3', 1);
insert into projects (id, course_id, title) values ('60000000-0000-4000-8000-0000000077f3', '20000000-0000-4000-8000-0000000077c2', 'Dam');
do $$
declare
  ada uuid := '00000000-0000-4000-8000-0000000077a3';
  chat uuid := '50000000-0000-4000-8000-000000007705';
  s uuid := '70000000-0000-4000-8000-000000007703';
  ws uuid;
begin
  ws := pg_temp.val(ada, format('select (accept_recording(%L, %L)).id', '60000000-0000-4000-8000-0000000077f3', s))::uuid;
  perform pg_temp.ok(ada, format('insert into workspace_blocks (id, workspace_id, session_id, kind, x, y, w, h, z, title) values (%L, %L, %L, ''chat'', 0, 0, 400, 300, 1, ''Chat'')', chat, ws, s), 'a chat on course D');
  perform pg_temp.eq(pg_temp.val(ada, format('select count(*) from record_ai_turn(%L, %L, %L, ''Why?'', ''Because.'', ''m'', 0)',
    'a-secret-only-the-app-server-holds-0123456789', chat, s)), '2', 'with a turn in it');
end $$;
alter table ledger_events alter column student_name drop not null, alter column project_title drop not null;
alter table ai_messages alter column course_id drop not null;
update ledger_events set student_name = null, project_title = null where course_id = '20000000-0000-4000-8000-0000000077c2';
update ai_messages set course_id = null where course_id = '20000000-0000-4000-8000-0000000077c2';

\ir ../migrations/0077_ledger_is_kept.sql

do $$ begin
  perform pg_temp.eq((select string_agg(distinct student_name || ', ' || project_title, '; ') from ledger_events
                       where course_id = '20000000-0000-4000-8000-0000000077c2'), 'Di, Dam', 'rows from before are stamped');
  perform pg_temp.eq((select count(*)::text from ai_messages where course_id = '20000000-0000-4000-8000-0000000077c2'), '2', 'and so are messages');
end $$;

rollback;
