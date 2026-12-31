-- 0074: student workspaces, and the ledger of what each student did in them.
--
-- Run in Supabase → SQL Editor, after 0073. Safe to re-run.
--
-- THE NEED. Students may use AI freely on a term project, and the instructor
-- wants to see how each student and each team used it. That record is only
-- worth reading if a student can neither leave something out of it nor put
-- something false into it.
--
-- THE SHAPE.
--
--   workspaces        one canvas per student per project. The row is made by the
--                     student accepting that their work here is recorded, so a
--                     workspace nobody accepted for does not exist.
--   workspace_blocks  what is on the canvas: a Claude chat, a doc, a note or a
--                     link. Removing one stamps removed_at. Nothing deletes it,
--                     so an old ledger row can still open its prompt.
--   ai_messages       every prompt and reply, whole.
--   ledger_events     who did what, when. One row per action, never changed. The
--                     team is stamped as it was at that moment, with no foreign
--                     key, so re-forming teams rewrites nothing (as 0067).
--
-- WHO WRITES THE LEDGER. Only the database:
--
--   - Anything that changes a block (added, moved, resized, renamed, edited, a
--     link set, removed) is logged by a trigger on the block. The row and the
--     change are one write, so neither can happen without the other.
--   - Accepting the notice is logged by accept_recording.
--   - Looking at things changes no row, so the app reports it: ledger_log takes
--     only started, left, opened, closed and link opened, and only from the
--     workspace's own student. It takes no details from the caller.
--   - A prompt and its reply are written together by record_ai_turn. It wants the
--     app server's secret as well as the student's own sign-in, so a student
--     holding their own token can't write one, and the server can't write one
--     for anybody but the student who asked.
--
-- THE SECRET. The service-role key would do this too, but it passes every rule
-- in the database, and this needs one function. So the server holds
-- LEDGER_SERVER_SECRET in its environment and this database holds only its
-- SHA-256, in ledger_server_key, which no API role can read. Until a digest is
-- there, the Claude chat is off. `node scripts/ledger-secret.mjs` makes a secret
-- and prints the line to run here.
--
-- TYPING. A doc saves every second or two, and a row per save would bury
-- everything else. The first save after a quiet spell opens a stretch
-- (edit_started_at, edit_from_chars). It is logged as one row, with how many
-- characters it added or took away, by the first save 30 seconds or more later.
-- A stretch that stopped sooner is logged by the next thing that settles it:
-- the student doing anything ledger_log reports, the block being removed, or
-- somebody opening the ledger (ledger_settle). It then carries the time of the
-- last save, not the time it was settled.
--
-- WHO READS. A student reads their own workspace, messages and ledger rows, and
-- their project teammates' workspaces and messages, but not their ledgers. The
-- course's staff read all of it.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.project_staff(uuid)') is null
     or to_regprocedure('public.project_course(uuid)') is null
     or to_regprocedure('public.my_project_team(uuid)') is null
     or to_regprocedure('public.project_current_set(uuid)') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'team_sets'
                       and column_name = 'own') then
    raise exception 'Missing projects or their teams -- run every migration through 0073 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------------ tables
create table if not exists workspaces (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references projects(id) on delete cascade,
  student_id      uuid not null references students(id) on delete cascade,
  -- When the student accepted that their work here is recorded and that staff
  -- can see it. Never null: accepting is what makes the row.
  acknowledged_at timestamptz not null default now(),
  unique (project_id, student_id)
);
create index if not exists workspaces_student_idx on workspaces (student_id);

create table if not exists workspace_blocks (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references workspaces(id) on delete cascade,
  kind            text not null check (kind in ('chat', 'doc', 'note', 'link')),
  x               int  not null check (x between -100000 and 100000),
  y               int  not null check (y between -100000 and 100000),
  w               int  not null check (w between 160 and 4000),
  h               int  not null check (h between 100 and 4000),
  z               int  not null default 0,
  title           text not null check (length(btrim(title)) between 1 and 120),
  -- A doc's or a note's text, or a link's address. A chat's words are in
  -- ai_messages. A link is http or https and nothing else, because teammates
  -- and staff press it.
  body            text not null default '',
  -- The sitting that last wrote this block, for the rows its changes log.
  session_id      uuid not null,
  -- A stretch of typing not logged yet: when it began, and how long the text
  -- was before it. Both null when there is none.
  edit_started_at timestamptz,
  edit_from_chars int,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  removed_at      timestamptz,
  constraint workspace_blocks_body_check check (
    case kind
      when 'chat' then body = ''
      when 'link' then body = '' or (body ~* '^https?://[^[:space:]]+$' and length(body) <= 2000)
      when 'note' then length(body) <= 5000
      else length(body) <= 200000
    end),
  constraint workspace_blocks_edit_check check ((edit_started_at is null) = (edit_from_chars is null))
);
create index if not exists workspace_blocks_workspace_idx on workspace_blocks (workspace_id);
create index if not exists workspace_blocks_unsettled_idx on workspace_blocks (workspace_id)
  where edit_started_at is not null;

create table if not exists ai_messages (
  id         bigint generated always as identity primary key,
  block_id   uuid not null references workspace_blocks(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null check (length(content) between 1 and 200000),
  -- Which model answered. Null on a prompt.
  model      text check (length(model) between 1 and 120),
  created_at timestamptz not null default now(),
  constraint ai_messages_answered_by_check check ((role = 'assistant') = (model is not null))
);
create index if not exists ai_messages_block_idx on ai_messages (block_id, id);

create table if not exists ledger_events (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  course_id    uuid not null references courses(id) on delete cascade,
  project_id   uuid not null references projects(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  -- The team as it was. No foreign key: the team can be deleted, this can't.
  team_id      uuid,
  team_name    text,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  block_id     uuid references workspace_blocks(id) on delete cascade,
  block_title  text,
  session_id   uuid not null,
  kind         text not null,
  detail       jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  message_id   bigint references ai_messages(id) on delete cascade
);
create index if not exists ledger_events_student_idx on ledger_events (project_id, student_id, occurred_at, id);
create index if not exists ledger_events_team_idx on ledger_events (project_id, team_id, occurred_at, id);
-- The daily cap: how many prompts this student sent since yesterday.
create index if not exists ledger_events_prompts_idx on ledger_events (student_id, occurred_at)
  where kind = 'prompt_sent';

-- Every kind of row there is. src/workspace/ledger.ts says each one in words,
-- and its test fails when the two lists differ.
alter table ledger_events drop constraint if exists ledger_events_kind_check;
alter table ledger_events add constraint ledger_events_kind_check check (kind in (
  'recording_acknowledged',
  'session_started',
  'session_ended',
  'block_added',
  'block_removed',
  'block_moved',
  'block_resized',
  'block_renamed',
  'block_opened',
  'block_closed',
  'doc_edited',
  'note_edited',
  'link_set',
  'link_opened',
  'prompt_sent',
  'ai_replied'
));

-- One row at most: the SHA-256 of the server's secret, in hex.
create table if not exists ledger_server_key (
  only_row boolean primary key default true check (only_row),
  digest   text not null check (digest ~ '^[0-9a-f]{64}$')
);

-- --------------------------------------------------------------- helpers
-- Definer with a fixed search_path, like 0059's: policies call them, and the
-- tables they read have policies of their own.

/** The caller's own rows on every roster they are on. */
create or replace function my_student_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select s.id from students s where s.user_id = auth.uid();
$$;

create or replace function is_my_workspace(wid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from workspaces w join students s on s.id = w.student_id
     where w.id = wid and s.user_id = auth.uid());
$$;

/** Its student, anyone on the team they do this project with, and the course's staff. */
create or replace function can_read_workspace(wid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_my_workspace(wid) or exists (
    select 1 from workspaces w
     where w.id = wid
       and (project_staff(project_course(w.project_id))
         or exists (select 1 from team_members tm
                     where tm.student_id = w.student_id
                       and tm.team_id = my_project_team(w.project_id))));
$$;

create or replace function can_read_block(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(can_read_workspace(b.workspace_id), false) from workspace_blocks b where b.id = bid;
$$;

/**
 * The one insert into the ledger. Course, project, student and team come from
 * the workspace, never from whoever is calling. For this file's functions only.
 */
create or replace function ledger_write(
  wid uuid, what text, session uuid,
  bid uuid default null, btitle text default null,
  info jsonb default '{}'::jsonb, mid bigint default null, moment timestamptz default now()
) returns void
language sql security definer set search_path = public as $$
  insert into ledger_events (occurred_at, course_id, project_id, student_id, team_id, team_name,
                             workspace_id, block_id, block_title, session_id, kind, detail, message_id)
  select moment, p.course_id, p.id, w.student_id, t.id, t.name,
         w.id, bid, btitle, session, what, info, mid
    from workspaces w
    join projects p on p.id = w.project_id
    -- The team they do this project with, as my_project_team (0065) has it.
    left join lateral (
      select t.id, t.name
        from team_members tm join teams t on t.id = tm.team_id
       where tm.student_id = w.student_id
         and t.team_set_id = coalesce(p.team_set_id, project_current_set(p.course_id))
       order by t.position, t.id
       limit 1) t on true
   where w.id = wid;
$$;

-- --------------------------------------------------------------- blocks
create or replace function stamp_workspace_block() returns trigger
language plpgsql set search_path = public as $$
begin
  new.title := btrim(new.title);
  if tg_op = 'INSERT' then
    return new;
  end if;
  if old.removed_at is not null then
    raise exception 'This block was removed, so it can''t be changed';
  end if;
  if new.removed_at is not null then
    new.removed_at := now();
  end if;
  if new.kind in ('doc', 'note') and new.body is distinct from old.body then
    if old.edit_started_at is null then
      new.edit_started_at := now();
      new.edit_from_chars := char_length(old.body);
    elsif old.edit_started_at <= now() - interval '30 seconds' then
      new.edit_started_at := null;
      new.edit_from_chars := null;
    end if;
  end if;
  if new.removed_at is not null then
    new.edit_started_at := null;
    new.edit_from_chars := null;
  end if;
  if (new.x, new.y, new.w, new.h, new.title, new.body, new.removed_at)
     is distinct from (old.x, old.y, old.w, old.h, old.title, old.body, old.removed_at) then
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_stamp_workspace_block on workspace_blocks;
create trigger trg_stamp_workspace_block
  before insert or update on workspace_blocks
  for each row execute function stamp_workspace_block();

create or replace function log_workspace_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform ledger_write(new.workspace_id, 'block_added', new.session_id, new.id, new.title,
      jsonb_build_object('block', new.kind, 'x', new.x, 'y', new.y, 'w', new.w, 'h', new.h));
    return null;
  end if;

  -- A stretch of typing ended: with this save, or some time after its last one.
  if old.edit_started_at is not null and new.edit_started_at is null then
    perform ledger_write(new.workspace_id, new.kind || '_edited', new.session_id, new.id, new.title,
      jsonb_build_object('delta', char_length(new.body) - old.edit_from_chars,
                         'chars', char_length(new.body)),
      moment => case when new.body is distinct from old.body then now() else old.updated_at end);
  end if;
  if new.title is distinct from old.title then
    perform ledger_write(new.workspace_id, 'block_renamed', new.session_id, new.id, new.title,
      jsonb_build_object('from', old.title, 'to', new.title));
  end if;
  if (new.x, new.y) is distinct from (old.x, old.y) then
    perform ledger_write(new.workspace_id, 'block_moved', new.session_id, new.id, new.title,
      jsonb_build_object('x', new.x, 'y', new.y));
  end if;
  if (new.w, new.h) is distinct from (old.w, old.h) then
    perform ledger_write(new.workspace_id, 'block_resized', new.session_id, new.id, new.title,
      jsonb_build_object('w', new.w, 'h', new.h));
  end if;
  if new.kind = 'link' and new.body is distinct from old.body then
    perform ledger_write(new.workspace_id, 'link_set', new.session_id, new.id, new.title,
      jsonb_build_object('url', new.body));
  end if;
  if old.removed_at is null and new.removed_at is not null then
    perform ledger_write(new.workspace_id, 'block_removed', new.session_id, new.id, new.title);
  end if;
  return null;
end $$;

drop trigger if exists trg_log_workspace_block on workspace_blocks;
create trigger trg_log_workspace_block
  after insert or update on workspace_blocks
  for each row execute function log_workspace_block();

-- ------------------------------------------------- what the student calls
/**
 * Accept that work here is recorded, which opens the caller's workspace on this
 * project. A second press, or a second tab, gets the same workspace back and
 * logs nothing.
 */
create or replace function accept_recording(pid uuid, session uuid) returns workspaces
language plpgsql security definer set search_path = public as $$
declare
  sid  uuid;
  mine workspaces;
begin
  select s.id into sid
    from projects p join students s on s.course_id = p.course_id
   where p.id = pid and s.user_id = auth.uid();
  if sid is null then
    raise sqlstate 'PT403' using message = 'That project isn''t available';
  end if;
  insert into workspaces (project_id, student_id) values (pid, sid)
  on conflict (project_id, student_id) do nothing
  returning * into mine;
  if mine.id is null then
    select * into mine from workspaces where project_id = pid and student_id = sid;
  else
    perform ledger_write(mine.id, 'recording_acknowledged', session);
  end if;
  return mine;
end $$;

/** Log every stretch of typing on this canvas that nothing has logged yet. */
create or replace function settle_workspace(wid uuid) returns void
language sql security definer set search_path = public as $$
  update workspace_blocks set edit_started_at = null, edit_from_chars = null
   where workspace_id = wid and edit_started_at is not null;
$$;

/** The same for a whole project, before its ledger is read: all of it for staff, the caller's own for a student. */
create or replace function ledger_settle(pid uuid) returns void
language sql security definer set search_path = public as $$
  update workspace_blocks b set edit_started_at = null, edit_from_chars = null
    from workspaces w
   where w.id = b.workspace_id and w.project_id = pid and b.edit_started_at is not null
     and (w.student_id in (select my_student_ids()) or project_staff(project_course(pid)));
$$;

/**
 * Something the student did that changed no row. The kinds that do change one
 * are logged by the change itself, and a prompt or a reply by record_ai_turn,
 * so none of those is taken here.
 */
create or replace function ledger_log(wid uuid, what text, session uuid, bid uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b workspace_blocks;
begin
  if not is_my_workspace(wid) then
    raise sqlstate 'PT403' using message = 'That isn''t your workspace';
  end if;
  if what in ('session_started', 'session_ended') and bid is null then
    perform settle_workspace(wid);
    perform ledger_write(wid, what, session);
    return;
  end if;
  if what not in ('block_opened', 'block_closed', 'link_opened') then
    raise exception 'The ledger doesn''t take % from here', what;
  end if;
  select * into b from workspace_blocks where id = bid and workspace_id = wid and removed_at is null;
  if b.id is null then
    raise exception 'That block isn''t on this workspace';
  end if;
  if what = 'link_opened' and (b.kind <> 'link' or b.body = '') then
    raise exception 'That block has no link to open';
  end if;
  perform settle_workspace(wid);
  perform ledger_write(wid, what, session, b.id, b.title,
    case when what = 'link_opened' then jsonb_build_object('url', b.body) else '{}'::jsonb end);
end $$;

-- ------------------------------------------------- what the server calls
/** Whether `secret` is the app server's. Raises when it isn't, or none was set. */
create or replace function require_ledger_server(secret text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from ledger_server_key k
                  where k.digest = encode(sha256(convert_to(coalesce(secret, ''), 'UTF8')), 'hex')) then
    raise sqlstate 'PT503' using message = 'The server''s ledger secret doesn''t match this database';
  end if;
end $$;

/** The caller's own chat block, or an error in words. Locks it when it is about to be written to. */
create or replace function my_chat_block(bid uuid, for_write boolean default false) returns workspace_blocks
language plpgsql security definer set search_path = public as $$
declare b workspace_blocks;
begin
  if for_write then
    select * into b from workspace_blocks where id = bid for update;
  else
    select * into b from workspace_blocks where id = bid;
  end if;
  if b.id is null or b.kind <> 'chat' or not is_my_workspace(b.workspace_id) then
    raise sqlstate 'PT403' using message = 'That chat isn''t yours';
  end if;
  if b.removed_at is not null then
    raise sqlstate 'PT409' using message = 'That chat was removed';
  end if;
  return b;
end $$;

/**
 * What the server needs before it asks the model: the chat so far, oldest
 * first, and how many prompts this student has sent in the last 24 hours.
 *   { student_id, sent, first_at, history: [{ role, content }, …] }
 */
create or replace function ai_turn_context(secret text, bid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b   workspace_blocks;
  sid uuid;
begin
  perform require_ledger_server(secret);
  b := my_chat_block(bid);
  select w.student_id into sid from workspaces w where w.id = b.workspace_id;
  return (
    select jsonb_build_object(
      'student_id', sid,
      'sent', count(*),
      'first_at', min(e.occurred_at),
      'history', (
        select coalesce(jsonb_agg(jsonb_build_object('role', m.role, 'content', m.content) order by m.id), '[]'::jsonb)
          from (select * from ai_messages where block_id = bid order by id desc limit 200) m))
      from ledger_events e
     where e.student_id = sid and e.kind = 'prompt_sent' and e.occurred_at > now() - interval '24 hours');
end $$;

/**
 * One turn with the model: the prompt, the reply and a ledger row for each, all
 * or nothing. The block is locked, so two tabs asking at once leave two whole
 * turns one after the other. took_ms is how long the model took: the prompt is
 * stamped that much earlier than the reply, by this database's clock.
 */
create or replace function record_ai_turn(
  secret text, bid uuid, session uuid, prompt text, reply text, model_name text, took_ms int
) returns setof ai_messages
language plpgsql security definer set search_path = public as $$
declare
  b        workspace_blocks;
  asked_at timestamptz := now() - make_interval(secs => least(greatest(took_ms, 0), 600000) / 1000.0);
  asked    ai_messages;
  answered ai_messages;
begin
  perform require_ledger_server(secret);
  b := my_chat_block(bid, for_write => true);

  insert into ai_messages (block_id, role, content, created_at)
  values (bid, 'user', prompt, asked_at) returning * into asked;
  insert into ai_messages (block_id, role, content, model)
  values (bid, 'assistant', reply, model_name) returning * into answered;

  perform ledger_write(b.workspace_id, 'prompt_sent', session, bid, b.title,
    jsonb_build_object('excerpt', left(prompt, 160), 'chars', char_length(prompt)), asked.id, asked_at);
  perform ledger_write(b.workspace_id, 'ai_replied', session, bid, b.title,
    jsonb_build_object('excerpt', left(reply, 160), 'chars', char_length(reply), 'model', model_name), answered.id);

  -- Realtime carries this row, not the messages: whoever has the chat open
  -- hears it move and reads the messages again.
  update workspace_blocks set updated_at = now(), session_id = session where id = bid;

  return next asked;
  return next answered;
end $$;

-- ------------------------------------------------- what the staff call
/** How much each student did on this project, on each team they did it with. */
create or replace function ledger_overview(pid uuid)
returns table (student_id uuid, team_id uuid, team_name text, actions bigint, prompts bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not project_staff(project_course(pid)) then
    raise sqlstate 'PT403' using message = 'Only this course''s staff can read its ledger';
  end if;
  return query
    select e.student_id, e.team_id, (array_agg(e.team_name order by e.id desc))[1],
           count(*), count(*) filter (where e.kind = 'prompt_sent')
      from ledger_events e
     where e.project_id = pid
     group by e.student_id, e.team_id;
end $$;

-- ------------------------------------------------------------------- RLS
alter table workspaces        enable row level security;
alter table workspace_blocks  enable row level security;
alter table ai_messages       enable row level security;
alter table ledger_events     enable row level security;
alter table ledger_server_key enable row level security;

revoke all on workspaces, workspace_blocks, ai_messages, ledger_events from anon, authenticated;
revoke all on ledger_server_key from anon, authenticated, service_role;
-- Append-only for every role the API knows.
revoke insert, update, delete, truncate on ai_messages, ledger_events from service_role;

grant select on workspaces, workspace_blocks, ai_messages, ledger_events to authenticated;
-- A block starts empty, so its first words are an edit, and logged as one.
grant insert (id, workspace_id, session_id, kind, x, y, w, h, z, title) on workspace_blocks to authenticated;
grant update (session_id, x, y, w, h, z, title, body, removed_at) on workspace_blocks to authenticated;

drop policy if exists "team and staff read workspaces" on workspaces;
create policy "team and staff read workspaces" on workspaces
  for select to authenticated using (can_read_workspace(id));

drop policy if exists "team and staff read workspace_blocks" on workspace_blocks;
create policy "team and staff read workspace_blocks" on workspace_blocks
  for select to authenticated using (can_read_workspace(workspace_id));

drop policy if exists "own workspace_blocks insert" on workspace_blocks;
create policy "own workspace_blocks insert" on workspace_blocks
  for insert to authenticated with check (is_my_workspace(workspace_id));

drop policy if exists "own workspace_blocks update" on workspace_blocks;
create policy "own workspace_blocks update" on workspace_blocks
  for update to authenticated
  using (is_my_workspace(workspace_id))
  with check (is_my_workspace(workspace_id));

drop policy if exists "team and staff read ai_messages" on ai_messages;
create policy "team and staff read ai_messages" on ai_messages
  for select to authenticated using (can_read_block(block_id));

drop policy if exists "own ledger_events" on ledger_events;
create policy "own ledger_events" on ledger_events
  for select to authenticated using (student_id in (select my_student_ids()));

drop policy if exists "staff read ledger_events" on ledger_events;
create policy "staff read ledger_events" on ledger_events
  for select to authenticated using (project_staff(course_id));

revoke all on function
  my_student_ids(), is_my_workspace(uuid), can_read_workspace(uuid), can_read_block(uuid),
  ledger_write(uuid, text, uuid, uuid, text, jsonb, bigint, timestamptz),
  stamp_workspace_block(), log_workspace_block(),
  accept_recording(uuid, uuid), settle_workspace(uuid), ledger_settle(uuid),
  ledger_log(uuid, text, uuid, uuid),
  require_ledger_server(text), my_chat_block(uuid, boolean),
  ai_turn_context(text, uuid), record_ai_turn(text, uuid, uuid, text, text, text, int),
  ledger_overview(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  my_student_ids(), is_my_workspace(uuid), can_read_workspace(uuid), can_read_block(uuid),
  accept_recording(uuid, uuid), ledger_settle(uuid), ledger_log(uuid, text, uuid, uuid),
  ai_turn_context(text, uuid), record_ai_turn(text, uuid, uuid, text, text, text, int),
  ledger_overview(uuid)
  to authenticated;

-- ------------------------------------------------------------- realtime
-- A teammate watching a canvas, and the student's own second tab, follow it.
do $$ begin
  alter publication supabase_realtime add table workspace_blocks;
exception when duplicate_object or undefined_object then null; end $$;
