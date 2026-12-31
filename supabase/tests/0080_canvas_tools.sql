-- What 0080 promises: a stroke of the pen is a block only its own student draws,
-- whole, and never changes; a removed block can be put back and nothing else
-- can be done to it; both are on the ledger with what a replay needs; a doc
-- holds as much as the editor writes; and a picture in a doc is added only by
-- the workspace's student and read only by the course.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0080_canvas_tools.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0080. Everything runs in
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
  ('00000000-0000-4000-8000-0000000080a1', 'o@ws.test'),
  ('00000000-0000-4000-8000-0000000080a2', 't@ws.test'),
  ('00000000-0000-4000-8000-0000000080a3', 'ada@ws.test'),
  ('00000000-0000-4000-8000-0000000080a4', 'bo@ws.test'),
  ('00000000-0000-4000-8000-0000000080a5', 'cy@ws.test'),
  ('00000000-0000-4000-8000-0000000080a6', 'di@ws.test'),
  ('00000000-0000-4000-8000-0000000080a7', 'ed@ws.test');
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000080c1', 'C', '00000000-0000-4000-8000-0000000080a1'),
  ('20000000-0000-4000-8000-0000000080c9', 'Elsewhere', '00000000-0000-4000-8000-0000000080a1');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000080c1', 'T', 't@ws.test', '00000000-0000-4000-8000-0000000080a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000080b1', '20000000-0000-4000-8000-0000000080c1', 'Ada', 'ada@ws.test', '00000000-0000-4000-8000-0000000080a3', 1),
  ('10000000-0000-4000-8000-0000000080b2', '20000000-0000-4000-8000-0000000080c1', 'Bo', 'bo@ws.test', '00000000-0000-4000-8000-0000000080a4', 2),
  ('10000000-0000-4000-8000-0000000080b3', '20000000-0000-4000-8000-0000000080c1', 'Cy', 'cy@ws.test', '00000000-0000-4000-8000-0000000080a5', 3),
  ('10000000-0000-4000-8000-0000000080b4', '20000000-0000-4000-8000-0000000080c1', 'Di', 'di@ws.test', '00000000-0000-4000-8000-0000000080a6', 4),
  ('10000000-0000-4000-8000-0000000080b5', '20000000-0000-4000-8000-0000000080c9', 'Ed', 'ed@ws.test', '00000000-0000-4000-8000-0000000080a7', 1);
insert into projects (id, course_id, title) values
  ('60000000-0000-4000-8000-0000000080f1', '20000000-0000-4000-8000-0000000080c1', 'Bridge'),
  ('60000000-0000-4000-8000-0000000080f2', '20000000-0000-4000-8000-0000000080c1', 'Tower');
insert into team_sets (id, course_id, name) values
  ('30000000-0000-4000-8000-0000000080d1', '20000000-0000-4000-8000-0000000080c1', 'Class');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000080e1', '30000000-0000-4000-8000-0000000080d1', 'Team 1', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000080e1', '10000000-0000-4000-8000-0000000080b1'),
  ('40000000-0000-4000-8000-0000000080e1', '10000000-0000-4000-8000-0000000080b2');
insert into ledger_server_key (digest) values (encode(sha256('secret'), 'hex'))
  on conflict (only_row) do update set digest = excluded.digest;

do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000080a1';
  ada uuid := '00000000-0000-4000-8000-0000000080a3';
  bo  uuid := '00000000-0000-4000-8000-0000000080a4';
  cy  uuid := '00000000-0000-4000-8000-0000000080a5';
  ed  uuid := '00000000-0000-4000-8000-0000000080a7';
  bridge uuid := '60000000-0000-4000-8000-0000000080f1';
  ada_s uuid := '10000000-0000-4000-8000-0000000080b1';
  s1 uuid := '70000000-0000-4000-8000-000000008001';
  s2 uuid := '70000000-0000-4000-8000-000000008002';
  doc  uuid := '50000000-0000-4000-8000-000000008001';
  tiny uuid := '50000000-0000-4000-8000-000000008002';
  pic  uuid := '80000000-0000-4000-8000-000000008001';
  add_block text := $q$insert into workspace_blocks (id, workspace_id, session_id, kind, x, y, w, h, z, title)
                       values (%L, %L, %L, %L, 10, 20, 400, 300, 1, %L)$q$;
  draw text := 'select (draw_ink(%L, %L, 5, 6, %s, %s, %L)).id';
  last_row text := $q$select kind || ' ' || detail::text from ledger_events where student_id = %L order by id desc limit 1$q$;
  put_file text := $q$insert into storage.objects (bucket_id, name, owner_id, metadata) values ('doc-pictures', %L, auth.uid()::text, '{"size": 4321}')$q$;
  sees_file text := $q$select count(*) from storage.objects where bucket_id = 'doc-pictures' and name = %L$q$;
  -- An update that touches no row is not an error, so these make it one.
  must_change text := $q$do $do$ begin %s; if not found then raise exception 'no row was changed'; end if; end $do$ $q$;
  ada_ws uuid;
  bo_ws  uuid;
  cy_ws  uuid;
  cy_s uuid := '10000000-0000-4000-8000-0000000080b3';
  ink uuid;
  path text;
begin
  ada_ws := pg_temp.val(ada, format('select (accept_recording(%L, %L)).id', bridge, s1))::uuid;
  bo_ws := pg_temp.val(bo, format('select (accept_recording(%L, %L)).id', bridge, s1))::uuid;
  perform pg_temp.ok(ada, format(add_block, doc, ada_ws, s1, 'doc', 'Report'), 'Ada has a doc');

  -- ---- drawing
  ink := pg_temp.val(ada, format(draw, ada_ws, s1, 30, 2, 'M0 0 L30 2'))::uuid;
  perform pg_temp.eq(pg_temp.val(ada, format('select concat_ws(%L, kind, title, x, y, w, h, z, body) from workspace_blocks where id = %L', ' ', ink)),
    'ink Drawing 5 6 30 2 2 M0 0 L30 2', 'Ada draws a stroke, in front of her doc');
  perform pg_temp.eq(pg_temp.val(ada, format(last_row, ada_s)),
    'block_added {"h": 2, "w": 30, "x": 5, "y": 6, "path": "M0 0 L30 2", "block": "ink"}', 'and its row carries the line');
  perform pg_temp.eq(pg_temp.val(bo, format('select body from workspace_blocks where id = %L', ink)), 'M0 0 L30 2', 'Bo, on her team, sees it');
  perform pg_temp.refused(bo, format(draw, ada_ws, s1, 30, 2, 'M0 0 L30 2'), 'he can''t draw on her canvas', 'isn''t your workspace');
  perform pg_temp.refused(ada, format(draw, ada_ws, s1, 30, 2, 'M0 0'), 'a stroke is at least two points', 'body_check');
  perform pg_temp.refused(ada, format(draw, ada_ws, s1, 30, 2, 'M0 0 L30 2 Z<script>'), 'and nothing but points', 'body_check');
  perform pg_temp.refused(ada, format(add_block, gen_random_uuid(), ada_ws, s1, 'ink', 'Drawing'), 'she can''t make one with no line', 'body_check');
  perform pg_temp.refused(ada, format('update workspace_blocks set body = %L where id = %L', 'M0 0 L1 1', ink), 'or redraw one');
  perform pg_temp.ok(ada, format(add_block, tiny, ada_ws, s1, 'note', 'Tiny'), 'she adds a note');
  perform pg_temp.refused(ada, format('update workspace_blocks set w = 10 where id = %L', tiny), 'which can''t be as small as a stroke', 'w_check');

  -- ---- removing, and putting back
  perform pg_temp.ok(ada, format('update workspace_blocks set removed_at = now(), session_id = %L where id = %L', s1, ink), 'she undoes the stroke');
  perform pg_temp.eq(pg_temp.val(ada, format(last_row, ada_s)), 'block_removed {}', 'which is a removal');
  perform pg_temp.refused(ada, format('update workspace_blocks set removed_at = null, x = 99 where id = %L', ink), 'it can''t come back somewhere else', 'was removed');
  perform pg_temp.refused(ada, format('update workspace_blocks set x = 99 where id = %L', ink), 'or be moved while it is gone', 'was removed');
  perform pg_temp.refused(bo, format(must_change, format('update workspace_blocks set removed_at = null where id = %L', ink)), 'Bo can''t put it back', 'no row was changed');
  perform pg_temp.ok(ada, format('update workspace_blocks set removed_at = null, session_id = %L where id = %L', s2, ink), 'she redoes it');
  perform pg_temp.eq(pg_temp.val(ada, format(last_row, ada_s)),
    'block_restored {"h": 2, "w": 30, "x": 5, "y": 6, "block": "ink"}', 'which is on the ledger as put back');
  perform pg_temp.eq(pg_temp.val(ada, format('select session_id from ledger_events where student_id = %L order by id desc limit 1', ada_s)), s2::text, 'under the sitting that did it');
  perform pg_temp.eq(pg_temp.val(ada, format('select count(*) from workspace_blocks where id = %L and removed_at is null and body = %L', ink, 'M0 0 L30 2')), '1', 'as it was');
  perform pg_temp.ok(ada, format('update workspace_blocks set x = 40 where id = %L', ink), 'and it can be moved again');

  -- ---- a doc as long as the editor writes
  perform pg_temp.ok(ada, format('update workspace_blocks set body = repeat(%L, 600000) where id = %L', 'a', doc), 'a doc holds 600,000 characters');
  perform pg_temp.refused(ada, format('update workspace_blocks set body = repeat(%L, 600001) where id = %L', 'a', doc), 'and no more', 'body_check');

  -- ---- pictures in a doc
  path := format('%s/%s.jpg', ada_ws, pic);
  perform pg_temp.refused(bo, format(put_file, path), 'Bo can''t add a picture under Ada''s workspace', 'row-level security');
  perform pg_temp.refused(ada, format(put_file, format('%s/../%s.jpg', ada_ws, pic)), 'a name that isn''t a picture''s is refused', 'row-level security');
  perform pg_temp.refused(ada, format(put_file, format('%s/%s.svg', ada_ws, pic)), 'and so is a kind that isn''t a picture', 'row-level security');
  perform pg_temp.ok(ada, format(put_file, path), 'Ada adds one');
  perform pg_temp.eq(pg_temp.val(ada, format(sees_file, path)), '1', 'she reads it');
  perform pg_temp.eq(pg_temp.val(bo, format(sees_file, path)), '1', 'so does Bo, on her team');
  perform pg_temp.eq(pg_temp.val(cy, format(sees_file, path)), '0', 'Cy, in her class and not on her team, doesn''t');
  perform pg_temp.eq(pg_temp.val(cy, $q$select count(*) from storage.objects where bucket_id = 'doc-pictures'$q$), '0', 'and a list of the bucket shows him nothing');
  perform pg_temp.ok(ada, format('update workspace_blocks set body = %L where id = %L', '{"path":"' || path || '"}', doc), 'Ada puts it in her doc');
  cy_ws := pg_temp.val(cy, format('select (accept_recording(%L, %L)).id', bridge, s1))::uuid;
  perform pg_temp.ok(ada, format('select share_workspace(%L, %L, %L)', ada_ws, cy_s, s1), 'she shares her canvas with Cy');
  perform pg_temp.eq(pg_temp.val(cy, format(sees_file, path)), '1', 'now he reads it');
  perform pg_temp.ok(cy, format('select copy_block(%L, %L)', doc, s1), 'he copies her doc');
  perform pg_temp.ok(ada, format('select stop_sharing_workspace(%L, %L, %L)', ada_ws, cy_s, s1), 'she stops sharing');
  perform pg_temp.eq(pg_temp.val(cy, format(sees_file, path)), '1', 'his copy keeps its picture');
  perform pg_temp.ok(cy, format('update workspace_blocks set removed_at = now(), session_id = %L where workspace_id = %L', s1, cy_ws), 'he removes the copy');
  perform pg_temp.eq(pg_temp.val(o, format(sees_file, path)), '1', 'and the instructor');
  perform pg_temp.eq(pg_temp.val(ed, format(sees_file, path)), '0', 'Ed, on another course, doesn''t');
  perform pg_temp.refused(cy, format(must_change, format('delete from storage.objects where name = %L', path)), 'and nobody takes it away');
end $$;

rollback;
