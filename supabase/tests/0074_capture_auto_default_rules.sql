-- What 0074 promises about Collage Capture's automatic recording: it is on
-- by default. While the student has saved no choice, the extension may fill in
-- the team's Claude Project it picked out, with automatic recording on; that
-- pick never replaces a project on file and never undoes a choice (switching
-- it off, or "Not chosen"); unlinking keeps the choice for the next link of
-- the same enrolment; linking for another enrolment of the same account starts
-- from the defaults; and what may be recorded without the student is unchanged.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0074_capture_auto_default_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0074. Everything runs in
-- one transaction that is rolled back. The student acts as `authenticated`
-- with their JWT claims; the extension as `anon`, as the API routes call it.

\set ON_ERROR_STOP 1
begin;

-- --------------------------------------------------------------- harness
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;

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
  if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
  execute q;
  perform pg_temp.as_admin();
  raise notice 'ok    %', label;
exception when others then
  perform pg_temp.as_admin();
  raise exception 'FAIL  % — unexpected error: %', label, sqlerrm;
end $$;

/** Refused, for this person (null: the database owner, which RLS doesn't apply to). */
create function pg_temp.refused(uid uuid, q text, label text, want text default null) returns void
language plpgsql as $$
declare got text;
begin
  begin
    if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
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

/** A scalar query's answer, as this person (null: the database owner). */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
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
-- O owns C1 and C2. U is a student in both: on Team 1 in C1, on Team 4 in C2.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'o@rules.test'),
  ('a0000000-0000-4000-8000-000000000005', 'u@rules.test');
insert into courses (id, name, owner_id) values
  ('c0000000-0000-4000-8000-000000000001', 'C1', 'a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002', 'C2', 'a0000000-0000-4000-8000-000000000001');
insert into students (id, course_id, name, email, user_id, position) values
  ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'U', 'u@rules.test',
   'a0000000-0000-4000-8000-000000000005', 1),
  ('b0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002', 'U', 'u@rules.test',
   'a0000000-0000-4000-8000-000000000005', 1);
insert into team_sets (id, course_id, name) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Now'),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'Now');
insert into teams (id, team_set_id, name, position) values
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Team 1', 0),
  ('e0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002', 'Team 4', 0);
insert into team_members (team_id, student_id) values
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004');
update courses set current_team_set_id = 'd0000000-0000-4000-8000-000000000001'
 where id = 'c0000000-0000-4000-8000-000000000001';
update courses set current_team_set_id = 'd0000000-0000-4000-8000-000000000002'
 where id = 'c0000000-0000-4000-8000-000000000002';

-- A chat as the browser sends it, from a claude.ai export.
create function pg_temp.chat(conv text, title text, msgs jsonb) returns jsonb language sql as $$
  select jsonb_build_object('claude_conversation_id', conv, 'title', title, 'started_at', '2027-01-20T10:00:00Z', 'messages', msgs);
$$;
create function pg_temp.msg(id text, role text, minute int, body text) returns jsonb language sql as $$
  select jsonb_build_object('claude_message_id', id, 'role', role,
    'sent_at', format('2027-01-20T10:%s:00Z', lpad(minute::text, 2, '0')), 'text', body);
$$;

/** Refused for the extension (anon), optionally for a given reason. */
create function pg_temp.anon_refused(q text, label text, want text default null) returns void
language plpgsql as $$
declare got text;
begin
  begin
    perform pg_temp.as_anon();
    execute q;
    got := null;
  exception when others then
    got := sqlstate || ' ' || sqlerrm;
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

/** A scalar answer, as the extension (anon). */
create function pg_temp.anon_val(q text) returns text language plpgsql as $$
declare r text;
begin
  perform pg_temp.as_anon();
  execute q into r;
  perform pg_temp.as_admin();
  return r;
end $$;

/** The extension's settings call: project, name, auto, and whether it is the extension's own pick. */
create function pg_temp.settings(tok text, pid text, pname text, auto boolean, guess boolean) returns jsonb
language plpgsql as $$
begin
  return pg_temp.anon_val(format($q$select capture_device_settings(%L, %L, %L, %L, null, %L)::text$q$, tok, pid, pname, auto, guess))::jsonb;
end $$;

/** Link the extension for one enrolment of U. */
create function pg_temp.link_for(sid text) returns text language plpgsql as $$
declare code text;
begin
  code := pg_temp.val('a0000000-0000-4000-8000-000000000005', format($q$select capture_new_link_code(%L)->>'code'$q$, sid));
  return pg_temp.anon_val(format($q$select capture_link(%L, '0.3.0')->>'token'$q$, code));
end $$;

-- ------------------------------------------------------------ the checks
do $$
declare
  u    uuid := 'a0000000-0000-4000-8000-000000000005';
  sid1 text := 'b0000000-0000-4000-8000-000000000001';
  sid4 text := 'b0000000-0000-4000-8000-000000000004';
  tok  text;
  res  jsonb;
  pricing jsonb;
  later jsonb;
begin
  pricing := pg_temp.chat('conv-pricing', 'Pricing tiers', jsonb_build_array(
    pg_temp.msg('m-a1', 'student', 1, 'Compare the three Zendesk pricing tiers.'),
    pg_temp.msg('m-a2', 'claude', 2, 'Suite Team, Suite Growth and Suite Professional differ in seats and automation.')));
  later := pg_temp.chat('conv-later', 'Interview notes', jsonb_build_array(
    pg_temp.msg('m-b1', 'student', 1, 'Summarise the support-lead interview.')));

  perform pg_temp.eq((select count(*)::text from pg_proc where proname = 'capture_device_settings'), '1',
    'there is one settings function (the old one is gone, so calls aren''t ambiguous)');

  -- A first link: nothing chosen yet.
  tok := pg_temp.link_for(sid1);
  res := pg_temp.settings(tok, null, null, true, true);
  perform pg_temp.eq(res::text, '{"chosen": false, "claude_project_id": null, "auto_include_project": false, "claude_project_name": null}'::jsonb::text,
    'before anything is chosen: no project, so nothing is recorded on its own yet');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-1')$q$, tok, pricing),
    'and a new chat waits', 'wait:');

  -- The extension's pick of the team's project: automatic recording on.
  res := pg_temp.settings(tok, ' proj-1 ', 'MG486 Team 1', false, true);
  perform pg_temp.eq(res->>'claude_project_id', 'proj-1', 'the extension fills in the team''s project it picked out');
  perform pg_temp.eq(res->>'auto_include_project', 'true', 'with automatic recording on, the default');
  perform pg_temp.eq(res->>'chosen', 'false', 'and it is not counted as the student''s choice');
  res := pg_temp.anon_val(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-1')::text$q$, tok, pricing))::jsonb;
  perform pg_temp.eq(res->>'outcome', 'new', 'a new chat in that project is recorded at the next scan, with nothing for the student to do');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-2')$q$, tok, later),
    'a chat in another project still waits', 'wait:');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, false, 'proj-1')$q$, tok, later),
    'and so does one sent without "auto"', 'wait:');
  res := pg_temp.settings(tok, 'proj-2', 'MG486 notes', true, true);
  perform pg_temp.eq(res->>'claude_project_id', 'proj-1', 'a later pick doesn''t replace the project on file');

  -- Unlinking keeps it, for the same enrolment.
  perform pg_temp.anon_val(format($q$select capture_device_unlink(%L)::text$q$, tok));
  tok := pg_temp.link_for(sid1);
  res := pg_temp.anon_val(format($q$select capture_device_state(%L)->>'settings'$q$, tok))::jsonb;
  perform pg_temp.eq(res->>'auto_include_project', 'true', 'unlinked from the extension and linked again: still on');
  perform pg_temp.ok(u, 'select capture_unlink()', 'unlinked from Collage');
  tok := pg_temp.link_for(sid1);
  res := pg_temp.anon_val(format($q$select capture_device_state(%L)->>'settings'$q$, tok))::jsonb;
  perform pg_temp.eq(res->>'claude_project_id' || ' ' || (res->>'auto_include_project'), 'proj-1 true', 'and linked again: still on, same project');

  -- The student's choice wins over any pick.
  res := pg_temp.settings(tok, 'proj-1', 'MG486 Team 1', false, false);
  perform pg_temp.eq(res->>'auto_include_project' || ' ' || (res->>'chosen'), 'false true', 'the student switches it off in the extension');
  res := pg_temp.settings(tok, 'proj-1', 'MG486 Team 1', true, true);
  perform pg_temp.eq(res->>'auto_include_project', 'false', 'a pick never switches it back on');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-1')$q$, tok, later),
    'so a new chat in the project waits again', 'wait:');
  res := pg_temp.settings(tok, null, null, true, false);
  perform pg_temp.eq(res->>'claude_project_id', null, 'the student says "Not chosen"');
  res := pg_temp.settings(tok, 'proj-1', 'MG486 Team 1', true, true);
  perform pg_temp.eq(coalesce(res->>'claude_project_id', 'none'), 'none', 'and a pick doesn''t fill it in');
  res := pg_temp.settings(tok, 'proj-1', 'MG486 Team 1', true, false);
  perform pg_temp.eq(res->>'auto_include_project', 'true', 'the student switches it on again themselves');

  -- Another enrolment of the same account starts from the defaults.
  tok := pg_temp.link_for(sid4);
  res := pg_temp.anon_val(format($q$select capture_device_state(%L)->>'settings'$q$, tok))::jsonb;
  perform pg_temp.eq(coalesce(res->>'claude_project_id', 'none') || ' ' || (res->>'auto_include_project'), 'none false',
    'linked for another course: the first course''s project doesn''t come with it');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-1')$q$, tok, later),
    'so a chat in the first course''s project isn''t recorded into the second', 'wait:');
  res := pg_temp.settings(tok, 'proj-4', 'MG487 Team 4', true, true);
  perform pg_temp.eq(res->>'claude_project_id' || ' ' || (res->>'chosen'), 'proj-4 false', 'and the extension may pick that course''s project');
end $$;

rollback;
