-- What 0078 promises: a student shares a tab in a block of their own and nobody
-- else's; a picture is kept only when its file is there, with the size the bucket
-- has; the database writes started, stopped and refused, and counts; a share ends
-- when the student stops, leaves, removes the block, shares again or goes quiet;
-- the team, the staff and the student read the pictures; nobody changes one; and
-- the pictures outlive the student and the project, but not the course.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0078_shared_tab.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0078. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.
--
-- On course C, Ada and Bo are Team 1 and Cy is on no team. O owns it and T is a
-- TF. X is an instructor somewhere else.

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
  ('00000000-0000-4000-8000-0000000078a1', 'o@st.test'),
  ('00000000-0000-4000-8000-0000000078a2', 't@st.test'),
  ('00000000-0000-4000-8000-0000000078a3', 'ada@st.test'),
  ('00000000-0000-4000-8000-0000000078a4', 'bo@st.test'),
  ('00000000-0000-4000-8000-0000000078a9', 'x@st.test');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000078a5', 'cy@st.test');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000078c1', 'C', '00000000-0000-4000-8000-0000000078a1'),
  ('20000000-0000-4000-8000-0000000078c9', 'Elsewhere', '00000000-0000-4000-8000-0000000078a9');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000078c1', 'T', 't@st.test', '00000000-0000-4000-8000-0000000078a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000078b1', '20000000-0000-4000-8000-0000000078c1', 'Ada', 'ada@st.test',
   '00000000-0000-4000-8000-0000000078a3', 1),
  ('10000000-0000-4000-8000-0000000078b2', '20000000-0000-4000-8000-0000000078c1', 'Bo', 'bo@st.test',
   '00000000-0000-4000-8000-0000000078a4', 2);
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000078b3', '20000000-0000-4000-8000-0000000078c1', 'Cy', 'cy@st.test',
   '00000000-0000-4000-8000-0000000078a5', 3);
insert into projects (id, course_id, title) values
  ('60000000-0000-4000-8000-0000000078f1', '20000000-0000-4000-8000-0000000078c1', 'Bridge'),
  ('60000000-0000-4000-8000-0000000078f2', '20000000-0000-4000-8000-0000000078c1', 'Tower');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000078d1', '20000000-0000-4000-8000-0000000078c1', 'Class');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000078e1', '30000000-0000-4000-8000-0000000078d1', 'Team 1', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000078e1', '10000000-0000-4000-8000-0000000078b1'),
  ('40000000-0000-4000-8000-0000000078e1', '10000000-0000-4000-8000-0000000078b2');

do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000078a1';
  t   uuid := '00000000-0000-4000-8000-0000000078a2';
  ada uuid := '00000000-0000-4000-8000-0000000078a3';
  bo  uuid := '00000000-0000-4000-8000-0000000078a4';
  cy  uuid := '00000000-0000-4000-8000-0000000078a5';
  x   uuid := '00000000-0000-4000-8000-0000000078a9';
  c   uuid := '20000000-0000-4000-8000-0000000078c1';
  bridge uuid := '60000000-0000-4000-8000-0000000078f1';
  ada_s uuid := '10000000-0000-4000-8000-0000000078b1';
  bo_s  uuid := '10000000-0000-4000-8000-0000000078b2';
  s1  uuid := '70000000-0000-4000-8000-000000007801';
  s2  uuid := '70000000-0000-4000-8000-000000007802';
  tab uuid := '50000000-0000-4000-8000-000000007801';
  doc uuid := '50000000-0000-4000-8000-000000007802';
  tab2 uuid := '50000000-0000-4000-8000-000000007803';
  bo_tab uuid := '50000000-0000-4000-8000-000000007804';
  shot uuid := '80000000-0000-4000-8000-000000007801';
  shot2 uuid := '80000000-0000-4000-8000-000000007802';
  add_block text := $q$insert into workspace_blocks (id, workspace_id, session_id, kind, x, y, w, h, z, title)
                       values (%L, %L, %L, %L, 10, 20, 400, 300, 1, %L)$q$;
  -- What the storage server does with an upload, as the person sending it.
  send text := $q$insert into storage.objects (bucket_id, name, owner_id, metadata) values ('tab-shots', %L, auth.uid()::text, '{"size": 4321}')$q$;
  keep text := 'select keep_tab_shot(%L, %L, 1280, 720)';
  start text := 'select (start_tab_share(%L, %L)).id';
  shots text := 'select count(*) from tab_shots';
  files text := 'select count(*) from storage.objects where bucket_id = ''tab-shots''';
  -- Ada's last row about sharing.
  said text := format($q$select kind || ' ' || (detail - 'share')::text from ledger_events where student_id = %L and kind like 'share%%' order by id desc limit 1$q$, ada_s);
  ws uuid;
  bo_ws uuid;
  sh uuid;
  was uuid;
  folder text;
begin
  ws := pg_temp.val(ada, format('select (accept_recording(%L, %L)).id', bridge, s1))::uuid;
  bo_ws := pg_temp.val(bo, format('select (accept_recording(%L, %L)).id', bridge, s2))::uuid;
  perform pg_temp.ok(ada, format(add_block, tab, ws, s1, 'tab', 'Shared tab 1'), 'Ada adds a shared tab');
  perform pg_temp.ok(ada, format(add_block, doc, ws, s1, 'doc', 'Doc 1'), 'and a doc');
  perform pg_temp.ok(bo, format(add_block, bo_tab, bo_ws, s2, 'tab', 'Shared tab 1'), 'Bo adds one of his own');
  perform pg_temp.refused(ada, format('update workspace_blocks set body = ''x'' where id = %L', tab), 'a shared tab has no text', 'check');

  -- ---- starting
  perform pg_temp.refused(bo, format(start, tab, s2), 'Bo can''t share in Ada''s block', 'isn''t yours');
  perform pg_temp.refused(o, format(start, tab, s2), 'nor can the instructor', 'isn''t yours');
  perform pg_temp.refused(ada, format(start, doc, s1), 'nor can Ada in a doc', 'isn''t yours');
  sh := pg_temp.val(ada, format(start, tab, s1))::uuid;
  perform pg_temp.eq(pg_temp.val(ada, said), 'share_started {}', 'Ada''s share is on the ledger');
  perform pg_temp.eq((select detail ->> 'share' from ledger_events where student_id = ada_s order by id desc limit 1), sh::text, 'and names the share');
  folder := format('%s/%s/%s/', c, ws, sh);

  -- ---- a picture: the file, then its row
  perform pg_temp.refused(ada, format(keep, sh, shot), 'no row for a file that isn''t there', 'hasn''t been sent');
  perform pg_temp.refused(bo, format(send, folder || shot || '.webp'), 'Bo can''t send a file into Ada''s share', 'row-level security');
  perform pg_temp.refused(ada, format(send, folder || 'x.webp'), 'Ada can''t under another kind of name', 'row-level security');
  perform pg_temp.refused(ada, format(send, format('%s/%s/%s/%s.webp', c, bo_ws, sh, shot)), 'nor in Bo''s folder', 'row-level security');
  perform pg_temp.ok(ada, format(send, folder || shot || '.webp'), 'she can under her own share');
  perform pg_temp.refused(bo, format(keep, sh, shot), 'Bo can''t add the row for it', 'isn''t yours');
  perform pg_temp.ok(ada, format(keep, sh, shot), 'Ada can');
  perform pg_temp.ok(ada, format(keep, sh, shot), 'and sending it twice');
  perform pg_temp.eq((select concat_ws(' ', count(*), min(bytes), bool_and(path = folder || shot || '.webp')) from tab_shots where share_id = sh),
    '1 4321 t', 'leaves one, with the size the bucket has');
  perform pg_temp.refused(ada, format('insert into tab_shots select gen_random_uuid(), course_id, project_id, student_id, workspace_id, %L, share_id, session_id, now(), ''p'', 1, 1, 1 from tab_shots', bo_tab),
    'nobody writes a row straight in', 'permission denied');
  perform pg_temp.refused(ada, 'select * from tab_shares', 'or reads the shares', 'permission denied');

  -- ---- who sees it
  perform pg_temp.eq(pg_temp.val(ada, shots) || pg_temp.val(ada, files), '11', 'Ada reads the picture and its file');
  perform pg_temp.eq(pg_temp.val(bo, shots) || pg_temp.val(bo, files), '11', 'so does Bo, on her team');
  perform pg_temp.eq(pg_temp.val(o, shots) || pg_temp.val(o, files), '11', 'and the instructor');
  perform pg_temp.eq(pg_temp.val(t, shots) || pg_temp.val(t, files), '11', 'and the TF');
  perform pg_temp.eq(pg_temp.val(cy, shots) || pg_temp.val(cy, files), '00', 'Cy, on another team, doesn''t');
  perform pg_temp.eq(pg_temp.val(x, shots) || pg_temp.val(x, files), '00', 'nor another course''s instructor');

  -- ---- nobody changes it
  perform pg_temp.refused(ada, 'delete from tab_shots', 'Ada can''t delete a picture', 'permission denied');
  perform pg_temp.refused(ada, 'update tab_shots set taken_at = now()', 'or change one', 'permission denied');
  perform pg_temp.refused(o, 'delete from tab_shots', 'nor can the instructor', 'permission denied');
  perform pg_temp.ok(ada, 'update storage.objects set metadata = ''{"size": 1}'' where bucket_id = ''tab-shots''', '(writing over the file reaches no rows)');
  perform pg_temp.eq((select metadata ->> 'size' from storage.objects where name = folder || shot || '.webp'), '4321', 'so the file is as it was');

  -- ---- stopping
  update tab_shares set started_at = now() - interval '95 seconds' where id = sh;
  perform pg_temp.refused(bo, format('select stop_tab_share(%L)', sh), 'Bo can''t stop it', 'isn''t yours');
  perform pg_temp.ok(ada, format('select stop_tab_share(%L)', sh), 'Ada stops');
  perform pg_temp.eq(pg_temp.val(ada, said), 'share_stopped {"seconds": 95, "pictures": 1}', 'with how long and how many');
  perform pg_temp.ok(ada, format('select stop_tab_share(%L)', sh), 'stopping again');
  perform pg_temp.eq((select count(*)::text from ledger_events where student_id = ada_s and kind = 'share_stopped'), '1', 'logs nothing more');
  perform pg_temp.refused(ada, format(send, folder || shot2 || '.webp'), 'no file goes in after that', 'row-level security');
  perform pg_temp.refused(ada, format(keep, sh, shot2), 'and no row', 'no longer shared');
  perform pg_temp.eq(pg_temp.val(ada, format('select touch_tab_share(%L)', sh)), 'ended', 'the page is told it ended');

  -- ---- the wrong thing picked
  perform pg_temp.refused(bo, format('select refuse_tab_share(%L, %L, ''window'')', tab, s2), 'Bo can''t log that for Ada', 'isn''t yours');
  perform pg_temp.ok(ada, format('select refuse_tab_share(%L, %L, ''monitor'')', tab, s1), 'Ada picks her whole screen');
  perform pg_temp.eq(pg_temp.val(ada, said), 'share_refused {"picked": "monitor"}', 'which is on the ledger');

  -- ---- none of it through the door for looking at things
  perform pg_temp.refused(ada, format('select ledger_log(%L, ''share_started'', %L, %L)', ws, s1, tab), 'ledger_log takes no start', 'doesn''t take');
  perform pg_temp.refused(ada, format('select ledger_log(%L, ''share_stopped'', %L, %L)', ws, s1, tab), 'and no stop', 'doesn''t take');
  perform pg_temp.refused(ada, format('select end_tab_share(%L)', sh), 'and what writes one isn''t hers to call', 'permission denied');

  -- ---- shared again from another window
  sh := pg_temp.val(ada, format(start, tab, s1))::uuid;
  was := sh;
  sh := pg_temp.val(ada, format(start, tab, s2))::uuid;
  perform pg_temp.eq((select string_agg(kind, ' ' order by id) from (select * from ledger_events where student_id = ada_s order by id desc limit 3) e),
    'share_started share_stopped share_started', 'sharing in a block again stops the share before');
  perform pg_temp.eq(pg_temp.val(ada, format('select touch_tab_share(%L)', was)), 'replaced', 'whose page is told so');
  perform pg_temp.eq(pg_temp.val(ada, format('select touch_tab_share(%L)', sh)), 'open', 'and the new one goes on');

  -- ---- a page that went quiet
  update tab_shares set started_at = now() - interval '10 minutes', seen_at = now() - interval '5 minutes' where id = sh;
  perform pg_temp.ok(o, format('select ledger_settle(%L)', bridge), 'the instructor opens the ledger');
  perform pg_temp.eq(pg_temp.val(ada, said), 'share_stopped {"seconds": 300, "pictures": 0}', 'and a share silent for 5 minutes is over');
  perform pg_temp.eq((select (occurred_at = now() - interval '5 minutes')::text from ledger_events where student_id = ada_s and kind = 'share_stopped' order by id desc limit 1),
    'true', 'at the time it was last heard from');
  sh := pg_temp.val(ada, format(start, tab, s1))::uuid;
  perform pg_temp.ok(o, format('select ledger_settle(%L)', bridge), 'the ledger opened again');
  perform pg_temp.eq(pg_temp.val(ada, said), 'share_started {}', 'leaves a live one alone');

  -- ---- leaving, and removing the block
  perform pg_temp.ok(ada, format('select ledger_log(%L, ''session_ended'', %L)', ws, s2), 'another sitting leaves');
  perform pg_temp.eq(pg_temp.val(ada, said), 'share_started {}', 'and this one''s share goes on');
  perform pg_temp.ok(ada, format('select ledger_log(%L, ''session_ended'', %L)', ws, s1), 'this one leaves');
  perform pg_temp.eq(pg_temp.val(ada, said), 'share_stopped {"seconds": 0, "pictures": 0}', 'and its share stops');
  perform pg_temp.ok(ada, format(add_block, tab2, ws, s1, 'tab', 'Shared tab 2'), '(a second one)');
  perform pg_temp.val(ada, format(start, tab2, s1));
  perform pg_temp.ok(ada, format('update workspace_blocks set removed_at = now() where id = %L', tab2), 'she removes a block being shared in');
  perform pg_temp.eq((select string_agg(kind, ' ' order by id) from (select * from ledger_events where student_id = ada_s order by id desc limit 2) e),
    'share_stopped block_removed', 'which stops it first');
  perform pg_temp.refused(ada, format(start, tab2, s1), 'and it can''t be shared in again', 'was removed');

  -- ---- Ada goes, then the project, then the course
  perform pg_temp.val(ada, format(start, tab, s1));
  perform pg_temp.ok(o, format('delete from students where id = %L', ada_s), 'the instructor takes Ada off the roster while she shares');
  perform pg_temp.eq(pg_temp.val(o, said), 'share_stopped {"seconds": 0, "pictures": 0}', 'the record says it stopped');
  perform pg_temp.eq(pg_temp.val(o, shots) || pg_temp.val(o, files), '11', 'her picture stays, for the staff');
  perform pg_temp.eq(pg_temp.val(ada, shots) || pg_temp.val(ada, files), '00', 'and not for her');
  perform pg_temp.eq(pg_temp.val(bo, shots) || pg_temp.val(bo, files), '00', 'or Bo, her canvas gone');
  sh := pg_temp.val(bo, format(start, bo_tab, s2))::uuid;
  perform pg_temp.ok(bo, format(send, format('%s/%s/%s/%s.webp', c, bo_ws, sh, shot2)), 'Bo shares too');
  perform pg_temp.ok(bo, format(keep, sh, shot2), 'and a picture is kept');
  perform pg_temp.ok(o, format('delete from projects where id = %L', bridge), 'the instructor deletes the project');
  perform pg_temp.eq(pg_temp.val(o, shots) || pg_temp.val(o, files), '22', 'both pictures stay');
  perform pg_temp.eq(pg_temp.val(bo, shots) || pg_temp.val(bo, files), '11', 'Bo still reads his own');
  perform pg_temp.eq((select detail ->> 'pictures' from ledger_events where student_id = bo_s and kind = 'share_stopped'), '1', 'and his share is closed');
  perform pg_temp.ok(o, format('delete from courses where id = %L', c), 'the instructor deletes the course');
  perform pg_temp.eq((select count(*)::text from tab_shots where course_id = c) || (select count(*)::text from tab_shares where course_id = c), '00', 'and the pictures go with it');
end $$;

rollback;
