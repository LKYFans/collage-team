-- What 0074 promises: a student's workspace on a project exists once they have
-- accepted that it is recorded; everything done in it leaves one row in an
-- append-only ledger, written by the database; a prompt and its reply are
-- recorded together, by the app's server and nobody else; a team reads each
-- other's canvases and chats but not each other's ledgers, and changes nothing;
-- staff read all of it; and re-forming teams rewrites no row.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0074_workspaces_ledger.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0074. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.
--
-- On course C: Team 1 is Ada and Bo, Team 2 is Cy. O owns it and T is a TF.
-- X is an instructor somewhere else.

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
  ('00000000-0000-4000-8000-0000000074a1', 'o@wl.test'),
  ('00000000-0000-4000-8000-0000000074a2', 't@wl.test'),
  ('00000000-0000-4000-8000-0000000074a3', 'ada@wl.test'),
  ('00000000-0000-4000-8000-0000000074a4', 'bo@wl.test'),
  ('00000000-0000-4000-8000-0000000074a5', 'cy@wl.test'),
  ('00000000-0000-4000-8000-0000000074a9', 'x@wl.test');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000074c1', 'C', '00000000-0000-4000-8000-0000000074a1'),
  ('20000000-0000-4000-8000-0000000074c9', 'Elsewhere', '00000000-0000-4000-8000-0000000074a9');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000074c1', 'T', 't@wl.test', '00000000-0000-4000-8000-0000000074a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000074b1', '20000000-0000-4000-8000-0000000074c1', 'Ada', 'ada@wl.test',
   '00000000-0000-4000-8000-0000000074a3', 1),
  ('10000000-0000-4000-8000-0000000074b2', '20000000-0000-4000-8000-0000000074c1', 'Bo', 'bo@wl.test',
   '00000000-0000-4000-8000-0000000074a4', 2),
  ('10000000-0000-4000-8000-0000000074b3', '20000000-0000-4000-8000-0000000074c1', 'Cy', 'cy@wl.test',
   '00000000-0000-4000-8000-0000000074a5', 3);
insert into projects (id, course_id, title) values
  ('60000000-0000-4000-8000-0000000074f1', '20000000-0000-4000-8000-0000000074c1', 'Term project');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000074d1', '20000000-0000-4000-8000-0000000074c1', 'Class');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000074e1', '30000000-0000-4000-8000-0000000074d1', 'Team 1', 0),
  ('40000000-0000-4000-8000-0000000074e2', '30000000-0000-4000-8000-0000000074d1', 'Team 2', 1);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000074e1', '10000000-0000-4000-8000-0000000074b1'),
  ('40000000-0000-4000-8000-0000000074e1', '10000000-0000-4000-8000-0000000074b2'),
  ('40000000-0000-4000-8000-0000000074e2', '10000000-0000-4000-8000-0000000074b3');
-- A stack started with scripts/dev-local.sh has a digest already.
delete from ledger_server_key;

/** Every kind in Ada's ledger, oldest first. */
create function pg_temp.kinds() returns text language sql as $$
  select string_agg(kind, ' ' order by id) from ledger_events
   where student_id = '10000000-0000-4000-8000-0000000074b1';
$$;

/** The newest row of a kind, its detail. */
create function pg_temp.last_detail(what text) returns jsonb language sql as $$
  select detail from ledger_events where kind = what order by id desc limit 1;
$$;

/** How many of Ada's rows (or anyone's, on her project) are of this kind. */
create function pg_temp.n(what text) returns text language sql as $$
  select count(*)::text from ledger_events
   where kind = what and project_id = '60000000-0000-4000-8000-0000000074f1';
$$;

do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000074a1';
  t   uuid := '00000000-0000-4000-8000-0000000074a2';
  ada uuid := '00000000-0000-4000-8000-0000000074a3';
  bo  uuid := '00000000-0000-4000-8000-0000000074a4';
  cy  uuid := '00000000-0000-4000-8000-0000000074a5';
  x   uuid := '00000000-0000-4000-8000-0000000074a9';
  p   uuid := '60000000-0000-4000-8000-0000000074f1';
  ada_s uuid := '10000000-0000-4000-8000-0000000074b1';
  team1 uuid := '40000000-0000-4000-8000-0000000074e1';
  team2 uuid := '40000000-0000-4000-8000-0000000074e2';
  sitting uuid := '70000000-0000-4000-8000-000000007401';
  chat uuid := '50000000-0000-4000-8000-000000007401';
  doc  uuid := '50000000-0000-4000-8000-000000007402';
  link uuid := '50000000-0000-4000-8000-000000007403';
  secret text := 'a-secret-only-the-app-server-holds-0123456789';
  add_block text := $q$insert into workspace_blocks (id, workspace_id, session_id, kind, x, y, w, h, z, title)
                       values (%L, %L, %L, %L, 10, 20, 400, 300, 1, %L)$q$;
  turn text := $q$select count(*) from record_ai_turn(%L, %L, %L, 'What is a lever?', 'A rigid bar on a pivot.', 'a-model', 4000)$q$;
  mine text;
  ws   uuid;
  saved_at timestamptz;
  what text;
begin
  -- ---- no workspace before the notice is accepted
  perform pg_temp.refused(ada, format('insert into workspaces (project_id, student_id) values (%L, %L)', p, ada_s),
    'a student can''t open a workspace without accepting the notice', 'permission denied');
  perform pg_temp.refused(x, format('select accept_recording(%L, %L)', p, sitting),
    'somebody not on the course can''t accept for its project', 'isn''t available');
  perform pg_temp.refused(o, format('select accept_recording(%L, %L)', p, sitting),
    'nor can the instructor', 'isn''t available');
  ws := pg_temp.val(ada, format('select (accept_recording(%L, %L)).id', p, sitting))::uuid;
  perform pg_temp.eq(pg_temp.val(ada, format('select a.id from accept_recording(%L, %L) a', p, sitting)), ws::text,
    'accepting twice is one workspace');
  perform pg_temp.eq(pg_temp.kinds(), 'recording_acknowledged', 'and one ledger row');
  perform pg_temp.eq((select team_name || ' ' || course_id::text from ledger_events where student_id = ada_s),
    'Team 1 20000000-0000-4000-8000-0000000074c1', 'stamped with her team and course');

  -- ---- a change to the canvas logs itself
  perform pg_temp.ok(ada, format(add_block, chat, ws, sitting, 'chat', 'Claude chat 1'), 'Ada adds a chat');
  perform pg_temp.ok(ada, format(add_block, doc, ws, sitting, 'doc', 'Doc 1'), 'and a doc');
  perform pg_temp.ok(ada, format(add_block, link, ws, sitting, 'link', 'Link 1'), 'and a link');
  perform pg_temp.ok(ada, format('update workspace_blocks set x = 50, y = 60 where id = %L', doc), 'she moves the doc');
  perform pg_temp.eq(pg_temp.last_detail('block_moved')::text, '{"x": 50, "y": 60}', 'the move says where to');
  perform pg_temp.ok(ada, format('update workspace_blocks set w = 500 where id = %L', doc), 'resizes it');
  perform pg_temp.ok(ada, format('update workspace_blocks set title = %L where id = %L', '  Report  ', doc), 'renames it');
  perform pg_temp.eq(pg_temp.last_detail('block_renamed')::text, '{"to": "Report", "from": "Doc 1"}', 'from and to');
  perform pg_temp.ok(ada, format('update workspace_blocks set z = 9 where id = %L', doc), 'and brings it to the front');
  perform pg_temp.ok(ada, format('update workspace_blocks set body = %L where id = %L', 'https://docs.google.com/document/d/1', link),
    'she sets the link');
  perform pg_temp.eq(pg_temp.kinds(),
    'recording_acknowledged block_added block_added block_added block_moved block_resized block_renamed link_set',
    'each is one row, and bringing to the front is none');
  perform pg_temp.refused(ada, format('update workspace_blocks set body = %L where id = %L', 'javascript:alert(1)', link),
    'a link is http or https', 'workspace_blocks_body_check');
  perform pg_temp.refused(ada, format('update workspace_blocks set body = %L where id = %L', 'words', chat),
    'a chat holds no text of its own', 'workspace_blocks_body_check');

  -- ---- typing is one row a stretch
  perform pg_temp.ok(ada, format('update workspace_blocks set body = %L where id = %L', 'Hello', doc), 'Ada types');
  perform pg_temp.ok(ada, format('update workspace_blocks set body = %L where id = %L', 'Hello there', doc), 'and types on');
  perform pg_temp.eq(pg_temp.n('doc_edited'), '0', 'which logs nothing yet');
  update workspace_blocks set edit_started_at = now() - interval '31 seconds' where id = doc;
  perform pg_temp.ok(ada, format('update workspace_blocks set body = %L where id = %L', 'Hello there, all', doc), 'half a minute on, she saves again');
  perform pg_temp.eq(pg_temp.last_detail('doc_edited')::text, '{"chars": 16, "delta": 16}', 'one row for all of it');
  perform pg_temp.ok(ada, format('update workspace_blocks set body = %L where id = %L', 'Hello', doc), 'she cuts it back and stops');
  -- Made older, to see whose time the row carries.
  alter table workspace_blocks disable trigger user;
  update workspace_blocks set updated_at = now() - interval '2 hours' where id = doc returning updated_at into saved_at;
  alter table workspace_blocks enable trigger user;
  perform pg_temp.ok(cy, format('select ledger_settle(%L)', p), '(somebody on another team opens a ledger)');
  perform pg_temp.eq(pg_temp.n('doc_edited'), '1', 'which settles nothing of hers');
  perform pg_temp.ok(o, format('select ledger_settle(%L)', p), 'the instructor opens the ledger');
  perform pg_temp.eq(pg_temp.last_detail('doc_edited')::text, '{"chars": 5, "delta": -11}', 'and the last edits are in it');
  perform pg_temp.eq((select occurred_at = saved_at from ledger_events where kind = 'doc_edited' order by id desc limit 1)::text, 'true',
    'at the time she last saved, not the time it was read');
  perform pg_temp.ok(o, format('select ledger_settle(%L)', p), 'opened again');
  perform pg_temp.eq(pg_temp.n('doc_edited'), '2', 'it adds nothing');

  -- ---- what the app reports, and only that
  perform pg_temp.ok(ada, format('select ledger_log(%L, %L, %L)', ws, 'session_started', sitting), 'Ada comes in');
  perform pg_temp.ok(ada, format('select ledger_log(%L, %L, %L, %L)', ws, 'block_opened', sitting, doc), 'opens the doc');
  perform pg_temp.ok(ada, format('select ledger_log(%L, %L, %L, %L)', ws, 'link_opened', sitting, link), 'opens the link');
  perform pg_temp.eq(pg_temp.last_detail('link_opened')->>'url', 'https://docs.google.com/document/d/1',
    'with the address the database has');
  foreach what in array array['prompt_sent', 'ai_replied', 'recording_acknowledged', 'block_added', 'block_removed',
                              'block_moved', 'doc_edited', 'note_edited', 'link_set', 'anything_else'] loop
    perform pg_temp.refused(ada, format('select ledger_log(%L, %L, %L, %L)', ws, what, sitting, chat),
      'she can''t report ' || what, 'doesn''t take');
  end loop;
  perform pg_temp.refused(ada, format('select ledger_log(%L, %L, %L)', ws, 'block_opened', sitting), 'nor open no block', 'isn''t on this workspace');
  perform pg_temp.refused(ada, format('select ledger_log(%L, %L, %L, %L)', ws, 'link_opened', sitting, doc), 'nor open a doc as a link', 'no link to open');
  perform pg_temp.refused(bo, format('select ledger_log(%L, %L, %L)', ws, 'session_started', sitting), 'a teammate can''t report on her workspace', 'isn''t your workspace');
  perform pg_temp.refused(o, format('select ledger_log(%L, %L, %L)', ws, 'session_started', sitting), 'nor can the instructor', 'isn''t your workspace');

  -- ---- nobody writes the ledger or a message by hand
  perform pg_temp.refused(ada, 'insert into ledger_events (course_id, project_id, student_id, workspace_id, session_id, kind)
      select course_id, project_id, student_id, workspace_id, session_id, ''prompt_sent'' from ledger_events limit 1',
    'Ada can''t insert a ledger row', 'permission denied');
  perform pg_temp.refused(ada, 'update ledger_events set kind = ''block_added''', 'or change one', 'permission denied');
  perform pg_temp.refused(ada, 'delete from ledger_events', 'or delete one', 'permission denied');
  perform pg_temp.refused(o, 'delete from ledger_events', 'nor can the instructor', 'permission denied');
  perform pg_temp.refused(ada, format('insert into ai_messages (block_id, role, content) values (%L, ''user'', ''hi'')', chat),
    'she can''t insert a message', 'permission denied');
  perform pg_temp.refused(ada, format('select ledger_write(%L, ''ai_replied'', %L)', ws, sitting), 'or call the ledger''s own insert', 'permission denied');
  perform pg_temp.refused(ada, format('delete from workspace_blocks where id = %L', doc), 'or delete a block outright', 'permission denied');
  perform pg_temp.refused(ada, format('update workspace_blocks set edit_started_at = null, edit_from_chars = null where id = %L', doc),
    'or say an edit was already logged', 'permission denied');

  -- ---- a turn with the model takes the server's secret and her own sign-in
  perform pg_temp.refused(ada, format(turn, secret, chat, sitting), 'with no digest set, no turn is recorded', 'doesn''t match');
  insert into ledger_server_key (digest) values (encode(sha256(convert_to(secret, 'UTF8')), 'hex'));
  perform pg_temp.refused(ada, 'select digest from ledger_server_key', 'a student can''t read the digest', 'permission denied');
  perform pg_temp.refused(o, 'select digest from ledger_server_key', 'nor can the instructor', 'permission denied');
  perform pg_temp.refused(ada, format(turn, 'a guess', chat, sitting), 'a wrong secret records nothing', 'doesn''t match');
  perform pg_temp.refused(ada, format(turn, (select digest from ledger_server_key), chat, sitting), 'nor does the digest itself', 'doesn''t match');
  perform pg_temp.refused(ada, format('select count(*) from record_ai_turn(null, %L, %L, ''a'', ''b'', ''m'', 0)', chat, sitting),
    'nor no secret at all', 'doesn''t match');
  perform pg_temp.refused(ada, format('select ai_turn_context(%L, %L)', 'a guess', chat), 'and the server''s read wants it too', 'doesn''t match');
  perform pg_temp.refused(bo, format(turn, secret, chat, sitting), 'the server can''t record a turn for a teammate', 'isn''t yours');
  perform pg_temp.refused(ada, format(turn, secret, doc, sitting), 'or on a doc', 'isn''t yours');
  perform pg_temp.eq((select count(*)::text from ai_messages where block_id in (chat, doc)), '0', 'and none of that left a message');

  perform pg_temp.eq(pg_temp.val(ada, format('select ai_turn_context(%L, %L)', secret, chat)),
    format('{"sent": 0, "history": [], "first_at": null, "student_id": "%s"}', ada_s), 'before the first turn there is no history');
  perform pg_temp.eq(pg_temp.val(ada, format(turn, secret, chat, sitting)), '2', 'with both, a turn is two messages');
  perform pg_temp.eq(
    (select string_agg(kind || ':' || (detail->>'excerpt') || ':' || message_id, ' | ' order by id)
       from ledger_events where student_id = ada_s and message_id is not null),
    (select 'prompt_sent:What is a lever?:' || min(id) || ' | ai_replied:A rigid bar on a pivot.:' || max(id)
       from ai_messages where block_id = chat),
    'and two ledger rows that name them');
  perform pg_temp.eq((select (max(occurred_at) - min(occurred_at))::text from ledger_events where student_id = ada_s and message_id is not null),
    '00:00:04', 'the prompt as much earlier as the model took');
  perform pg_temp.eq(pg_temp.val(ada, format('select ai_turn_context(%L, %L)->>''sent''', secret, chat)), '1', 'the cap counts it');
  perform pg_temp.eq(pg_temp.val(ada, format('select ai_turn_context(%L, %L)->''history''->0->>''content''', secret, chat)),
    'What is a lever?', 'and the next turn has the history');

  -- ---- who reads what
  mine := (select count(*)::text from ledger_events where student_id = ada_s);
  perform pg_temp.eq(pg_temp.val(bo, 'select count(*) from workspace_blocks'), '3', 'a teammate sees her canvas');
  perform pg_temp.eq(pg_temp.val(bo, 'select count(*) from ai_messages'), '2', 'and her chat');
  perform pg_temp.eq(pg_temp.val(bo, 'select count(*) from ledger_events'), '0', 'but not her ledger');
  perform pg_temp.ok(bo, format('update workspace_blocks set title = ''Mine'' where id = %L', doc), '(a teammate tries to rename her doc)');
  perform pg_temp.eq((select title from workspace_blocks where id = doc), 'Report', 'which changes nothing');
  perform pg_temp.refused(bo, format(add_block, gen_random_uuid(), ws, sitting, 'note', 'N'), 'nor can they add to her canvas', 'row-level security');
  perform pg_temp.eq(
    concat_ws(' ', pg_temp.val(cy, 'select count(*) from workspaces'), pg_temp.val(cy, 'select count(*) from workspace_blocks'),
      pg_temp.val(cy, 'select count(*) from ai_messages'), pg_temp.val(cy, 'select count(*) from ledger_events')), '0 0 0 0',
    'another team sees none of it');
  perform pg_temp.eq(
    concat_ws(' ', pg_temp.val(x, 'select count(*) from workspace_blocks'), pg_temp.val(x, 'select count(*) from ledger_events')), '0 0',
    'nor does another course''s instructor');
  perform pg_temp.eq(pg_temp.val(ada, 'select count(*) from ledger_events'), mine, 'Ada reads her own ledger');
  perform pg_temp.eq(pg_temp.val(o, 'select count(*) from ledger_events'), mine, 'the instructor reads it');
  perform pg_temp.eq(pg_temp.val(t, 'select count(*) from ledger_events'), mine, 'so does a TF');
  perform pg_temp.eq(pg_temp.val(t, 'select count(*) from ai_messages'), '2', 'and the chat');
  perform pg_temp.eq(pg_temp.val(o, format('select team_name || '' '' || prompts || '' '' || actions from ledger_overview(%L)', p)),
    'Team 1 1 ' || mine, 'the overview counts her prompts and actions');
  perform pg_temp.refused(ada, format('select * from ledger_overview(%L)', p), 'which is the staff''s', 'staff');

  -- ---- re-forming teams rewrites nothing
  delete from team_members where student_id = ada_s;
  insert into team_members (team_id, student_id) values (team2, ada_s);
  perform pg_temp.eq(pg_temp.val(bo, 'select count(*) from workspace_blocks'), '0', 'moved to Team 2, her old teammate no longer sees her canvas');
  perform pg_temp.eq(pg_temp.val(cy, 'select count(*) from workspace_blocks'), '3', 'and her new one does');
  delete from teams where id = team1;
  perform pg_temp.eq((select string_agg(distinct team_name, ',') from ledger_events where student_id = ada_s), 'Team 1',
    'her rows keep the team they were done on, though it is gone');

  -- ---- removing is final, and keeps what the ledger points at
  perform pg_temp.ok(ada, format('update workspace_blocks set body = %L where id = %L', 'Hello again', doc), 'Ada types a little more');
  perform pg_temp.ok(ada, format('update workspace_blocks set removed_at = %L where id = %L', '2001-01-01', doc), 'and removes the doc');
  perform pg_temp.eq((select string_agg(kind || ' as ' || team_name, ', ' order by id)
                        from (select * from ledger_events where student_id = ada_s order by id desc limit 2) z),
    'doc_edited as Team 2, block_removed as Team 2', 'the last edits are logged first, and both carry her new team');
  perform pg_temp.eq((select removed_at = now() from workspace_blocks where id = doc)::text, 'true', 'at the database''s time, whatever she sent');
  perform pg_temp.refused(ada, format('update workspace_blocks set removed_at = null where id = %L', doc), 'it doesn''t come back', 'was removed');
  perform pg_temp.ok(ada, format('update workspace_blocks set removed_at = now() where id = %L', chat), 'she removes the chat');
  perform pg_temp.refused(ada, format(turn, secret, chat, sitting), 'a removed chat takes no more turns', 'was removed');
  perform pg_temp.eq(pg_temp.val(o, 'select count(*) from ai_messages'), '2', 'and the instructor still reads what was said in it');

  -- ---- taking a student off the roster takes their record with them
  delete from students where id = ada_s;
  perform pg_temp.eq((select count(*)::text from ledger_events where project_id = p), '0', 'a student deleted from the roster leaves no rows');
end $$;

rollback;
