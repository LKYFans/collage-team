-- What 0073 promises: the instructor says what a project is about, and the
-- extension's state carries that text and the team's own project name to the
-- student's browser, for matching chats there. Only text the student can
-- already read goes: their course's project titles and descriptions and their
-- own team's project name, never another team's or another course's. Only the
-- instructor writes a description; a blank one is no description.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0073_capture_project_text_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0073. Everything runs in
-- one transaction that is rolled back.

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

-- ------------------------------------------------------------- fixtures
-- O owns C1, X owns C2. On C1: S1 on Team 1, S3 on Team 2. On C2: S4 on Team 4.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'o@rules.test'),
  ('a0000000-0000-4000-8000-000000000003', 'x@rules.test'),
  ('a0000000-0000-4000-8000-000000000005', 's1@rules.test'),
  ('a0000000-0000-4000-8000-000000000007', 's3@rules.test'),
  ('a0000000-0000-4000-8000-000000000008', 's4@rules.test');
insert into courses (id, name, owner_id) values
  ('c0000000-0000-4000-8000-000000000001', 'C1', 'a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002', 'C2', 'a0000000-0000-4000-8000-000000000003');
insert into students (id, course_id, name, email, user_id, position) values
  ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'S1', 's1@rules.test',
   'a0000000-0000-4000-8000-000000000005', 1),
  ('b0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'S3', 's3@rules.test',
   'a0000000-0000-4000-8000-000000000007', 2),
  ('b0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002', 'S4', 's4@rules.test',
   'a0000000-0000-4000-8000-000000000008', 1);
insert into team_sets (id, course_id, name) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Now'),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002', 'Now');
insert into teams (id, team_set_id, name, position) values
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Team 1', 0),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'Team 2', 1),
  ('e0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002', 'Team 4', 0);
insert into team_members (team_id, student_id) values
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003'),
  ('e0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004');
update courses set current_team_set_id = 'd0000000-0000-4000-8000-000000000001'
 where id = 'c0000000-0000-4000-8000-000000000001';
update courses set current_team_set_id = 'd0000000-0000-4000-8000-000000000002'
 where id = 'c0000000-0000-4000-8000-000000000002';

-- ------------------------------------------------------------ the checks
do $$
declare
  o    uuid := 'a0000000-0000-4000-8000-000000000001';
  x    uuid := 'a0000000-0000-4000-8000-000000000003';
  s1   uuid := 'a0000000-0000-4000-8000-000000000005';
  s3   uuid := 'a0000000-0000-4000-8000-000000000007';
  sid1 text := 'b0000000-0000-4000-8000-000000000001';
  c1   text := 'c0000000-0000-4000-8000-000000000001';
  c2   text := 'c0000000-0000-4000-8000-000000000002';
  e1   text := 'e0000000-0000-4000-8000-000000000001';
  e2   text := 'e0000000-0000-4000-8000-000000000002';
  e4   text := 'e0000000-0000-4000-8000-000000000004';
  about text := 'Teams advise a software company on pricing generative AI: seats or resolutions. Each team builds a dossier of evidence.';
  pid  text;
  tok  text;
begin
  tok := pg_temp.anon_val(format($q$select capture_link(%L, '0.1.0')->>'token'$q$,
    pg_temp.val(s1, format($q$select capture_new_link_code(%L)->>'code'$q$, sid1))));

  -- Nothing to match against yet: no project at all.
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)->'project'$q$, tok)), 'null',
    'with no projects and no project name, the state has no project text');

  -- A project with no description: a title alone is too few words to judge chats by.
  perform pg_temp.ok(o, format($q$insert into projects (course_id, title, position) values (%L, 'Project fair', 0)$q$, c1),
    'the instructor makes a project without a description');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)->'project'$q$, tok)), 'null',
    'a title alone is no project text: Collage''s own check decides');

  -- What the project is about: the instructor's to write.
  pid := pg_temp.val(null, format($q$select id from projects where course_id = %L$q$, c1));
  -- RLS turns somebody else's update into no rows rather than an error.
  perform pg_temp.ok(s1, format($q$update projects set description = 'mine' where id = %L$q$, pid),
    'a student tries to write what the project is about');
  perform pg_temp.ok(x, format($q$update projects set description = 'theirs' where id = %L$q$, pid),
    'and another course''s instructor tries');
  perform pg_temp.eq(pg_temp.val(null, format($q$select coalesce(description, 'none') from projects where id = %L$q$, pid)), 'none',
    'neither changed it');
  perform pg_temp.refused(o, format($q$update projects set description = '   ' where id = %L$q$, pid),
    'a blank description is no description', 'projects_description_check');
  perform pg_temp.refused(o, format($q$update projects set description = repeat('a', 4001) where id = %L$q$, pid),
    'a description stops at 4,000 characters', 'projects_description_check');
  perform pg_temp.ok(o, format($q$update projects set description = %L where id = %L$q$, about, pid),
    'the instructor says what the project is about');
  perform pg_temp.eq(pg_temp.val(s1, format($q$select description from projects where id = %L$q$, pid)), about,
    'a student on the course can read it, as they read the title');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{project,description}'$q$, tok)), about,
    'the extension gets the description');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{project,titles}'$q$, tok)), '["Project fair"]',
    'and the titles with it');

  -- The team's own project name comes first; another team's never.
  insert into progress_projects (team_id, title) values (e2::uuid, 'Team 2: the airline loyalty question');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{project,titles}'$q$, tok)),
    '["Project fair"]', 'another team''s project name isn''t sent');
  insert into progress_projects (team_id, title) values (e1::uuid, 'Zendesk: seats or resolutions?');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{project,titles}'$q$, tok)),
    '["Zendesk: seats or resolutions?", "Project fair"]', 'the team''s own project name comes first');

  -- Another course's projects never.
  perform pg_temp.ok(x, format($q$insert into projects (course_id, title, description, position) values (%L, 'Hospital rostering', 'Nurses and shifts.', 0)$q$, c2),
    'another course has a project of its own');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{project,titles}'$q$, tok)),
    '["Zendesk: seats or resolutions?", "Project fair"]', 'another course''s project isn''t sent');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{project,description}'$q$, tok)), about,
    'nor its description');

  -- Two projects on the course: titles in the course's order, descriptions together.
  perform pg_temp.ok(o, format($q$insert into projects (course_id, title, description, position) values (%L, 'Demo Day', 'A five-minute demo to a panel.', 1)$q$, c1),
    'a second project on the course');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{project,titles}'$q$, tok)),
    '["Zendesk: seats or resolutions?", "Project fair", "Demo Day"]', 'both titles, in the course''s order');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{project,description}'$q$, tok)),
    about || E'\n\n' || 'A five-minute demo to a panel.', 'both descriptions, in the same order');

  -- The helper is the state's, not anyone's to call.
  perform pg_temp.refused(s1, format($q$select capture_project_text(%L)$q$, e1), 'a student can''t call the helper', 'permission denied');
  perform pg_temp.anon_refused(format($q$select capture_project_text(%L)$q$, e4), 'nor can anyone signed out', 'permission denied');
  perform pg_temp.anon_refused($q$select capture_device_state('not-a-token')->'project'$q$, 'no token, no project text', '28000');
end $$;

rollback;
