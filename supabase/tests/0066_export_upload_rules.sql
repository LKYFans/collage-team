-- What 0066 promises a student uploading their claude.ai export: only the
-- chats they tick reach the database, as their own, on their own team; a
-- re-upload only ever adds (new messages, by claude.ai's id), never edits, and
-- never brings back redacted text; a no is remembered by the chat's id alone,
-- and nobody else can read that list; and nobody writes these tables except
-- through the two functions, as themselves.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0066_export_upload_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0066. Everything runs in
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

-- ------------------------------------------------------------ the checks
do $$
declare
  o    uuid := 'a0000000-0000-4000-8000-000000000001';
  t    uuid := 'a0000000-0000-4000-8000-000000000002';
  x    uuid := 'a0000000-0000-4000-8000-000000000003';
  s1   uuid := 'a0000000-0000-4000-8000-000000000005';
  s2   uuid := 'a0000000-0000-4000-8000-000000000006';
  s3   uuid := 'a0000000-0000-4000-8000-000000000007';
  z    uuid := 'a0000000-0000-4000-8000-000000000009';
  e1   text := 'e0000000-0000-4000-8000-000000000001';
  e2   text := 'e0000000-0000-4000-8000-000000000002';
  dossier jsonb;
  claim   jsonb;
  dossier2 jsonb;
  res  text;
  cid  text;
  redacted_msg text;
begin
  dossier := pg_temp.chat('conv-dossier', 'Building the dossier', jsonb_build_array(
    pg_temp.msg('m-d1', 'student', 1, 'Which sources back our claim about outcome pricing?'),
    pg_temp.msg('m-d2', 'claude', 2, 'Start with Goldfarb and Tucker (2019) on search costs.')));
  claim := pg_temp.chat('conv-claim', 'Our claim', jsonb_build_array(
    pg_temp.msg('m-c1', 'student', 1, 'Draft our strategic claim.'),
    pg_temp.msg('m-c2', 'claude', 2, 'Here is a first version.'),
    pg_temp.msg('m-c3', 'student', 3, 'SENTINEL-TAKEBACK words S1 will redact')));

  -- ------------------------------------------------ including chats
  res := pg_temp.val(s1, format('select jsonb_path_query_array(record_progress_export(%L, ''export_upload'', %L), ''$[*].outcome'')::text',
    e1, jsonb_build_array(dossier, claim)));
  perform pg_temp.eq(res, '["new", "new"]', 'S1 puts two chats from their export on the record');
  perform pg_temp.eq(pg_temp.val(null, $q$select string_agg(decision || '/' || claude_url, ', ' order by title)
    from progress_chats where claude_conversation_id in ('conv-dossier', 'conv-claim')$q$),
    'include/https://claude.ai/chat/conv-dossier, include/https://claude.ai/chat/conv-claim',
    'both are included, with their claude.ai links');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*) from progress_chats c join students s on s.id = c.student_id
    where c.claude_conversation_id in ('conv-dossier', 'conv-claim') and s.user_id = 'a0000000-0000-4000-8000-000000000005'
    and c.team_id = 'e0000000-0000-4000-8000-000000000001'$q$), '2',
    'filed under S1 and S1''s team, whoever the caller claims to be');
  perform pg_temp.eq(pg_temp.val(null, $q$select string_agg(distinct u.via, ',') from progress_uploads u
    join progress_chats c on c.id = u.chat_id where c.claude_conversation_id in ('conv-dossier', 'conv-claim')$q$),
    'export_upload', 'captured via export upload');
  perform pg_temp.eq(pg_temp.val(null, $q$select bool_and(m.content_hash = encode(sha256(convert_to(m.body, 'UTF8')), 'hex'))
    and count(*) = 5 from progress_messages m join progress_chats c on c.id = m.chat_id
    where c.claude_conversation_id in ('conv-dossier', 'conv-claim')$q$), 'true',
    'all 5 messages recorded, each fingerprinted by the database');
  perform pg_temp.eq(pg_temp.val(null, $q$select string_agg(m.claude_message_id || '@' || m.position, ' ' order by m.position)
    from progress_messages m join progress_chats c on c.id = m.chat_id where c.claude_conversation_id = 'conv-claim'$q$),
    'm-c1@1 m-c2@2 m-c3@3', 'in the order claude.ai has them, with claude.ai''s ids');

  -- Rule 13 and the staff read still hold for what arrives this way.
  perform pg_temp.sees(s2, $q$select 1 from progress_chats where claude_conversation_id = 'conv-claim'$q$, 1,
    'a teammate sees the chat is on the timeline');
  perform pg_temp.sees(s2, $q$select 1 from progress_messages m join progress_chats c on c.id = m.chat_id
    where c.claude_conversation_id = 'conv-claim'$q$, 0, 'but reads none of its messages');
  perform pg_temp.sees(o, $q$select 1 from progress_messages m join progress_chats c on c.id = m.chat_id
    where c.claude_conversation_id = 'conv-claim'$q$, 3, 'the course''s staff read it in full');

  -- ------------------------------------------------ uploading again
  res := pg_temp.val(s1, format('select record_progress_export(%L, ''export_upload'', %L)::text', e1, jsonb_build_array(dossier)));
  perform pg_temp.eq(res::jsonb->0->>'outcome' || ' +' || (res::jsonb->0->>'added'), 'unchanged +0',
    'the same chat again adds nothing');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*) from progress_uploads u join progress_chats c on c.id = u.chat_id
    where c.claude_conversation_id = 'conv-dossier'$q$), '1', '(not even an empty upload)');

  dossier2 := pg_temp.chat('conv-dossier', 'Building the dossier (renamed)', (dossier->'messages') || jsonb_build_array(
    pg_temp.msg('m-d3', 'student', 3, 'Add Parker, Van Alstyne and Choudary (2016).')));
  res := pg_temp.val(s1, format('select record_progress_export(%L, ''export_upload'', %L)::text', e1, jsonb_build_array(dossier2)));
  perform pg_temp.eq(res::jsonb->0->>'outcome' || ' +' || (res::jsonb->0->>'added'), 'grew +1',
    'a chat that grew adds only its new message');
  perform pg_temp.eq(pg_temp.val(null, $q$select string_agg(m.claude_message_id || '@' || m.position || '/' ||
    (select count(*) from progress_messages x where x.upload_id = m.upload_id), ' ' order by m.position)
    from progress_messages m join progress_chats c on c.id = m.chat_id where c.claude_conversation_id = 'conv-dossier'$q$),
    'm-d1@1/2 m-d2@2/2 m-d3@3/1', 'in a new upload of its own, after what was there');
  perform pg_temp.eq(pg_temp.val(null, $q$select title from progress_chats where claude_conversation_id = 'conv-dossier'$q$),
    'Building the dossier', 'the recorded title stays as first captured');

  res := pg_temp.val(s1, format('select record_progress_export(%L, ''export_upload'', %L)::text', e1, jsonb_build_array(
    pg_temp.chat('conv-dossier', 'Building the dossier', jsonb_build_array(
      pg_temp.msg('m-d1', 'student', 1, 'Which sources back our claim? (edited)'),
      pg_temp.msg('m-d3', 'student', 3, 'Add Parker, Van Alstyne and Choudary (2016).'))))));
  perform pg_temp.eq(format('%s changed=%s missing=%s added=%s', res::jsonb->0->>'outcome', res::jsonb->0->>'changed',
    res::jsonb->0->>'missing', res::jsonb->0->>'added'), 'changed changed=1 missing=1 added=0',
    'an export that reads differently is reported as changed');
  perform pg_temp.eq(pg_temp.val(null, $q$select m.body from progress_messages m join progress_chats c on c.id = m.chat_id
    where c.claude_conversation_id = 'conv-dossier' and m.claude_message_id = 'm-d1'$q$),
    'Which sources back our claim about outcome pricing?', 'and the record keeps what was captured first');
  perform pg_temp.eq(pg_temp.val(null, $q$select string_agg(u.changed_message_ids::text || ' ' || u.missing_message_ids::text || ' ' ||
    (select count(*) from progress_messages x where x.upload_id = u.id), '; ')
    from progress_uploads u join progress_chats c on c.id = u.chat_id
    where c.claude_conversation_id = 'conv-dossier' and (u.changed_message_ids <> '{}' or u.missing_message_ids <> '{}')$q$),
    '{m-d1} {m-d2} 0', 'the difference is listed on one upload of its own, which adds no messages');
  res := pg_temp.val(s1, format('select record_progress_export(%L, ''export_upload'', %L)::text', e1, jsonb_build_array(
    pg_temp.chat('conv-dossier', 'Building the dossier', jsonb_build_array(
      pg_temp.msg('m-d1', 'student', 1, 'Which sources back our claim? (edited)'),
      pg_temp.msg('m-d3', 'student', 3, 'Add Parker, Van Alstyne and Choudary (2016).'))))));
  perform pg_temp.eq(format('%s added=%s uploads=%s', res::jsonb->0->>'outcome', res::jsonb->0->>'added',
    pg_temp.val(null, $q$select count(*) from progress_uploads u join progress_chats c on c.id = u.chat_id
      where c.claude_conversation_id = 'conv-dossier'$q$)), 'changed added=0 uploads=3',
    'the same export again: still reported as changed, and nothing more is written');

  -- Redaction survives a re-upload: the same message id is already recorded.
  redacted_msg := pg_temp.val(null, $q$select m.id from progress_messages m join progress_chats c on c.id = m.chat_id
    where c.claude_conversation_id = 'conv-claim' and m.claude_message_id = 'm-c3'$q$);
  perform pg_temp.ok(s1, format('select redact_progress_message(%L)', redacted_msg), 'S1 redacts a message');
  res := pg_temp.val(s1, format('select record_progress_export(%L, ''export_upload'', %L)::text', e1, jsonb_build_array(claim)));
  perform pg_temp.eq(res::jsonb->0->>'outcome', 'unchanged', 'uploading that chat again changes nothing');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*) from progress_messages where body like '%SENTINEL-TAKEBACK%'$q$), '0',
    'and the redacted words don''t come back');

  -- ------------------------------------------------ only your own team, only as yourself
  perform pg_temp.refused(s1, format('select record_progress_export(%L, ''export_upload'', %L)', e2, jsonb_build_array(
    pg_temp.chat('conv-plant', 'Planted', jsonb_build_array(pg_temp.msg('m-p1', 'student', 1, 'x'))))),
    'S1 can''t put chats on another team''s record', 'your own team');
  perform pg_temp.refused(s3, format('select record_progress_export(%L, ''export_upload'', %L)', e1, jsonb_build_array(
    pg_temp.chat('conv-plant', 'Planted', jsonb_build_array(pg_temp.msg('m-p1', 'student', 1, 'x'))))),
    'a student on another team can''t add to Team 1', 'your own team');
  perform pg_temp.refused(o, format('select record_progress_export(%L, ''export_upload'', %L)', e1, jsonb_build_array(
    pg_temp.chat('conv-plant', 'Planted', jsonb_build_array(pg_temp.msg('m-p1', 'student', 1, 'x'))))),
    'nor can the course''s owner', 'your own team');
  perform pg_temp.refused(z, format('select record_progress_export(%L, ''export_upload'', %L)', e1, '[]'),
    'nor somebody on no course', 'your own team');
  perform pg_temp.refused(s1, format('select record_progress_export(%L, %L, %L)', e1, 'compliance_api', '[]'),
    'a student can''t claim a chat came through the Compliance API', 'claude.ai export');
  perform pg_temp.refused(null, format('set local role anon; select record_progress_export(%L, ''export_upload'', %L)', e1, '[]'),
    'a signed-out visitor can''t call it', 'permission denied');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*) from progress_chats where claude_conversation_id = 'conv-plant'$q$), '0',
    '(nothing was planted)');

  perform pg_temp.refused(s1, format('select record_progress_export(%L, ''export_upload'', %L)', e1, jsonb_build_array(
    pg_temp.chat('conv-bad', 'Bad', jsonb_build_array(jsonb_build_object('role', 'student', 'sent_at', '2027-01-20T10:00:00Z', 'text', 'x'))))),
    'a message without claude.ai''s id is refused', 'claude.ai id');
  perform pg_temp.refused(s1, format('select record_progress_export(%L, ''export_upload'', %L)', e1, jsonb_build_array(
    pg_temp.chat('conv-bad', 'Bad', '[]'))), 'a new chat with no messages is refused', 'at least one message');
  perform pg_temp.refused(s1, format('select record_progress_export(%L, ''export_upload'', %L)', e1, jsonb_build_array(
    pg_temp.chat('conv-bad', 'Bad', jsonb_build_array(pg_temp.msg('m-b1', 'staff', 1, 'x'))))),
    'a message from anyone but the student or Claude is refused', 'role');

  perform pg_temp.refused(s1, $q$insert into progress_chats (team_id, student_id, claude_conversation_id, title, started_at)
    values ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'conv-direct', 'Direct', now())$q$,
    'a student can''t write chats directly', 'permission denied');
  perform pg_temp.refused(s1, format('insert into progress_messages (chat_id, upload_id, position, role, sent_at, body) select chat_id, upload_id, 99, %L, now(), %L from progress_messages limit 1', 'student', 'x'),
    'nor messages', 'permission denied');
  perform pg_temp.refused(null, format('update progress_messages set claude_message_id = %L where id = %L', 'other', redacted_msg),
    'a recorded message keeps its claude.ai id, even for the database owner', 'not changed');

  -- ------------------------------------------------ saying no
  perform pg_temp.eq(pg_temp.val(s1, format('select exclude_progress_conversations(%L, %L)', e1, '{conv-personal,conv-cv}')), '2',
    'S1 says no to two chats');
  perform pg_temp.sees(s1, 'select 1 from progress_excluded_conversations', 2, 'S1 reads their own list of noes');
  perform pg_temp.eq(pg_temp.val(null, $q$select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
    where table_name = 'progress_excluded_conversations'$q$), 'student_id,claude_conversation_id,excluded_at',
    'which holds the chat''s id and nothing it said');
  for res in select unnest(array['a teammate', 'the owner', 'a TF', 'another course''s owner']) loop
    perform pg_temp.sees(case res when 'a teammate' then s2 when 'the owner' then o when 'a TF' then t else x end,
      'select 1 from progress_excluded_conversations', 0, format('%s reads none of it', res));
  end loop;
  perform pg_temp.refused(s1, $q$insert into progress_excluded_conversations (student_id, claude_conversation_id)
    values ('b0000000-0000-4000-8000-000000000002', 'conv-framed')$q$,
    'nobody writes the list directly (not even to say no for a teammate)', 'permission denied');
  perform pg_temp.refused(s1, format('select exclude_progress_conversations(%L, %L)', e1, '{conv-claim}'),
    'a chat already on the record can''t be taken back by saying no', 'Redact messages');
  perform pg_temp.refused(s2, format('select exclude_progress_conversations(%L, %L)', e2, '{conv-x}'),
    'a student says no only on their own team', 'your own team');

  -- An undecided chat (from Collage Capture) that the student then says no to leaves no rows.
  insert into progress_chats (id, team_id, student_id, claude_conversation_id, title, started_at) values
    ('71000000-0000-4000-8000-000000000001', e1::uuid, 'b0000000-0000-4000-8000-000000000001', 'conv-undecided', 'SENTINEL-UNDECIDED', now());
  insert into progress_uploads (id, chat_id, captured_at, via) values
    ('81000000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-000000000001', now(), 'capture_extension');
  insert into progress_messages (chat_id, upload_id, position, role, sent_at, body) values
    ('71000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', 1, 'student', now(), 'SENTINEL-UNDECIDED text');
  perform pg_temp.ok(s1, format('select exclude_progress_conversations(%L, %L)', e1, '{conv-undecided}'),
    'S1 says no to a chat Collage Capture found');
  perform pg_temp.eq(pg_temp.val(null, $q$select (select count(*) from progress_chats where claude_conversation_id = 'conv-undecided')
    + (select count(*) from progress_messages where body like 'SENTINEL-UNDECIDED%')$q$), '0', 'and it leaves no rows');

  -- Changing your mind: ticking a chat you once said no to puts it on the record and clears the no.
  res := pg_temp.val(s1, format('select record_progress_export(%L, ''export_upload'', %L)::text', e1, jsonb_build_array(
    pg_temp.chat('conv-cv', 'Actually about our pricing', jsonb_build_array(pg_temp.msg('m-v1', 'student', 1, 'Our pricing page.'))))));
  perform pg_temp.eq(res::jsonb->0->>'outcome', 'new', 'S1 later ticks a chat they said no to');
  perform pg_temp.sees(s1, $q$select 1 from progress_excluded_conversations where claude_conversation_id = 'conv-cv'$q$, 0,
    'and it is off the list of noes');
end $$;

rollback;
