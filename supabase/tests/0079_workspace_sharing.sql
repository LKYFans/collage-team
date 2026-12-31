-- What 0079 promises: a student shares their own workspace with a classmate, who
-- then reads it as a teammate does and writes none of it, until it is taken back;
-- nobody shares anybody else's, or learns more of the class than names; whoever
-- sees a doc, a note or a link can copy it onto their own canvas and nowhere
-- else, and not a chat or a shared tab; and the database logs all of it, with the
-- names and the words as they were, for good.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0079_workspace_sharing.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0079. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.
--
-- On course C, Ada and Bo are Team 1 and Cy and Di are on no team. O owns it and
-- T is a TF. Ed is a student on another course.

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
  ('00000000-0000-4000-8000-0000000079a1', 'o@ws.test'),
  ('00000000-0000-4000-8000-0000000079a2', 't@ws.test'),
  ('00000000-0000-4000-8000-0000000079a3', 'ada@ws.test'),
  ('00000000-0000-4000-8000-0000000079a4', 'bo@ws.test'),
  ('00000000-0000-4000-8000-0000000079a5', 'cy@ws.test'),
  ('00000000-0000-4000-8000-0000000079a6', 'di@ws.test'),
  ('00000000-0000-4000-8000-0000000079a7', 'ed@ws.test');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000079c1', 'C', '00000000-0000-4000-8000-0000000079a1'),
  ('20000000-0000-4000-8000-0000000079c9', 'Elsewhere', '00000000-0000-4000-8000-0000000079a1');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000079c1', 'T', 't@ws.test', '00000000-0000-4000-8000-0000000079a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000079b1', '20000000-0000-4000-8000-0000000079c1', 'Ada', 'ada@ws.test', '00000000-0000-4000-8000-0000000079a3', 1),
  ('10000000-0000-4000-8000-0000000079b2', '20000000-0000-4000-8000-0000000079c1', 'Bo', 'bo@ws.test', '00000000-0000-4000-8000-0000000079a4', 2),
  ('10000000-0000-4000-8000-0000000079b3', '20000000-0000-4000-8000-0000000079c1', 'Cy', 'cy@ws.test', '00000000-0000-4000-8000-0000000079a5', 3),
  ('10000000-0000-4000-8000-0000000079b4', '20000000-0000-4000-8000-0000000079c1', 'Di', 'di@ws.test', '00000000-0000-4000-8000-0000000079a6', 4),
  ('10000000-0000-4000-8000-0000000079b5', '20000000-0000-4000-8000-0000000079c9', 'Ed', 'ed@ws.test', '00000000-0000-4000-8000-0000000079a7', 1);
insert into projects (id, course_id, title) values
  ('60000000-0000-4000-8000-0000000079f1', '20000000-0000-4000-8000-0000000079c1', 'Bridge'),
  ('60000000-0000-4000-8000-0000000079f2', '20000000-0000-4000-8000-0000000079c1', 'Tower');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000079d1', '20000000-0000-4000-8000-0000000079c1', 'Class');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000079e1', '30000000-0000-4000-8000-0000000079d1', 'Team 1', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000079e1', '10000000-0000-4000-8000-0000000079b1'),
  ('40000000-0000-4000-8000-0000000079e1', '10000000-0000-4000-8000-0000000079b2');
insert into ledger_server_key (digest) values (encode(sha256('secret'), 'hex'))
  on conflict (only_row) do update set digest = excluded.digest;

do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000079a1';
  t   uuid := '00000000-0000-4000-8000-0000000079a2';
  ada uuid := '00000000-0000-4000-8000-0000000079a3';
  bo  uuid := '00000000-0000-4000-8000-0000000079a4';
  cy  uuid := '00000000-0000-4000-8000-0000000079a5';
  di  uuid := '00000000-0000-4000-8000-0000000079a6';
  c   uuid := '20000000-0000-4000-8000-0000000079c1';
  bridge uuid := '60000000-0000-4000-8000-0000000079f1';
  tower  uuid := '60000000-0000-4000-8000-0000000079f2';
  ada_s uuid := '10000000-0000-4000-8000-0000000079b1';
  bo_s  uuid := '10000000-0000-4000-8000-0000000079b2';
  cy_s  uuid := '10000000-0000-4000-8000-0000000079b3';
  di_s  uuid := '10000000-0000-4000-8000-0000000079b4';
  ed_s  uuid := '10000000-0000-4000-8000-0000000079b5';
  s1 uuid := '70000000-0000-4000-8000-000000007901';
  s3 uuid := '70000000-0000-4000-8000-000000007903';
  doc  uuid := '50000000-0000-4000-8000-000000007901';
  note uuid := '50000000-0000-4000-8000-000000007902';
  link uuid := '50000000-0000-4000-8000-000000007903';
  chat uuid := '50000000-0000-4000-8000-000000007904';
  tab  uuid := '50000000-0000-4000-8000-000000007905';
  shot uuid := '80000000-0000-4000-8000-000000007901';
  add_block text := $q$insert into workspace_blocks (id, workspace_id, session_id, kind, x, y, w, h, z, title)
                       values (%L, %L, %L, %L, 10, 20, 400, 300, 1, %L)$q$;
  say    text := 'update workspace_blocks set body = %L where id = %L';
  share  text := 'select share_workspace(%L, %L, %L)';
  unshare text := 'select stop_sharing_workspace(%L, %L, %L)';
  copy   text := 'select (copy_block(%L, %L)).id';
  -- How much of Ada's work somebody reads: workspace, blocks, messages, pictures, files.
  reads text;
  last_row text := $q$select kind || ' ' || detail::text from ledger_events where student_id = %L order by id desc limit 1$q$;
  ada_ws uuid;
  cy_ws  uuid;
  sh uuid;
  copied uuid;
  copied_note uuid;
  path text;
begin
  ada_ws := pg_temp.val(ada, format('select (accept_recording(%L, %L)).id', bridge, s1))::uuid;
  perform pg_temp.ok(ada, format(add_block, doc, ada_ws, s1, 'doc', 'Report'), 'Ada has a doc');
  perform pg_temp.ok(ada, format(say, 'Her words', doc), 'with words in it');
  perform pg_temp.ok(ada, format(add_block, note, ada_ws, s1, 'note', 'Note 1'), 'a note');
  perform pg_temp.ok(ada, format(add_block, link, ada_ws, s1, 'link', 'Link 1'), 'a link');
  perform pg_temp.ok(ada, format(say, 'https://a.test/', link), 'to somewhere');
  perform pg_temp.ok(ada, format(add_block, chat, ada_ws, s1, 'chat', 'Claude chat 1'), 'a chat');
  perform pg_temp.ok(ada, format($q$select * from record_ai_turn('secret', %L, %L, 'Why?', 'Because.', 'm', 10)$q$, chat, s1), 'with a turn in it');
  perform pg_temp.ok(ada, format(add_block, tab, ada_ws, s1, 'tab', 'Shared tab 1'), 'and a shared tab');
  sh := pg_temp.val(ada, format('select (start_tab_share(%L, %L)).id', tab, s1))::uuid;
  path := format('%s/%s/%s/%s.webp', c, ada_ws, sh, shot);
  perform pg_temp.ok(ada, format($q$insert into storage.objects (bucket_id, name, owner_id, metadata) values ('tab-shots', %L, auth.uid()::text, '{"size": 4321}')$q$, path), 'with a file');
  perform pg_temp.ok(ada, format('select keep_tab_shot(%L, %L, 1280, 720)', sh, shot), 'and its picture');
  reads := format($q$select concat_ws(' ',
      (select count(*) from workspaces where id = %1$L), (select count(*) from workspace_blocks where workspace_id = %1$L),
      (select count(*) from ai_messages where block_id = %2$L), (select count(*) from tab_shots where workspace_id = %1$L),
      (select count(*) from storage.objects where name = %3$L), (select count(*) from ledger_events where student_id = %4$L))$q$, ada_ws, chat, path, ada_s);

  -- ---- before
  perform pg_temp.eq(pg_temp.val(bo, reads), '1 5 2 1 1 0', 'Bo, on her team, reads her canvas and none of her ledger');
  perform pg_temp.eq(pg_temp.val(cy, reads), '0 0 0 0 0 0', 'Cy reads nothing');
  perform pg_temp.refused(cy, format(copy, doc, s3), 'and copies nothing', 'isn''t one you can see');

  -- ---- who there is to share with
  perform pg_temp.eq(pg_temp.val(ada, format($q$select string_agg(concat_ws(' ', name, shared), ', ') from workspace_classmates(%L)$q$, ada_ws)),
    'Cy f, Di f', 'Ada is offered her class but herself, her team and other courses');
  perform pg_temp.refused(cy, format('select * from workspace_classmates(%L)', ada_ws), 'only for a workspace of one''s own', 'isn''t your workspace');
  perform pg_temp.eq(pg_temp.val(ada, 'select string_agg(name, '', '' order by name) from students'), 'Ada, Bo', 'and the roster itself is as closed as before');

  -- ---- sharing
  perform pg_temp.refused(cy, format(share, ada_ws, cy_s, s3), 'Cy can''t share Ada''s with himself', 'isn''t your workspace');
  perform pg_temp.refused(bo, format(share, ada_ws, cy_s, s3), 'nor Bo, on her team', 'isn''t your workspace');
  perform pg_temp.refused(o, format(share, ada_ws, cy_s, s3), 'nor the instructor', 'isn''t your workspace');
  perform pg_temp.refused(cy, format('insert into workspace_shares (workspace_id, student_id) values (%L, %L)', ada_ws, cy_s), 'nor by hand', 'permission denied');
  perform pg_temp.refused(ada, format(share, ada_ws, ed_s, s1), 'Ada can''t with another course', 'only share with a classmate');
  perform pg_temp.refused(ada, format(share, ada_ws, ada_s, s1), 'or herself', 'only share with a classmate');
  perform pg_temp.refused(ada, format(share, ada_ws, bo_s, s1), 'or a teammate', 'already see');
  perform pg_temp.ok(ada, format(share, ada_ws, cy_s, s1), 'Ada shares with Cy');
  perform pg_temp.eq(pg_temp.val(ada, format(last_row, ada_s)), format('canvas_shared {"name": "Cy", "student": "%s"}', cy_s), 'which is on her ledger');
  perform pg_temp.ok(ada, format(share, ada_ws, cy_s, s1), 'sharing again');
  perform pg_temp.eq((select count(*)::text from ledger_events where kind = 'canvas_shared' and student_id = ada_s), '1', 'logs nothing more');
  perform pg_temp.eq(pg_temp.val(cy, reads), '1 5 2 1 1 0', 'Cy reads all that Bo does');
  perform pg_temp.eq(pg_temp.val(di, reads), '0 0 0 0 0 0', 'Di still nothing');
  perform pg_temp.eq(pg_temp.val(cy, format('select string_agg(concat_ws('' '', id, name), '','') from shared_with_me(%L)', bridge)), ada_s || ' Ada', 'Cy is told whose it is');
  perform pg_temp.eq(pg_temp.val(cy, format('select count(*) from shared_with_me(%L)', tower)), '0', 'on this project only');
  perform pg_temp.eq(pg_temp.val(cy, 'select string_agg(name, '','') from students'), 'Cy', 'and still reads no roster');
  perform pg_temp.eq(pg_temp.val(ada, format($q$select string_agg(concat_ws(' ', name, shared), ', ') from workspace_classmates(%L)$q$, ada_ws)), 'Cy t, Di f', 'Ada sees who has it');
  perform pg_temp.eq(pg_temp.val(di, 'select count(*) from workspace_shares'), '0', 'and nobody else does');

  -- ---- it is only to read
  perform pg_temp.ok(cy, format(say, 'Cy was here', doc), '(Cy writing in her doc reaches no rows)');
  perform pg_temp.eq((select body from workspace_blocks where id = doc), 'Her words', 'so it says what she wrote');
  perform pg_temp.refused(cy, format(add_block, gen_random_uuid(), ada_ws, s3, 'doc', 'X'), 'he can''t add to it', 'row-level security');
  perform pg_temp.refused(cy, format('select ledger_log(%L, ''block_opened'', %L, %L)', ada_ws, s3, doc), 'or log on her ledger', 'isn''t your workspace');
  perform pg_temp.refused(cy, format($q$select * from record_ai_turn('secret', %L, %L, 'p', 'r', 'm', 1)$q$, chat, s3), 'or ask in her chat', 'isn''t yours');
  perform pg_temp.refused(cy, format(unshare, ada_ws, cy_s, s3), 'or decide who sees it', 'isn''t your workspace');

  -- ---- copying
  perform pg_temp.refused(cy, format(copy, doc, s3), 'nothing to copy onto yet', 'Open your own workspace');
  cy_ws := pg_temp.val(cy, format('select (accept_recording(%L, %L)).id', bridge, s3))::uuid;
  copied := pg_temp.val(cy, format(copy, doc, s3))::uuid;
  perform pg_temp.eq((select concat_ws(' | ', b.workspace_id = cy_ws, b.kind, b.title, b.body, b.x, b.y, b.w, b.h, b.copied_from = doc, b.copied_from_name, b.edit_started_at is null) from workspace_blocks b where id = copied),
    't | doc | Report | Her words | 0 | 0 | 400 | 300 | t | Ada | t', 'Cy''s copy, on his own canvas, says what hers does and where it is from');
  perform pg_temp.eq(pg_temp.val(cy, format(last_row, cy_s)),
    'block_copied ' || jsonb_build_object('block', 'doc', 'x', 0, 'y', 0, 'w', 400, 'h', 300, 'title', 'Report', 'source', doc, 'from', 'Ada')::text, 'as his ledger does');
  perform pg_temp.eq((select count(*)::text from ledger_events where block_id = copied), '1', 'in one row');
  perform pg_temp.eq(pg_temp.val(cy, format('select x.body from ledger_texts x join ledger_events e on e.id = x.event_id where e.block_id = %L', copied)), 'Her words', 'with its words kept for a replay');
  copied_note := pg_temp.val(cy, format(copy, note, s3))::uuid;
  perform pg_temp.eq((select concat_ws(' ', x, y, z) from workspace_blocks where id = copied_note), '424 0 2', 'the next goes beside it, in front');
  perform pg_temp.ok(cy, format(copy, link, s3), 'and a link');
  perform pg_temp.eq((select body from workspace_blocks where workspace_id = cy_ws and kind = 'link'), 'https://a.test/', 'takes its address');
  perform pg_temp.refused(cy, format(copy, chat, s3), 'a chat isn''t copied', 'can be copied');
  perform pg_temp.refused(cy, format(copy, tab, s3), 'nor a shared tab', 'can be copied');
  perform pg_temp.eq((select count(*)::text from ledger_events where student_id = cy_s and kind in ('prompt_sent', 'ai_replied')), '0', 'so no copy looks like Cy asking Claude');
  perform pg_temp.refused(cy, format(copy, copied, s3), 'nor his own block', 'your own canvas');
  perform pg_temp.refused(o, format(copy, doc, s3), 'nor to a canvas the instructor hasn''t got', 'Open your own workspace');
  perform pg_temp.refused(cy, format($q$insert into workspace_blocks (workspace_id, session_id, kind, x, y, w, h, title, copied_from, copied_from_name) values (%L, %L, 'doc', 0, 0, 400, 300, 'X', %L, 'Ada')$q$, cy_ws, s3, doc), 'nobody writes where a block is from', 'permission denied');
  perform pg_temp.refused(cy, format('update workspace_blocks set copied_from = null, copied_from_name = null where id = %L', copied), 'or rubs it out', 'permission denied');
  perform pg_temp.refused(cy, format($q$select ledger_log(%L, 'block_copied', %L, %L)$q$, cy_ws, s3, copied), 'or logs a copy that wasn''t', 'doesn''t take');

  -- ---- the copy is his, the original hers
  perform pg_temp.ok(cy, format(say, 'Her words, and mine', copied), 'Cy goes on from it');
  perform pg_temp.ok(o, format('select ledger_settle(%L)', bridge), '(the ledger is opened)');
  perform pg_temp.eq(pg_temp.val(o, format(last_row, cy_s)), 'doc_edited {"chars": 19, "delta": 10}', 'and is logged for what he added, which the instructor reads');
  perform pg_temp.eq((select body from workspace_blocks where id = doc), 'Her words', 'hers is as it was');
  perform pg_temp.eq(pg_temp.val(bo, format('select (copy_block(%L, %L)).copied_from_name from accept_recording(%L, %L)', note, s3, bridge, s3)), 'Ada', 'a teammate copies too');

  -- ---- taking it back
  perform pg_temp.ok(ada, format(unshare, ada_ws, cy_s, s1), 'Ada takes it back');
  perform pg_temp.eq(pg_temp.val(ada, format(last_row, ada_s)), format('canvas_unshared {"name": "Cy", "student": "%s"}', cy_s), 'which is on her ledger');
  perform pg_temp.ok(ada, format(unshare, ada_ws, cy_s, s1), 'taking it back again');
  perform pg_temp.eq((select count(*)::text from ledger_events where kind = 'canvas_unshared'  and student_id = ada_s), '1', 'logs nothing more');
  perform pg_temp.eq(pg_temp.val(cy, reads), '0 0 0 0 0 0', 'Cy reads nothing of hers');
  perform pg_temp.eq(pg_temp.val(cy, format('select count(*) from shared_with_me(%L)', bridge)), '0', 'and is told of none');
  perform pg_temp.refused(cy, format(copy, doc, s3), 'and can copy no more', 'isn''t one you can see');
  perform pg_temp.eq(pg_temp.val(cy, format('select body from workspace_blocks where id = %L', copied)), 'Her words, and mine', 'but keeps what he copied');
  perform pg_temp.eq(pg_temp.val(bo, reads), '1 5 2 1 1 0', 'Bo reads as before');
  perform pg_temp.eq(pg_temp.val(t, format('select count(*) from workspaces where id = %L', ada_ws)), '1', 'and so do the staff');
  perform pg_temp.ok(ada, format(share, ada_ws, cy_s, s1), 'Ada shares with Cy again');
  perform pg_temp.eq(pg_temp.val(cy, reads), '1 5 2 1 1 0', 'and he reads it again');

  -- ---- Ada goes, then the project
  perform pg_temp.ok(o, format('delete from students where id = %L', ada_s), 'the instructor takes Ada off the roster');
  perform pg_temp.eq(pg_temp.val(cy, format('select count(*) from shared_with_me(%L)', bridge)), '0', 'her canvas is shared no more');
  perform pg_temp.eq(pg_temp.val(cy, format('select copied_from_name from workspace_blocks where id = %L', copied)), 'Ada', 'Cy''s copy still says it was hers');
  perform pg_temp.ok(o, format('delete from projects where id = %L', bridge), 'the instructor deletes the project');
  perform pg_temp.eq(pg_temp.val(o, format($q$select string_agg(concat_ws(' ', kind, detail ->> 'title', detail ->> 'from', detail ->> 'name'), ', ' order by id) from ledger_events where project_id = %L and kind in ('canvas_shared', 'canvas_unshared', 'block_copied')$q$, bridge)),
    'canvas_shared Cy, block_copied Report Ada, block_copied Note 1 Ada, block_copied Link 1 Ada, block_copied Note 1 Ada, canvas_unshared Cy, canvas_shared Cy', 'and all of it is still on the record');
end $$;

rollback;
