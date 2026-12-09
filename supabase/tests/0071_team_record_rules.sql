-- What 0071 promises: a student puts a source or the team's own evidence on
-- their team's record, as themselves, and links it only to chats of their own;
-- a link can be taken back but the source stays; and a team names its own
-- project and nobody else's.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0071_team_record_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0071. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.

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
-- O owns C1 and has T as a TF. S1 and S2 are on Team 1, S3 on Team 2. Z is on
-- no course.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'o@rules.test'),
  ('a0000000-0000-4000-8000-000000000002', 't@rules.test'),
  ('a0000000-0000-4000-8000-000000000005', 's1@rules.test'),
  ('a0000000-0000-4000-8000-000000000006', 's2@rules.test'),
  ('a0000000-0000-4000-8000-000000000007', 's3@rules.test'),
  ('a0000000-0000-4000-8000-000000000009', 'z@rules.test');

insert into courses (id, name, owner_id) values
  ('c0000000-0000-4000-8000-000000000001', 'C1', 'a0000000-0000-4000-8000-000000000001');
insert into course_tfs (course_id, name, email, user_id) values
  ('c0000000-0000-4000-8000-000000000001', 'T', 't@rules.test', 'a0000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id, position) values
  ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'S1', 's1@rules.test',
   'a0000000-0000-4000-8000-000000000005', 1),
  ('b0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'S2', 's2@rules.test',
   'a0000000-0000-4000-8000-000000000006', 2),
  ('b0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'S3', 's3@rules.test',
   'a0000000-0000-4000-8000-000000000007', 3);
insert into team_sets (id, course_id, name, created_at) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Now', now());
insert into teams (id, team_set_id, name, position) values
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Team 1', 0),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'Team 2', 1);
insert into team_members (team_id, student_id) values
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002'),
  ('e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003');
update courses set current_team_set_id = 'd0000000-0000-4000-8000-000000000001'
 where id = 'c0000000-0000-4000-8000-000000000001';

insert into progress_terms (course_id, week1_starts_on) values
  ('c0000000-0000-4000-8000-000000000001', '2027-01-11');
insert into progress_milestones (id, course_id, deliverable, title, due_at) values
  ('f0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'claim', 'Claim registered', '2027-01-29 17:00+00');

-- A one-message chat as the browser sends it, from a claude.ai export.
create function pg_temp.chat(conv text, title text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('claude_conversation_id', conv, 'title', title, 'started_at', '2027-01-20T10:00:00Z',
    'messages', jsonb_build_array(jsonb_build_object('claude_message_id', conv || '-1', 'role', 'student',
      'sent_at', '2027-01-20T10:01:00Z', 'text', 'About ' || title))));
$$;
/** The recorded chat's id, after `uid` puts it on `team`'s record. */
create function pg_temp.record(uid uuid, team text, conv text, title text) returns text language sql as $$
  select pg_temp.val(uid, format($f$select record_progress_export(%L, 'export_upload', %L)->0->>'chat_id'$f$, team, pg_temp.chat(conv, title)));
$$;

-- ------------------------------------------------------------ the checks
do $$
declare
  o    uuid := 'a0000000-0000-4000-8000-000000000001';
  t    uuid := 'a0000000-0000-4000-8000-000000000002';
  s1   uuid := 'a0000000-0000-4000-8000-000000000005';
  s2   uuid := 'a0000000-0000-4000-8000-000000000006';
  s3   uuid := 'a0000000-0000-4000-8000-000000000007';
  z    uuid := 'a0000000-0000-4000-8000-000000000009';
  e1   text := 'e0000000-0000-4000-8000-000000000001';
  e2   text := 'e0000000-0000-4000-8000-000000000002';
  c1   text;  -- S1's chat
  c2   text;  -- S2's chat (same team)
  c3   text;  -- S3's chat (Team 2)
  src  text;
  ev   text;
  src3 text;
begin
  -- ------------------------------------------------ chats to link
  c1 := pg_temp.record(s1, e1, 'k1', 'Pricing');
  c2 := pg_temp.record(s2, e1, 'k2', 'Buyers');
  c3 := pg_temp.record(s3, e2, 'k3', 'Klarna');

  -- ------------------------------------------------ adding a source
  src := pg_temp.val(s1, format($q$select add_progress_source(%L, %L, %L)::text$q$, e1,
    jsonb_build_object('kind', 'source', 'recorded', '  Goldfarb & Tucker (2019). Digital economics. Journal of Economic Literature 57(1), 3–43. ',
      'doi', '10.1257/jel.20171452', 'url', ''), array[c1]::uuid[]));
  perform pg_temp.eq(pg_temp.val(null, format($q$select kind || ' / ' || recorded || ' / ' || coalesce(doi, '-') || ' / ' || coalesce(url, '-')
    || ' / ' || added_by || ' / ' || team_id from progress_sources where id = %L$q$, src)),
    'source / Goldfarb & Tucker (2019). Digital economics. Journal of Economic Literature 57(1), 3–43. / 10.1257/jel.20171452 / - / b0000000-0000-4000-8000-000000000001 / e0000000-0000-4000-8000-000000000001',
    'S1 adds a source: trimmed, empty fields left out, added by S1''s roster row, on Team 1');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_chat_sources where source_id = %L and chat_id = %L', src, c1)), '1',
    'linked to the chat of S1''s that used it');
  perform pg_temp.sees(s2, format('select 1 from progress_sources where id = %L', src), 1, 'S2, on the same team, reads it');
  perform pg_temp.sees(s3, format('select 1 from progress_sources where id = %L', src), 0, 'S3, on another team, doesn''t');
  perform pg_temp.sees(o, format('select 1 from progress_sources where id = %L', src), 1, 'the instructor reads it');

  ev := pg_temp.val(s2, format($q$select add_progress_source(%L, %L)::text$q$, e1,
    jsonb_build_object('kind', 'evidence', 'recorded', 'Interview: support lead, UK fintech', 'short', 'Interview',
      'summary', '40 minutes, notes only.', 'file_name', 'interview-notes.pdf',
      'file_sha256', '4F2A9C0D1E7B6A3F8C5D2E9B0A1F7C6D3E8B5A2F9C0D7E4B1A6F3C8D5E2B9A0F')));
  perform pg_temp.eq(pg_temp.val(null, format('select kind || '' / '' || short || '' / '' || file_name || '' / '' || file_sha256 from progress_sources where id = %L', ev)),
    'evidence / Interview / interview-notes.pdf / 4f2a9c0d1e7b6a3f8c5d2e9b0a1f7c6d3e8b5a2f9c0d7e4b1a6f3c8d5e2b9a0f',
    'S2 adds the team''s own evidence: a file''s name and fingerprint, never the file');

  perform pg_temp.refused(s1, format($q$select add_progress_source(%L, %L)$q$, e1, jsonb_build_object('kind', 'evidence', 'recorded', 'Survey', 'file_name', 'survey.csv')),
    'a file without its fingerprint is refused', 'name and its fingerprint');
  perform pg_temp.refused(s1, format($q$select add_progress_source(%L, %L)$q$, e1,
    jsonb_build_object('kind', 'source', 'recorded', 'A paper', 'file_name', 'a.pdf', 'file_sha256', repeat('a', 64))),
    'a source (not own evidence) can''t carry a file', 'own evidence');
  perform pg_temp.refused(s1, format($q$select add_progress_source(%L, %L)$q$, e1, jsonb_build_object('kind', 'source', 'recorded', '   ')),
    'a source has to say what it is', 'Say what the source is');
  perform pg_temp.refused(s1, format($q$select add_progress_source(%L, %L)$q$, e1, jsonb_build_object('kind', 'reading', 'recorded', 'A paper')),
    'only the two kinds', 'own evidence');
  perform pg_temp.refused(s1, format($q$select add_progress_source(%L, %L)$q$, e2, jsonb_build_object('recorded', 'Planted')),
    'S1 can''t add to another team''s record', 'your own team');
  perform pg_temp.refused(z, format($q$select add_progress_source(%L, %L)$q$, e1, jsonb_build_object('recorded', 'Planted')),
    'someone on no course can''t either', 'your own team');
  perform pg_temp.refused(o, format($q$select add_progress_source(%L, %L)$q$, e1, jsonb_build_object('recorded', 'Planted')),
    'nor can the instructor (it is the team''s record)', 'your own team');
  perform pg_temp.refused(s1, format($q$select add_progress_source(%L, %L, %L)$q$, e1, jsonb_build_object('recorded', 'A paper'), array[c2]::uuid[]),
    'S1 can''t link a teammate''s chat while adding a source', 'your own chats');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*) from progress_sources where recorded in ('A paper', 'Planted', 'Survey')$q$), '0',
    '(and nothing refused left a row)');
  perform pg_temp.refused(s1, format($q$insert into progress_sources (team_id, recorded) values (%L, 'Planted')$q$, e1),
    'nobody writes progress_sources directly', 'permission denied');
  perform pg_temp.refused(s1, format($q$insert into progress_chat_sources (chat_id, source_id) values (%L, %L)$q$, c1, ev),
    'nor progress_chat_sources', 'permission denied');

  -- ------------------------------------------------ linking
  perform pg_temp.ok(s1, format('select link_progress_source(%L, %L)', c1, ev), 'S1 links the team''s evidence to their own chat');
  perform pg_temp.ok(s1, format('select link_progress_source(%L, %L)', c1, ev), 'linking it twice is fine');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_chat_sources where chat_id = %L', c1)), '2', '(one link each)');
  perform pg_temp.ok(s2, format('select link_progress_source(%L, %L)', c2, src), 'S2 links S1''s source to S2''s own chat');
  perform pg_temp.refused(s2, format('select link_progress_source(%L, %L)', c1, ev), 'S2 can''t link to S1''s chat', 'your own chats');
  perform pg_temp.refused(s3, format('select link_progress_source(%L, %L)', c3, src), 'S3 can''t link Team 1''s source', 'your team''s record');
  perform pg_temp.refused(o, format('select link_progress_source(%L, %L)', c1, src), 'nor can the instructor', 'your own chats');

  src3 := pg_temp.val(s3, format($q$select add_progress_source(%L, %L)::text$q$, e2, jsonb_build_object('recorded', 'Klarna annual report 2025')));
  perform pg_temp.ok(s3, format('select redact_progress_source(%L)', src3), '(S3 redacts their source)');
  perform pg_temp.refused(s3, format('select link_progress_source(%L, %L)', c3, src3), 'a redacted source can''t be linked', 'your team''s record');

  perform pg_temp.refused(s2, format('select unlink_progress_source(%L, %L)', c1, ev), 'S2 can''t take back S1''s link', 'your own chats');
  perform pg_temp.ok(s1, format('select unlink_progress_source(%L, %L)', c1, ev), 'S1 takes back a link of their own');
  perform pg_temp.eq(pg_temp.val(null, format('select (select count(*) from progress_chat_sources where chat_id = %L)::text || '' / '' || (select count(*) from progress_sources where id = %L)', c1, ev)),
    '1 / 1', 'the link goes, the evidence stays on the record');

  -- ------------------------------------------------ the project
  perform pg_temp.ok(s1, format($q$insert into progress_projects (team_id, title) values (%L, 'Zendesk: seats or resolutions?')$q$, e1),
    'S1 names Team 1''s project');
  perform pg_temp.ok(s2, format($q$insert into progress_projects (team_id, title) values (%L, 'Zendesk: per seat or per resolution?')
    on conflict (team_id) do update set title = excluded.title$q$, e1), 'S2 renames it');
  perform pg_temp.eq(pg_temp.val(s3, format('select count(*) from progress_projects where team_id = %L', e1)), '0', '(S3 can''t read it)');
  perform pg_temp.eq(pg_temp.val(null, format('select title from progress_projects where team_id = %L', e1)),
    'Zendesk: per seat or per resolution?', 'the team reads the new name');
  perform pg_temp.refused(s3, format($q$insert into progress_projects (team_id, title) values (%L, 'Planted')$q$, e1),
    'S3 can''t name another team''s project', 'row-level security');
  perform pg_temp.eq(pg_temp.val(s3, format($q$with u as (update progress_projects set title = 'Planted' where team_id = %L returning 1) select count(*) from u$q$, e1)),
    '0', 'or rename it (no rows change)');
  perform pg_temp.eq(pg_temp.val(t, format($q$with u as (update progress_projects set title = 'Planted' where team_id = %L returning 1) select count(*) from u$q$, e1)),
    '0', 'a TF can''t rename it either');
  perform pg_temp.refused(s3, format($q$insert into progress_projects (team_id, title) values (%L, '   ')$q$, e2),
    'an empty name is refused', 'check constraint');
  perform pg_temp.ok(s3, format($q$insert into progress_projects (team_id, title) values (%L, 'Klarna: build or buy?')$q$, e2),
    'S3 names Team 2''s own project');
  perform pg_temp.eq(pg_temp.val(s1, format($q$with d as (delete from progress_projects where team_id = %L returning 1) select count(*) from d$q$, e1)),
    '0', 'a team can''t delete its project''s name (no rows go)');

  -- ------------------------------------------------ handing in (0064, unchanged)
  perform pg_temp.ok(s1, format($q$insert into progress_submissions (milestone_id, team_id, body) values (%L, %L, 'Price per resolution.')$q$,
    'f0000000-0000-4000-8000-000000000001', e1), 'S1 hands in the team''s claim');
  perform pg_temp.eq(pg_temp.val(null, $q$select submitted_by::text from progress_submissions where body = 'Price per resolution.'$q$),
    s1::text, 'as S1');
end $$;

rollback;
