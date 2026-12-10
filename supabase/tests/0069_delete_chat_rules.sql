-- What 0069 promises: a student can delete a chat of their own from the
-- record, and nobody else can (not a teammate, not the teaching team, not a
-- stranger). The chat goes with everything captured for it, its words are
-- nowhere in the database, nothing links to it, and its claude.ai id is
-- remembered as a no so later captures leave it out unless it's ticked again.
-- Nothing deletes an included chat any other way, the service role included.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0069_delete_chat_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0069. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims. Counted as A5 by
-- `npm run eval:trace` (docs/trace/EVALS.md, "Database checks").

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
  s1   uuid := 'a0000000-0000-4000-8000-000000000005';
  s2   uuid := 'a0000000-0000-4000-8000-000000000006';
  s3   uuid := 'a0000000-0000-4000-8000-000000000007';
  z    uuid := 'a0000000-0000-4000-8000-000000000009';
  e1   text := 'e0000000-0000-4000-8000-000000000001';
  keep text;
  gone text;
  src  uuid;
  ms   uuid;
  res  text;
begin
  -- S1 puts two chats on the record: one to keep, one to delete later.
  res := pg_temp.val(s1, format('select record_progress_export(%L, ''export_upload'', %L)::text', e1, jsonb_build_array(
    pg_temp.chat('conv-keep', 'Pricing models', jsonb_build_array(
      pg_temp.msg('m-k1', 'student', 1, 'Compare seat and outcome pricing.'),
      pg_temp.msg('m-k2', 'claude', 2, 'Seats are predictable; outcomes track value.'))),
    pg_temp.chat('conv-gone', 'Cover letter', jsonb_build_array(
      pg_temp.msg('m-g1', 'student', 1, 'SENTINEL-DELETED my cover letter for the internship'),
      pg_temp.msg('m-g2', 'claude', 2, 'SENTINEL-DELETED Dear hiring manager'))))));
  perform pg_temp.eq(jsonb_path_query_array(res::jsonb, '$[*].outcome')::text, '["new", "new"]', 'S1 puts two chats on the record');
  keep := pg_temp.val(null, $q$select id from progress_chats where claude_conversation_id = 'conv-keep'$q$);
  gone := pg_temp.val(null, $q$select id from progress_chats where claude_conversation_id = 'conv-gone'$q$);

  -- The chat to delete drew on a source, and a milestone built on it.
  insert into progress_sources (team_id, kind, recorded, added_by)
  values (e1::uuid, 'source', 'Goldfarb & Tucker (2019). Digital economics.', 'b0000000-0000-4000-8000-000000000001')
  returning id into src;
  insert into progress_milestones (course_id, title) values ('c0000000-0000-4000-8000-000000000001', 'Claim') returning id into ms;
  insert into progress_chat_sources (chat_id, source_id) values (gone::uuid, src);
  insert into progress_milestone_links (milestone_id, team_id, chat_id) values (ms, e1::uuid, gone::uuid);
  perform pg_temp.sees(s2, format('select 1 from progress_chats where id = %L', gone), 1,
    'before: S2 sees on the team''s record that the chat exists');
  perform pg_temp.sees(o, format('select 1 from progress_messages where chat_id = %L', gone), 2,
    'before: the owner reads its messages');

  -- --------------------------------------------- only its author deletes it
  perform pg_temp.refused(s2, format('select delete_progress_chat(%L)', gone),
    'a teammate can''t delete S1''s chat', 'only the person whose chat');
  perform pg_temp.refused(o, format('select delete_progress_chat(%L)', gone),
    'the course owner can''t delete it', 'only the person whose chat');
  perform pg_temp.refused(t, format('select delete_progress_chat(%L)', gone),
    'a TF can''t delete it', 'only the person whose chat');
  perform pg_temp.refused(s3, format('select delete_progress_chat(%L)', gone),
    'a student on another team can''t delete it', 'only the person whose chat');
  perform pg_temp.refused(z, format('select delete_progress_chat(%L)', gone),
    'someone on no course can''t delete it', 'only the person whose chat');
  perform pg_temp.refused(s1, format('delete from progress_chats where id = %L', gone),
    'S1 can''t delete rows directly either: only through the function', 'permission denied');
  perform pg_temp.refused(null, format('delete from progress_chats where id = %L', gone),
    'nor can the service role delete an included chat directly', 'stays on the record');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_messages where chat_id = %L', gone)), '2',
    'after all that, the chat and its messages are all still there');

  -- -------------------------------------------------------- S1 deletes it
  perform pg_temp.ok(s1, format('select delete_progress_chat(%L)', gone), 'S1 deletes their own chat');
  perform pg_temp.eq(pg_temp.val(null, format(
    'select (select count(*) from progress_chats where id = %1$L) + (select count(*) from progress_uploads where chat_id = %1$L)'
    ' + (select count(*) from progress_messages where chat_id = %1$L) + (select count(*) from progress_chat_sources where chat_id = %1$L)'
    ' + (select count(*) from progress_milestone_links where chat_id = %1$L)', gone)), '0',
    'it leaves no rows: not the chat, its uploads, messages, source links or milestone links');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*) from progress_messages where body like '%SENTINEL-DELETED%'$q$), '0',
    'its words are nowhere in the database');
  perform pg_temp.sees(o, $q$select 1 from progress_chats where claude_conversation_id = 'conv-gone'$q$, 0,
    'the owner no longer sees it, and nothing marks where it was');
  perform pg_temp.sees(s2, $q$select 1 from progress_chats where claude_conversation_id = 'conv-gone'$q$, 0,
    'nor does S2');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_sources where id = %L', src)), '1',
    'the source it drew on stays in the team''s dossier');
  perform pg_temp.sees(s1, $q$select 1 from progress_excluded_conversations where claude_conversation_id = 'conv-gone'$q$, 1,
    'its claude.ai id is remembered as a no, for S1');
  perform pg_temp.sees(s2, $q$select 1 from progress_excluded_conversations where claude_conversation_id = 'conv-gone'$q$, 0,
    'and only S1 can read that');
  perform pg_temp.refused(s1, format('select delete_progress_chat(%L)', gone),
    'deleting it again finds nothing to delete', 'isn''t there any more');

  -- --------------------------------------------- the rest of the record stays
  perform pg_temp.sees(o, format('select 1 from progress_messages where chat_id = %L', keep), 2,
    'S1''s other chat is untouched, and the owner still reads it');
  perform pg_temp.refused(null, format('delete from progress_chats where id = %L', keep),
    'and the guard is back in place for every other chat', 'stays on the record');

  -- --------------------------------------------- later captures leave it out
  res := pg_temp.val(s1, format('select record_progress_export(%L, ''export_upload'', %L)::text', e1, jsonb_build_array(
    pg_temp.chat('conv-gone', 'Cover letter', jsonb_build_array(
      pg_temp.msg('m-g1', 'student', 1, 'Back on the record on purpose'))))));
  perform pg_temp.eq(res::jsonb->0->>'outcome', 'new', 'if S1 ticks it again, it comes back as a new chat');
  perform pg_temp.sees(s1, $q$select 1 from progress_excluded_conversations where claude_conversation_id = 'conv-gone'$q$, 0,
    'and the no is cleared');
  perform pg_temp.eq(pg_temp.val(null, $q$select string_agg(m.body, ' | ') from progress_messages m
    join progress_chats c on c.id = m.chat_id where c.claude_conversation_id = 'conv-gone'$q$),
    'Back on the record on purpose', 'holding only what was sent this time, nothing from before');
end $$;

rollback;
