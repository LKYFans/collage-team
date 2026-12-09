-- What 0064 promises students: a team's trail is read by its members and its
-- course's staff and nobody else; a chat is its author's (teammates see that an
-- included chat exists, not what was said in it); a chat the student hasn't
-- included is theirs alone, and excluding one leaves no rows; redaction erases
-- the text, keeps the fingerprint, and only the author can do it; and a team's
-- submissions are handed in by a member, as themselves, for their own team, and
-- never changed or removed by anybody afterwards (ORCHESTRATION.md section 9).
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0064_student_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0064. Everything runs in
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

-- The course side, as the owner set it up; each team's trail, as the capture
-- path (service role) wrote it.
insert into progress_terms (course_id, week1_starts_on) values
  ('c0000000-0000-4000-8000-000000000001', '2027-01-11'),
  ('c0000000-0000-4000-8000-000000000002', '2027-01-11');
insert into progress_milestones (id, course_id, deliverable, title, due_at) values
  ('f0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'claim', 'Claim registered', '2027-01-29 17:00+00'),
  ('f0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'dossier', 'Dossier', '2027-02-12 17:00+00'),
  ('f0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000002', 'claim', 'C2 claim', '2027-01-29 17:00+00');
insert into progress_projects (team_id, title) values
  ('e0000000-0000-4000-8000-000000000001', 'Zendesk: seats or resolutions?'),
  ('e0000000-0000-4000-8000-000000000002', 'Klarna: build or buy?');
insert into progress_sources (id, team_id, kind, recorded, added_by) values
  ('50000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'source',
   'Goldfarb, A. and Tucker, C. (2019) Digital economics. Journal of Economic Literature, 57(1), pp. 3-43.',
   'b0000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'evidence',
   'Interview: support lead, UK fintech', 'b0000000-0000-4000-8000-000000000002'),
  ('50000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000002', 'source',
   'Brynjolfsson, E. (2023) Generative AI at work.', 'b0000000-0000-4000-8000-000000000003');
-- S1: one included chat, two undecided. S2: one included. S3: one included.
insert into progress_chats (id, team_id, student_id, claude_conversation_id, title, decision, started_at) values
  ('70000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000001', 'conv-1', 'Framing the decision', 'include', '2027-01-12 10:00+00'),
  ('70000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000001', 'conv-2', 'SENTINEL-UNDECIDED to keep', 'undecided', '2027-01-13 10:00+00'),
  ('70000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000001', 'conv-3', 'SENTINEL-UNDECIDED to drop', 'undecided', '2027-01-14 10:00+00'),
  ('70000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000001',
   'b0000000-0000-4000-8000-000000000002', 'conv-4', 'Mei on pricing', 'include', '2027-01-15 10:00+00'),
  ('70000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000002',
   'b0000000-0000-4000-8000-000000000003', 'conv-5', 'Build or buy', 'include', '2027-01-16 10:00+00');
insert into progress_uploads (id, chat_id, captured_at, via) values
  ('80000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', '2027-01-12 11:00+00', 'capture_extension'),
  ('80000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', '2027-01-13 11:00+00', 'export_upload'),
  ('80000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000003', '2027-01-14 11:00+00', 'export_upload'),
  ('80000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-000000000004', '2027-01-15 11:00+00', 'capture_extension'),
  ('80000000-0000-4000-8000-000000000005', '70000000-0000-4000-8000-000000000005', '2027-01-16 11:00+00', 'compliance_api');
insert into progress_messages (id, chat_id, upload_id, position, role, sent_at, body, content_hash) values
  ('90000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001',
   '80000000-0000-4000-8000-000000000001', 0, 'student', '2027-01-12 10:00+00', 'SENTINEL-REDACT words S1 takes back', 'not-a-hash'),
  ('90000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000001',
   '80000000-0000-4000-8000-000000000001', 1, 'claude', '2027-01-12 10:01+00', 'A reply that stays.', ''),
  ('90000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000002',
   '80000000-0000-4000-8000-000000000002', 0, 'student', '2027-01-13 10:00+00', 'SENTINEL-UNDECIDED message', ''),
  ('90000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-000000000003',
   '80000000-0000-4000-8000-000000000003', 0, 'student', '2027-01-14 10:00+00', 'SENTINEL-EXCLUDED message', ''),
  ('90000000-0000-4000-8000-000000000005', '70000000-0000-4000-8000-000000000004',
   '80000000-0000-4000-8000-000000000004', 0, 'student', '2027-01-15 10:00+00', 'Mei''s words.', ''),
  ('90000000-0000-4000-8000-000000000006', '70000000-0000-4000-8000-000000000005',
   '80000000-0000-4000-8000-000000000005', 0, 'student', '2027-01-16 10:00+00', 'Team 2 words.', '');
insert into progress_chat_sources (chat_id, source_id) values
  ('70000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001'),
  ('70000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000001');
insert into progress_milestone_links (milestone_id, team_id, chat_id, source_id) values
  ('f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', null),
  ('f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', null, '50000000-0000-4000-8000-000000000001'),
  ('f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002', null);
-- Team 2 handed in its claim (imported earlier work: the service role may say who and when).
insert into progress_submissions (id, milestone_id, team_id, body, submitted_by, submitted_at) values
  ('60000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002',
   'Team 2: buy, then build the last mile.', 'a0000000-0000-4000-8000-000000000007', '2027-01-28 12:00+00');

-- ------------------------------------------------------------ the checks
do $$
declare
  o    uuid := 'a0000000-0000-4000-8000-000000000001';
  t    uuid := 'a0000000-0000-4000-8000-000000000002';
  x    uuid := 'a0000000-0000-4000-8000-000000000003';
  s1   uuid := 'a0000000-0000-4000-8000-000000000005';
  s2   uuid := 'a0000000-0000-4000-8000-000000000006';
  s3   uuid := 'a0000000-0000-4000-8000-000000000007';
  s4   uuid := 'a0000000-0000-4000-8000-000000000008';
  z    uuid := 'a0000000-0000-4000-8000-000000000009';
  e1   text := 'e0000000-0000-4000-8000-000000000001';
  e2   text := 'e0000000-0000-4000-8000-000000000002';
  m1   text := 'f0000000-0000-4000-8000-000000000001';
  m4   text := 'f0000000-0000-4000-8000-000000000004';
  inc  text := '70000000-0000-4000-8000-000000000001';  -- S1's included chat
  keep text := '70000000-0000-4000-8000-000000000002';  -- S1's undecided chat, to include
  drop_ text := '70000000-0000-4000-8000-000000000003'; -- S1's undecided chat, to exclude
  mei  text := '70000000-0000-4000-8000-000000000004';  -- S2's included chat
  msg  text := '90000000-0000-4000-8000-000000000001';
  src  text := '50000000-0000-4000-8000-000000000001';  -- added by S1
  ev   text := '50000000-0000-4000-8000-000000000002';  -- added by S2
  sub2 text := '60000000-0000-4000-8000-000000000002';  -- Team 2's claim
  sub1 text;
  first_stamp text;
  hash_before text;
  tbl  text;
  who  record;
begin
  -- ------------------------------------------------ team isolation (reads)
  -- Team 2 reads none of Team 1's trail, and an outsider reads none of anyone's.
  foreach tbl in array array['progress_projects', 'progress_sources', 'progress_chats', 'progress_uploads',
    'progress_messages', 'progress_chat_sources', 'progress_milestone_links', 'progress_marks', 'progress_submissions'] loop
    perform pg_temp.sees(s3, format('select 1 from %I where %s', tbl,
      case when tbl in ('progress_uploads', 'progress_messages', 'progress_chat_sources')
           then format('chat_id in (%L, %L, %L, %L)', inc, keep, drop_, mei)
           else format('team_id = %L', e1) end),
      0, format('Team 2 reads none of Team 1''s %s', tbl));
    perform pg_temp.sees(z, format('select 1 from %I', tbl), 0, format('somebody on no course reads no %s', tbl));
    perform pg_temp.sees(x, format('select 1 from %I where %s', tbl,
      case when tbl in ('progress_uploads', 'progress_messages', 'progress_chat_sources')
           then format('chat_id in (%L, %L, %L, %L)', inc, keep, drop_, mei)
           else format('team_id in (%L, %L)', e1, e2) end),
      0, format('another course''s instructor reads none of C1''s %s', tbl));
  end loop;
  perform pg_temp.sees(s4, format('select 1 from progress_milestones where course_id = %L', 'c0000000-0000-4000-8000-000000000001'), 0,
    'a student on another course reads none of C1''s milestones');
  perform pg_temp.sees(z, 'select 1 from progress_milestones', 0, 'somebody on no course reads no milestones');
  perform pg_temp.sees(s3, format('select 1 from progress_milestones where course_id = %L', 'c0000000-0000-4000-8000-000000000001'), 2,
    'every student on C1 reads C1''s milestones');
  perform pg_temp.sees(s1, 'select 1 from progress_sources', 2, 'a student reads their own team''s sources');
  perform pg_temp.sees(s1, 'select 1 from progress_projects', 1, 'and their own team''s project only');
  perform pg_temp.refused(null, 'set local role anon; select 1 from progress_chats', 'a signed-out visitor reads nothing',
    'permission denied');

  -- ------------------------------------------------ a chat is its author's
  perform pg_temp.sees(s1, 'select 1 from progress_chats', 4, 'S1 lists their own three chats and Mei''s included one');
  perform pg_temp.sees(s2, format('select 1 from progress_chats where id = %L', inc), 1,
    'a teammate sees that S1''s included chat exists (its timeline entry)');
  perform pg_temp.sees(s2, format('select 1 from progress_messages where chat_id = %L', inc), 0,
    'but reads none of what was said in it');
  perform pg_temp.sees(s2, format('select 1 from progress_uploads where chat_id = %L', inc), 0,
    'nor its captures');
  perform pg_temp.sees(s2, format('select 1 from progress_chats where id in (%L, %L)', keep, drop_), 0,
    'a teammate doesn''t see S1''s undecided chats at all');
  perform pg_temp.sees(s2, format('select 1 from progress_chat_sources where chat_id = %L', keep), 0,
    'nor what an undecided chat drew on');
  perform pg_temp.sees(s2, format('select 1 from progress_milestone_links where chat_id = %L', keep), 0,
    'nor a milestone link to one');
  perform pg_temp.sees(s1, format('select 1 from progress_messages where chat_id = %L', keep), 1,
    'S1 reads their own undecided chat');
  for who in select * from (values (o, 'the owner'), (t, 'a TF')) v(uid, name) loop
    perform pg_temp.sees(who.uid, format('select 1 from progress_chats where id in (%L, %L)', keep, drop_), 0,
      format('%s doesn''t see an undecided chat', who.name));
    perform pg_temp.sees(who.uid, format('select 1 from progress_messages where chat_id in (%L, %L)', keep, drop_), 0,
      format('%s reads none of its messages', who.name));
    perform pg_temp.sees(who.uid, format('select 1 from progress_uploads where chat_id in (%L, %L)', keep, drop_), 0,
      format('%s reads none of its captures', who.name));
    perform pg_temp.sees(who.uid, format('select 1 from progress_messages where chat_id = %L', inc), 2,
      format('%s reads an included chat in full', who.name));
  end loop;
  -- A teammate reads zero rows of another member's messages and captures,
  -- whatever state each chat is in (ORCHESTRATION.md rule 13). Both ways round,
  -- and only after making sure those rows exist, so a zero means "refused".
  for who in select * from (values (s2, s1, 'S2', 'S1'), (s1, s2, 'S1', 'S2')) v(reader, author, rname, aname) loop
    foreach tbl in array array['progress_messages', 'progress_uploads'] loop
      perform pg_temp.eq(pg_temp.val(null, format(
        'select count(*) > 0 from %I x join progress_chats c on c.id = x.chat_id join students s on s.id = c.student_id'
        ' where s.user_id = %L', tbl, who.author)), 'true',
        format('%s has %s on record', who.aname, tbl));
      perform pg_temp.sees(who.reader, format(
        'select 1 from %I where chat_id in (select c.id from progress_chats c join students s on s.id = c.student_id'
        ' where s.user_id = %L)', tbl, who.author), 0,
        format('so a teammate, %s, reads none of %s''s %s', who.rname, who.aname, tbl));
    end loop;
  end loop;

  -- ------------------------------------------------ include / exclude
  perform pg_temp.refused(s2, format('select decide_progress_chat(%L, true)', keep),
    'a teammate can''t include S1''s chat', 'Only the person whose chat it is');
  perform pg_temp.refused(o, format('select decide_progress_chat(%L, false)', keep),
    'the owner can''t exclude a student''s chat', 'Only the person whose chat it is');
  perform pg_temp.refused(s1, format('update progress_chats set decision = %L where id = %L', 'include', keep),
    'a student can''t include a chat by editing it', 'permission denied');
  perform pg_temp.eq(pg_temp.val(s1, format('select decide_progress_chat(%L, true)', keep)), 'include', 'S1 includes a chat');
  perform pg_temp.sees(s2, format('select 1 from progress_chats where id = %L', keep), 1,
    'and now it shows on the team''s timeline');
  perform pg_temp.sees(o, format('select 1 from progress_messages where chat_id = %L', keep), 1,
    'and staff read it');
  perform pg_temp.eq(pg_temp.val(s1, format('select decide_progress_chat(%L, false)', drop_)), 'exclude', 'S1 excludes a chat');
  perform pg_temp.eq(pg_temp.val(null, format(
    'select (select count(*) from progress_chats where id = %1$L) + (select count(*) from progress_uploads where chat_id = %1$L)'
    ' + (select count(*) from progress_messages where chat_id = %1$L)', drop_)), '0',
    'an excluded chat leaves no rows: not the chat, its captures or its messages');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*) from progress_messages where body like '%SENTINEL-EXCLUDED%'$q$), '0',
    'its words are nowhere in the database');
  perform pg_temp.refused(s1, format('select decide_progress_chat(%L, false)', inc),
    'an included chat can''t be excluded afterwards', 'already on your record');
  perform pg_temp.refused(null, format('delete from progress_chats where id = %L', inc),
    'nobody deletes an included chat directly, the service role included (its author can, through 0069)', 'stays on the record');
  perform pg_temp.refused(null, format('update progress_chats set decision = %L where id = %L', 'undecided', inc),
    'nor takes it back off the record', 'stays on the record');
  perform pg_temp.refused(null, format('update progress_chats set student_id = %L where id = %L',
    'b0000000-0000-4000-8000-000000000002', inc), 'a chat stays with the student it was captured for', 'stays with');
  perform pg_temp.refused(null, format($q$insert into progress_chats (team_id, student_id, title, started_at)
    values (%L, 'b0000000-0000-4000-8000-000000000003', 'Planted', now())$q$, e1),
    'a chat can''t be filed under somebody off the team', 'somebody on the team');

  -- ------------------------------------------------ course targets
  -- The share of own evidence a course asks for is the course's to set, between 0 and 1.
  perform pg_temp.ok(o, $q$update progress_terms set own_evidence_share = 0.25 where course_id = 'c0000000-0000-4000-8000-000000000001'$q$,
    'the owner sets the course''s own-evidence target');
  perform pg_temp.eq(pg_temp.val(s1, $q$select own_evidence_share::text from progress_terms where course_id = 'c0000000-0000-4000-8000-000000000001'$q$),
    '0.25', 'a student on the course reads it');
  perform pg_temp.refused(o, $q$update progress_terms set own_evidence_share = 1.5 where course_id = 'c0000000-0000-4000-8000-000000000001'$q$,
    'a target above 1 is refused', 'own_evidence_share');
  perform pg_temp.refused(o, $q$update progress_terms set own_evidence_share = -0.1 where course_id = 'c0000000-0000-4000-8000-000000000001'$q$,
    'a target below 0 is refused', 'own_evidence_share');
  begin
    perform pg_temp.as_user(s1);
    update progress_terms set own_evidence_share = 0 where course_id = 'c0000000-0000-4000-8000-000000000001';
  exception when others then null;
  end;
  perform pg_temp.as_admin();
  perform pg_temp.eq(pg_temp.val(null, $q$select own_evidence_share::text from progress_terms where course_id = 'c0000000-0000-4000-8000-000000000001'$q$),
    '0.25', 'a student can''t change it');

  -- ------------------------------------------------ redaction
  hash_before := pg_temp.val(null, format('select content_hash from progress_messages where id = %L', msg));
  perform pg_temp.eq(hash_before, encode(sha256(convert_to('SENTINEL-REDACT words S1 takes back', 'UTF8')), 'hex'),
    'a message''s fingerprint is set by the database from its text');
  perform pg_temp.refused(s2, format('select redact_progress_message(%L)', msg),
    'a teammate can''t redact S1''s message', 'Only the person whose chat it is');
  perform pg_temp.refused(o, format('select redact_progress_message(%L)', msg),
    'the owner can''t redact a student''s message', 'Only the person whose chat it is');
  perform pg_temp.refused(t, format('select redact_progress_message(%L)', msg),
    'a TF can''t either', 'Only the person whose chat it is');
  perform pg_temp.refused(s1, format('update progress_messages set body = null where id = %L', msg),
    'a student can''t redact by editing the row', 'permission denied');
  first_stamp := pg_temp.val(s1, format('select redact_progress_message(%L)', msg));
  perform pg_temp.ok(s1, 'select 1', 'S1 redacts their own message');
  perform pg_temp.eq(pg_temp.val(null, format('select body is null from progress_messages where id = %L', msg)), 'true',
    'its text is gone from the database, not hidden');
  perform pg_temp.eq(pg_temp.val(null, format('select content_hash from progress_messages where id = %L', msg)), hash_before,
    'its fingerprint stays');
  perform pg_temp.eq(pg_temp.val(null, format('select redacted_by from progress_messages where id = %L', msg)), s1::text,
    'and it records who redacted it');
  perform pg_temp.eq(pg_temp.val(o, format('select coalesce(body, %L) from progress_messages where id = %L', '(no text)', msg)),
    '(no text)', 'staff see a redacted message with no text');
  perform pg_temp.eq(pg_temp.val(s1, format('select redact_progress_message(%L)', msg)), first_stamp,
    'redacting again changes nothing (same time)');
  perform pg_temp.refused(null, format('update progress_messages set body = %L, redacted_at = null where id = %L', 'back', msg),
    'nobody un-redacts, the service role included', 'already redacted');
  perform pg_temp.refused(null, format('update progress_messages set body = %L where id = %L', 'Edited',
    '90000000-0000-4000-8000-000000000002'), 'nobody edits a message''s text', 'redacted, not changed');
  perform pg_temp.refused(null, format('update progress_messages set content_hash = %L where id = %L', 'x',
    '90000000-0000-4000-8000-000000000002'), 'nobody changes a message''s fingerprint', 'redacted, not changed');
  perform pg_temp.refused(null, format('delete from progress_messages where id = %L', '90000000-0000-4000-8000-000000000002'),
    'nobody deletes one message', 'redacted, not removed');
  perform pg_temp.refused(null, format($q$insert into progress_messages (chat_id, upload_id, position, role, sent_at, body)
    values (%L, '80000000-0000-4000-8000-000000000001', 9, 'student', now(), null)$q$, inc),
    'a message is recorded with its text', 'recorded with its text');
  perform pg_temp.refused(null, format($q$insert into progress_messages (chat_id, upload_id, position, role, sent_at, body)
    values (%L, '80000000-0000-4000-8000-000000000004', 9, 'student', now(), 'x')$q$, inc),
    'a message can''t claim another chat''s capture', 'another chat');

  perform pg_temp.refused(s2, format('select redact_progress_source(%L)', src),
    'a teammate can''t redact a source S1 added', 'Only the person who added');
  perform pg_temp.refused(o, format('select redact_progress_source(%L)', src),
    'the owner can''t redact a team''s source', 'Only the person who added');
  perform pg_temp.ok(s1, format('select redact_progress_source(%L)', src), 'S1 redacts a source they added');
  perform pg_temp.eq(pg_temp.val(s2, format('select coalesce(recorded, %L) from progress_sources where id = %L', '(gone)', src)),
    '(gone)', 'its words are gone for the team');
  perform pg_temp.refused(null, format('update progress_sources set recorded = %L where id = %L', 'Edited', ev),
    'nobody edits a source', 'redacted, not changed');
  perform pg_temp.refused(null, format('update progress_sources set recorded = %L, redacted_at = null where id = %L', 'Back', src),
    'nor brings a redacted one back', 'already redacted');

  -- ------------------------------------------------ submissions (section 9)
  perform pg_temp.ok(s1, format($q$insert into progress_submissions (milestone_id, team_id, body)
    values (%L, %L, 'Price AI-resolved tickets per resolution.')$q$, m1, e1), 'a member hands in their team''s claim');
  sub1 := pg_temp.val(null, format('select id from progress_submissions where team_id = %L', e1));
  perform pg_temp.eq(pg_temp.val(null, format('select submitted_by from progress_submissions where id = %L', sub1)), s1::text,
    'it is recorded as handed in by them');
  perform pg_temp.eq(pg_temp.val(null, format('select submitted_at = now() from progress_submissions where id = %L', sub1)), 'true',
    'and when: now');
  perform pg_temp.eq(pg_temp.val(null, format('select content_hash from progress_submissions where id = %L', sub1)),
    encode(sha256(convert_to('Price AI-resolved tickets per resolution.', 'UTF8')), 'hex'),
    'with a fingerprint of its words');
  perform pg_temp.sees(s2, format('select 1 from progress_submissions where id = %L', sub1), 1, 'the teammate reads it');
  perform pg_temp.sees(t, format('select 1 from progress_submissions where id = %L', sub1), 1, 'and so does a TF');
  perform pg_temp.refused(s1, format($q$insert into progress_submissions (milestone_id, team_id, body, submitted_by)
    values (%L, %L, 'As S2', %L)$q$, m1, e1, s2), 'a member can''t hand in as somebody else', 'permission denied');
  perform pg_temp.refused(s1, format($q$insert into progress_submissions (milestone_id, team_id, body, submitted_at)
    values (%L, %L, 'Backdated', '2027-01-01')$q$, m1, e1), 'nor backdate it', 'permission denied');
  perform pg_temp.refused(s1, format($q$insert into progress_submissions (milestone_id, team_id, body)
    values (%L, %L, 'For Team 2')$q$, m1, e2), 'a member can''t hand in for another team', 'row-level security');
  perform pg_temp.refused(s3, format($q$insert into progress_submissions (milestone_id, team_id, body)
    values (%L, %L, 'For Team 1')$q$, m1, e1), 'a student on another team can''t either', 'row-level security');
  perform pg_temp.refused(o, format($q$insert into progress_submissions (milestone_id, team_id, body)
    values (%L, %L, 'Owner words')$q$, m1, e1), 'the owner can''t hand in a team''s words', 'row-level security');
  perform pg_temp.refused(s1, format($q$insert into progress_submissions (milestone_id, team_id, body)
    values (%L, %L, 'Wrong course')$q$, m4, e1), 'nor for another course''s milestone', 'another course');
  for who in select * from (values (s1, 'the member who handed it in'), (s2, 'a teammate'), (o, 'the owner'), (t, 'a TF')) v(uid, name) loop
    perform pg_temp.refused(who.uid, format('update progress_submissions set body = %L where id = %L', 'Changed', sub1),
      format('%s can''t change a submission', who.name), 'permission denied');
    perform pg_temp.refused(who.uid, format('delete from progress_submissions where id = %L', sub1),
      format('%s can''t remove one', who.name), 'permission denied');
  end loop;
  perform pg_temp.refused(null, format('update progress_submissions set body = %L where id = %L', 'Changed', sub1),
    'nor can the service role change one', 'can''t be changed or removed');
  perform pg_temp.refused(null, format('delete from progress_submissions where id = %L', sub1),
    'or remove one', 'can''t be changed or removed');
  perform pg_temp.ok(s2, format($q$insert into progress_submissions (milestone_id, team_id, body)
    values (%L, %L, 'Price AI-resolved tickets per resolution, with a floor.')$q$, m1, e1), 'a new version is handed in instead');
  perform pg_temp.sees(s1, format('select 1 from progress_submissions where team_id = %L and milestone_id = %L', e1, m1), 2,
    'and both versions stay on record');
  perform pg_temp.refused(null, format('delete from progress_milestones where id = %L', m1),
    'a milestone with work handed in can''t be deleted', 'handed work in');
  perform pg_temp.refused(o, format('delete from progress_milestones where id = %L', m1),
    'not even by the owner', 'handed work in');

  -- ------------------------------------------------ marks
  perform pg_temp.refused(o, format($q$insert into progress_marks (milestone_id, team_id, submission_id, decision)
    values (%L, %L, %L, 'approved')$q$, m1, e1, sub2), 'the owner can''t attach a mark to another team''s submission',
    'another milestone or team');
  perform pg_temp.ok(o, format($q$insert into progress_marks (milestone_id, team_id, submission_id, decision)
    values (%L, %L, %L, 'approved')$q$, m1, e1, sub1), 'the owner marks Team 1''s claim approved');
  perform pg_temp.eq(pg_temp.val(null, format('select decided_by from progress_marks where team_id = %L and milestone_id = %L', e1, m1)),
    o::text, 'the decision records who made it');
  perform pg_temp.refused(o, format('update progress_marks set submission_id = %L where team_id = %L and milestone_id = %L', sub2, e1, m1),
    'nor move a mark onto another team''s submission', 'another milestone or team');
  perform pg_temp.refused(t, format($q$insert into progress_marks (milestone_id, team_id, decision) values (%L, %L, 'revise')$q$, m1, e2),
    'a TF can''t mark (the owner decides)', 'row-level security');
  perform pg_temp.eq(pg_temp.val(s1, format($q$with u as (update progress_marks set decision = 'revise' where team_id = %L returning 1)
    select count(*) from u$q$, e1)), '0', 'a student can''t change their own team''s mark (no rows change)');
  perform pg_temp.eq(pg_temp.val(s1, format('select decision from progress_marks where team_id = %L', e1)), 'approved',
    '(and the mark is unchanged)');
  perform pg_temp.refused(x, format($q$insert into progress_marks (milestone_id, team_id, decision) values (%L, %L, 'revise')$q$, m1, e2),
    'another course''s instructor can''t mark a C1 team', 'row-level security');
  perform pg_temp.eq(pg_temp.val(null, format('select body from progress_submissions where id = %L', sub1)),
    'Price AI-resolved tickets per resolution.', 'after all that, the team''s words are exactly as handed in');

  -- ------------------------------------------------ course rows
  perform pg_temp.refused(o, format('update progress_milestones set course_id = %L where id = %L', 'c0000000-0000-4000-8000-000000000002', m1),
    'a milestone stays in its course', 'stays in its course');
  perform pg_temp.refused(null, format('update progress_milestones set course_id = %L where id = %L', 'c0000000-0000-4000-8000-000000000002', m1),
    'even for the service role', 'stays in its course');
  perform pg_temp.refused(s1, format($q$insert into progress_milestones (course_id, title) values (%L, 'Mine')$q$,
    'c0000000-0000-4000-8000-000000000001'), 'a student can''t add a milestone', 'row-level security');
  perform pg_temp.eq(pg_temp.val(t, format($q$with u as (update progress_projects set title = 'Renamed' where team_id = %L returning 1)
    select count(*) from u$q$, e1)), '0', 'a TF can''t rename a team''s project (no rows change)');

  -- ------------------------------------------------ people removed
  perform pg_temp.ok(null, format('delete from auth.users where id = %L', s1), 'S1''s account can be deleted');
  perform pg_temp.eq(pg_temp.val(null, format('select body || '' / '' || coalesce(submitted_by::text, ''nobody'') from progress_submissions where id = %L', sub1)),
    'Price AI-resolved tickets per resolution. / nobody', 'their submission stays, without their name');
  perform pg_temp.eq(pg_temp.val(null, format('select (body is null) || '' / '' || content_hash || '' / '' || coalesce(redacted_by::text, ''nobody'') from progress_messages where id = %L', msg)),
    'true / ' || hash_before || ' / nobody', 'a message they redacted stays redacted, fingerprint kept');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_sources where id = %L and recorded is null and redacted_at is not null', src)), '1',
    'a source they redacted stays redacted');
  perform pg_temp.ok(null, format('delete from students where id = %L', 'b0000000-0000-4000-8000-000000000002'), 'S2 can be taken off the roster');
  perform pg_temp.eq(pg_temp.val(null, format('select recorded || '' / '' || coalesce(added_by::text, ''nobody'') from progress_sources where id = %L', ev)),
    'Interview: support lead, UK fintech / nobody', 'the evidence they added stays, without their name');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_chats where id = %L', mei)), '0',
    'their own chats go with them (a chat is its author''s)');

  -- ------------------------------------------------ whole-team removal
  perform pg_temp.ok(null, format('delete from teams where id = %L', e2), 'deleting a whole team still works');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_submissions where team_id = %L', e2)), '0',
    'and takes its submissions and chats with it');
  perform pg_temp.ok(null, format('delete from teams where id = %L', e1), 'even a team with included chats and redactions');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_messages where chat_id = %L', inc)), '0',
    '(everything of it goes)');
  perform pg_temp.ok(null, $q$insert into progress_submissions (milestone_id, team_id, body)
    values ('f0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000004', 'C2 claim')$q$, '(Team 4 hands in on C2)');
  perform pg_temp.ok(null, format('delete from courses where id = %L', 'c0000000-0000-4000-8000-000000000002'),
    'deleting a whole course still works, work handed in and all');
  perform pg_temp.eq(pg_temp.val(null, format('select count(*) from progress_milestones where id = %L', m4)), '0',
    '(its milestones go with it)');
end $$;

rollback;
