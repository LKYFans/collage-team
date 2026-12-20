-- What 0068 promises about Collage Capture, the browser extension: a student
-- links it with a one-time code for their own enrolment only; the token it
-- gets is stored as a hash and stops working the moment it is unlinked or
-- replaced; with it, the extension can record only chats the student included,
-- or new chats in the Claude Project the student chose for automatic
-- recording, always on that student's own record, through the same code as
-- the upload screen; a chat the student left out is refused; "Scan now" can
-- be asked for by the student alone, never the teaching team (0072);
-- status is counts only, readable by the student and their course's staff;
-- and nobody reads or writes the three tables directly.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0068_collage_capture_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0074. Everything runs in
-- one transaction that is rolled back. Student and staff checks run as the
-- `authenticated` role with that person's JWT claims; the extension's run as
-- `anon`, as the API routes call them.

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
-- O owns C1 and has T as a TF. X owns C2. On C1: S1 and S2 on Team 1, S3 on
-- Team 2. On C2: S4 on Team 4. Z is on no course.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'o@rules.test'),
  ('a0000000-0000-4000-8000-000000000002', 't@rules.test'),
  ('a0000000-0000-4000-8000-000000000003', 'x@rules.test'),
  ('a0000000-0000-4000-8000-000000000005', 's1@rules.test'),
  ('a0000000-0000-4000-8000-000000000006', 's2@rules.test'),
  ('a0000000-0000-4000-8000-000000000007', 's3@rules.test'),
  ('a0000000-0000-4000-8000-000000000008', 's4@rules.test'),
  ('a0000000-0000-4000-8000-000000000009', 'z@rules.test');

insert into courses (id, name, owner_id) values
  ('c0000000-0000-4000-8000-000000000001', 'C1', 'a0000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002', 'C2', 'a0000000-0000-4000-8000-000000000003');
insert into course_tfs (course_id, name, email, user_id) values
  ('c0000000-0000-4000-8000-000000000001', 'T', 't@rules.test', 'a0000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id, position) values
  ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'S1', 's1@rules.test',
   'a0000000-0000-4000-8000-000000000005', 1),
  ('b0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'S2', 's2@rules.test',
   'a0000000-0000-4000-8000-000000000006', 2),
  ('b0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'S3', 's3@rules.test',
   'a0000000-0000-4000-8000-000000000007', 3),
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
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002'),
  ('e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003'),
  ('e0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004');
update courses set current_team_set_id = 'd0000000-0000-4000-8000-000000000001'
 where id = 'c0000000-0000-4000-8000-000000000001';
update courses set current_team_set_id = 'd0000000-0000-4000-8000-000000000002'
 where id = 'c0000000-0000-4000-8000-000000000002';


insert into progress_terms (course_id, week1_starts_on) values
  ('c0000000-0000-4000-8000-000000000001', '2027-01-11');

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

-- A student on Team 1 who is not linked yet, and one on no team.
insert into auth.users (id, email) values ('a0000000-0000-4000-8000-000000000010', 'n@rules.test');
insert into students (id, course_id, name, email, user_id, position) values
  ('b0000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000001', 'N', 'n@rules.test',
   'a0000000-0000-4000-8000-000000000010', 9);

-- ------------------------------------------------------------ the checks
do $$
declare
  o    uuid := 'a0000000-0000-4000-8000-000000000001';
  t    uuid := 'a0000000-0000-4000-8000-000000000002';
  x    uuid := 'a0000000-0000-4000-8000-000000000003';
  s1   uuid := 'a0000000-0000-4000-8000-000000000005';
  s2   uuid := 'a0000000-0000-4000-8000-000000000006';
  z    uuid := 'a0000000-0000-4000-8000-000000000009';
  n    uuid := 'a0000000-0000-4000-8000-000000000010';
  sid1 text := 'b0000000-0000-4000-8000-000000000001';
  sid2 text := 'b0000000-0000-4000-8000-000000000002';
  sidn text := 'b0000000-0000-4000-8000-000000000010';
  e1   text := 'e0000000-0000-4000-8000-000000000001';
  code text;
  code2 text;
  tok  text;
  tok2 text;
  res  text;
  dossier jsonb;
  planning jsonb;
  stray jsonb;
  left_out jsonb;
begin
  dossier := pg_temp.chat('conv-dossier', 'Building the dossier', jsonb_build_array(
    pg_temp.msg('m-d1', 'student', 1, 'Which sources back our claim about outcome pricing?'),
    pg_temp.msg('m-d2', 'claude', 2, 'Start with Goldfarb and Tucker (2019) on search costs.')));
  planning := pg_temp.chat('conv-plan', 'Planning the interviews', jsonb_build_array(
    pg_temp.msg('m-p1', 'student', 1, 'Who should we interview at Zendesk?'),
    pg_temp.msg('m-p2', 'claude', 2, 'Start with a support lead and a pricing manager.')));
  stray := pg_temp.chat('conv-stray', 'Something else', jsonb_build_array(
    pg_temp.msg('m-s1', 'student', 1, 'Help me plan a trip.')));
  left_out := pg_temp.chat('conv-out', 'Left out', jsonb_build_array(
    pg_temp.msg('m-o1', 'student', 1, 'Not for the record.')));

  -- Nobody touches the tables directly.
  perform pg_temp.refused(s1, 'select * from capture_devices', 'a student can''t read linked devices', 'permission denied');
  perform pg_temp.refused(s1, 'select * from capture_status', 'a student can''t read the status table directly', 'permission denied');
  perform pg_temp.refused(o, 'select * from capture_link_codes', 'staff can''t read link codes', 'permission denied');
  perform pg_temp.refused(s1, $q$insert into capture_status (user_id) values (auth.uid())$q$, 'a student can''t write the status table', 'permission denied');
  perform pg_temp.anon_refused('select * from capture_devices', 'the extension can''t read devices', 'permission denied');
  perform pg_temp.refused(s1, $q$select progress_record_chats_as('b0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'capture_extension', '[]')$q$,
    'nobody calls the recording function as someone else', 'permission denied');

  -- A link code, for your own enrolment only.
  perform pg_temp.refused(s1, format($q$select capture_new_link_code(%L)$q$, sid2), 'no link code for a teammate''s enrolment', 'Only students');
  perform pg_temp.refused(z, format($q$select capture_new_link_code(%L)$q$, sid1), 'no link code for someone not on the course', 'Only students');
  perform pg_temp.refused(n, format($q$select capture_new_link_code(%L)$q$, sidn), 'no link code before you are on a team', 'not on a team');
  perform pg_temp.anon_refused(format($q$select capture_new_link_code(%L)$q$, sid1), 'signed out, no link code', 'permission denied');
  code := pg_temp.val(s1, format($q$select capture_new_link_code(%L)->>'code'$q$, sid1));
  perform pg_temp.eq((code ~ '^[A-Z2-9]{4}-[A-Z2-9]{4}$')::text, 'true', 'the code looks like K7QD-3XPA');
  code2 := pg_temp.val(s1, format($q$select capture_new_link_code(%L)->>'code'$q$, sid1));
  perform pg_temp.anon_refused(format($q$select capture_link(%L)$q$, code), 'asking for a new code retires the old one', 'code expired or already used');
  code := code2;

  -- Linking with it.
  update capture_link_codes set expires_at = now() - interval '1 second' where capture_link_codes.code = code2;
  perform pg_temp.anon_refused(format($q$select capture_link(%L)$q$, code2), 'an expired code links nothing', 'code expired or already used');
  code := pg_temp.val(s1, format($q$select capture_new_link_code(%L)->>'code'$q$, sid1));
  res := pg_temp.anon_val(format($q$select capture_link(%L, '0.1.0')::text$q$, lower(code)));
  tok := res::jsonb->>'token';
  perform pg_temp.eq((tok like 'cc_%' and length(tok) = 67)::text, 'true', 'linking gives the extension a token');
  perform pg_temp.eq(res::jsonb->>'user_id', s1::text, 'for the student who made the code');
  perform pg_temp.eq(res::jsonb->>'user_email', 's1@rules.test', 'with their email');
  perform pg_temp.anon_refused(format($q$select capture_link(%L)$q$, code), 'a code works once', 'code expired or already used');
  perform pg_temp.eq((select count(*)::text from capture_devices where token_sha256 = tok), '0', 'the token itself is not stored');
  perform pg_temp.eq((select count(*)::text from capture_devices where token_sha256 = progress_sha256(tok)), '1', 'only its hash is');

  -- The extension's view of the record.
  perform pg_temp.anon_refused($q$select capture_device_state('cc_not-a-token')$q$, 'a made-up token is turned away', '28000');
  res := pg_temp.anon_val(format($q$select capture_device_state(%L)::text$q$, tok));
  perform pg_temp.eq(res::jsonb#>>'{team,id}', e1, 'the extension records for the student''s current team');
  perform pg_temp.eq(res::jsonb#>>'{team,term_starts_on}', '2027-01-11', 'and knows when term starts');
  perform pg_temp.eq(jsonb_array_length(res::jsonb->'conversations')::text, '0', 'nothing decided yet');

  -- New chats wait for the student.
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb)$q$, tok, dossier), 'a new chat isn''t recorded without the student', 'wait:');
  perform pg_temp.eq((select count(*)::text from progress_chats where claude_conversation_id = 'conv-dossier'), '0', 'and nothing was written');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-1')$q$, tok, dossier),
    'claiming "auto" doesn''t help while automatic recording is off', 'wait:');

  -- The student includes one and leaves one out, on the upload screen.
  perform pg_temp.ok(s1, format($q$select record_progress_export(%L, 'capture_extension', %L::jsonb)$q$, e1, jsonb_build_array(dossier)),
    'the student ticks a chat the extension found (unchanged path, via Collage Capture)');
  perform pg_temp.ok(s1, format($q$select exclude_progress_conversations(%L, array['conv-out'])$q$, e1), 'and leaves another out');
  res := pg_temp.anon_val(format($q$select capture_device_state(%L)::text$q$, tok));
  perform pg_temp.eq((select string_agg((c->>'claude_conversation_id') || ':' || (c->>'decision') || ':' || (c->>'message_count'), ',' order by c->>'claude_conversation_id')
                        from jsonb_array_elements(res::jsonb->'conversations') c), 'conv-dossier:include:2,conv-out:exclude:0',
    'the extension sees both decisions, ids and counts only');
  perform pg_temp.eq((select string_agg(k, ',' order by k) from jsonb_array_elements(res::jsonb->'conversations') c, jsonb_object_keys(c) k
                       where c->>'claude_conversation_id' = 'conv-dossier'), 'claude_conversation_id,decision,message_count',
    'no titles or text in it');

  -- An included chat grows; a left-out one is refused.
  res := pg_temp.anon_val(format($q$select capture_device_chat(%L, 'conv-dossier')::text$q$, tok));
  perform pg_temp.eq(jsonb_array_length(res::jsonb->'messages')::text, '2', 'before a commit, the server gets the recorded ids and hashes');
  perform pg_temp.eq(res::jsonb#>>'{messages,0,content_hash}', progress_sha256('Which sources back our claim about outcome pricing?'), 'the hash of the text as recorded');
  dossier := jsonb_set(dossier, '{messages}', (dossier->'messages') || pg_temp.msg('m-d3', 'student', 3, 'And for subscription pricing?'));
  res := pg_temp.anon_val(format($q$select capture_device_record(%L, %L::jsonb)::text$q$, tok, dossier));
  perform pg_temp.eq(res::jsonb->>'outcome', 'grew', 'an included chat gets its new message');
  perform pg_temp.eq(res::jsonb->>'added', '1', 'just the one');
  perform pg_temp.eq((select string_agg(via, ',' order by captured_at, via) from progress_uploads u join progress_chats c on c.id = u.chat_id
                       where c.claude_conversation_id = 'conv-dossier'), 'capture_extension,capture_extension', 'each capture is its own part, via Collage Capture');
  res := pg_temp.anon_val(format($q$select capture_device_record(%L, %L::jsonb)::text$q$, tok, dossier));
  perform pg_temp.eq(res::jsonb->>'outcome', 'unchanged', 'scanning again adds nothing');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb)$q$, tok, left_out), 'a chat the student left out is refused', 'skip_excluded:');
  perform pg_temp.eq((select count(*)::text from progress_chats where claude_conversation_id = 'conv-out'), '0', 'and leaves no rows');
  res := pg_temp.anon_val(format($q$select capture_device_chat(%L, 'conv-out')::text$q$, tok));
  perform pg_temp.eq(res::jsonb->>'decision', 'exclude', 'the server can tell it was left out');

  -- Automatic recording, by the student's standing choice.
  res := pg_temp.anon_val(format($q$select capture_device_settings(%L, null, 'x', true)::text$q$, tok));
  perform pg_temp.eq(res::jsonb->>'auto_include_project', 'false', 'automatic recording needs a chosen project');
  res := pg_temp.anon_val(format($q$select capture_device_settings(%L, 'proj-1', 'Team 1 (MG486)', true, '0.1.1')::text$q$, tok));
  perform pg_temp.eq(res::jsonb->>'auto_include_project', 'true', 'the student switches it on for their project');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-2')$q$, tok, stray),
    'a new chat in another project still waits', 'wait:');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, false, 'proj-1')$q$, tok, planning),
    'and one sent without "auto" waits too', 'wait:');
  res := pg_temp.anon_val(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-1')::text$q$, tok, planning));
  perform pg_temp.eq(res::jsonb->>'outcome', 'new', 'a new chat in the chosen project is recorded');
  perform pg_temp.eq((select student_id::text || '/' || team_id::text || '/' || decision from progress_chats where claude_conversation_id = 'conv-plan'),
    sid1 || '/' || e1 || '/include', 'on the student''s own record, on their team, as included');
  perform pg_temp.sees(s2, $q$select 1 from progress_chats where claude_conversation_id = 'conv-plan'$q$, 1, 'a teammate sees it on the trail');
  perform pg_temp.sees(s2, $q$select 1 from progress_messages m join progress_chats c on c.id = m.chat_id where c.claude_conversation_id = 'conv-plan'$q$, 0,
    'but can''t read it');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb, true, 'proj-1')$q$, tok, left_out),
    'automatic recording never brings back a chat the student left out', 'skip_excluded:');

  -- "Scan now": the student only (0072). The teaching team can't scan on their behalf.
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_poll(%L)->>'scan_due'$q$, tok)), 'false', 'no scan asked for yet');
  perform pg_temp.ok(s1, format($q$select capture_request_scan(%L)$q$, sid1), 'the student asks for a scan');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_poll(%L)->>'scan_due'$q$, tok)), 'true', 'the extension''s next poll sees it');
  perform pg_temp.anon_val(format($q$select capture_device_report(%L, '{"chats_seen": 4, "waiting": 1, "recorded_chats": 1}', null, '0.1.1')::text$q$, tok));
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_poll(%L)->>'scan_due'$q$, tok)), 'false', 'and its report answers it');
  perform pg_temp.anon_refused(format($q$select capture_device_report(%L, '{"title": "My secret chat"}')$q$, tok), 'a report holds numbers only', 'numbers');
  perform pg_temp.refused(o, format($q$select capture_request_scan(%L)$q$, sid1), 'the course owner can''t ask for them', 'Only the student');
  perform pg_temp.refused(t, format($q$select capture_request_scan(%L)$q$, sid1), 'nor can a TF on the course', 'Only the student');
  perform pg_temp.refused(x, format($q$select capture_request_scan(%L)$q$, sid1), 'nor another course''s owner', 'Only the student');
  perform pg_temp.refused(s2, format($q$select capture_request_scan(%L)$q$, sid1), 'nor a teammate', 'Only the student');
  perform pg_temp.refused(s2, format($q$select capture_request_scan(%L)$q$, sid2), 'nor for themselves before linking', 'isn''t linked');

  -- Status, counts only.
  res := pg_temp.val(o, format($q$select capture_status_of(array[%L, %L]::uuid[])::text$q$, sid1, sid2));
  perform pg_temp.eq(jsonb_array_length(res::jsonb)::text, '1', 'staff see the status of their linked student');
  perform pg_temp.eq(res::jsonb#>>'{0,last_scan,chats_seen}', '4', 'with the last scan''s counts');
  perform pg_temp.eq(res::jsonb#>>'{0,linked}', 'true', 'and that it is linked');
  perform pg_temp.eq(pg_temp.val(s1, format($q$select jsonb_array_length(capture_status_of(array[%L]::uuid[]))::text$q$, sid1)), '1', 'the student sees their own');
  perform pg_temp.eq(pg_temp.val(s2, format($q$select jsonb_array_length(capture_status_of(array[%L]::uuid[]))::text$q$, sid1)), '0', 'a teammate sees none of it');
  perform pg_temp.eq(pg_temp.val(x, format($q$select jsonb_array_length(capture_status_of(array[%L]::uuid[]))::text$q$, sid1)), '0', 'another course''s staff see none of it');

  -- Unlinking, from the extension or from Collage; linking again replaces the old token.
  perform pg_temp.ok(s1, format($q$select capture_request_scan(%L)$q$, sid1), 'a scan is asked for, then the student links another browser');
  code := pg_temp.val(s1, format($q$select capture_new_link_code(%L)->>'code'$q$, sid1));
  tok2 := pg_temp.anon_val(format($q$select capture_link(%L)->>'token'$q$, code));
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_poll(%L)->>'scan_due'$q$, tok2)), 'false',
    'the new extension isn''t handed the old request (it scans on its own when linked)');
  perform pg_temp.eq(pg_temp.val(o, format($q$select coalesce(capture_status_of(array[%L]::uuid[])#>>'{0,last_scan_at}', 'none')$q$, sid1)), 'none',
    'nor the old extension''s last scan');
  perform pg_temp.anon_refused(format($q$select capture_device_state(%L)$q$, tok), 'linking another browser retires the first token', '28000');
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{settings,claude_project_id}'$q$, tok2)), 'proj-1', 'the standing choice carries over');
  perform pg_temp.anon_val(format($q$select capture_device_unlink(%L)::text$q$, tok2));
  perform pg_temp.anon_refused(format($q$select capture_device_poll(%L)$q$, tok2), 'unlinked from the extension, the token stops working', '28000');
  perform pg_temp.refused(s1, format($q$select capture_request_scan(%L)$q$, sid1), 'and nobody can ask it to scan', 'isn''t linked');
  code := pg_temp.val(s1, format($q$select capture_new_link_code(%L)->>'code'$q$, sid1));
  tok := pg_temp.anon_val(format($q$select capture_link(%L)->>'token'$q$, code));
  perform pg_temp.eq(pg_temp.anon_val(format($q$select capture_device_state(%L)#>>'{settings,auto_include_project}'$q$, tok)), 'true',
    'after an unlink, linking again keeps the student''s choice (0074; it used to start off again)');
  perform pg_temp.ok(s1, 'select capture_unlink()', 'the student unlinks from Collage');
  perform pg_temp.anon_refused(format($q$select capture_device_record(%L, %L::jsonb)$q$, tok, dossier), 'and the extension can''t record anything', '28000');
  perform pg_temp.eq(pg_temp.val(s1, format($q$select capture_status_of(array[%L]::uuid[])#>>'{0,linked}'$q$, sid1)), 'false', 'the status says unlinked');
end $$;

rollback;
