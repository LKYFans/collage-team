-- 0078: a shared tab in a workspace, and the pictures kept of it.
--
-- Run in Supabase → SQL Editor, after 0077. Safe to re-run.
--
-- THE NEED. Students work in their own Claude, on claude.ai, which can't be put
-- inside another site. So a block on their canvas shows their Claude tab, shared
-- as in a video call, and a picture of it is kept every few seconds it changes.
--
-- THE SHAPE.
--
--   workspace_blocks  takes a fifth kind, 'tab'. It has no body: what it shows is
--                     its latest picture.
--   tab_shares        one row for each time a tab was shared, from start to stop.
--                     Read by nobody but the functions here.
--   tab_shots         one row for each picture: whose, on which block, in which
--                     share and sitting, when, how big, and where its file is.
--   bucket tab-shots  the files, private, at <course>/<workspace>/<share>/<shot>.webp
--
-- Shares and shots are part of the record, as 0077 has it: they hang on the
-- course and nothing else, and name the rest by id. The files of a course that is
-- deleted stay in the bucket, under the course's id, to be cleared by hand.
--
-- WHO WRITES. The student's page sends the pictures, so a picture is only as
-- true as the page that sent it. Everything else is the database's: the file has
-- to be in the bucket first, its size is read off it and its time off this
-- clock. No API role can write either table, or change or delete a file.
--
-- THE LEDGER. share_started and share_stopped, the second with how many pictures
-- and how long, counted here. share_refused when the student picked something
-- that isn't a tab. There is no row for a picture: there can be hundreds.
--
-- A SHARE NOBODY STOPPED. A laptop that shuts can't say so. The page is heard
-- from at least every 30 seconds, by a picture or by touch_tab_share. A share
-- silent for 2 minutes is over, and its row carries when it was last heard from.
-- It is written by whatever settles typing (0074), or by the page coming back.
--
-- WHO READS a picture: whoever can read its workspace, the course's staff, and
-- its own student. A file is read by whoever reads its row.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.past_ledgers(uuid)') is null then
    raise exception 'Missing the kept ledger -- run 0077_ledger_is_kept.sql before this file.';
  end if;
end $$;

-- --------------------------------------------------------------- the block
alter table workspace_blocks drop constraint if exists workspace_blocks_kind_check;
alter table workspace_blocks add constraint workspace_blocks_kind_check
  check (kind in ('chat', 'tab', 'doc', 'note', 'link'));
alter table workspace_blocks drop constraint if exists workspace_blocks_body_check;
alter table workspace_blocks add constraint workspace_blocks_body_check check (
  case kind
    when 'chat' then body = ''
    when 'tab' then body = ''
    when 'link' then body = '' or (body ~* '^https?://[^[:space:]]+$' and length(body) <= 2000)
    when 'note' then length(body) <= 5000
    else length(body) <= 200000
  end);

-- -------------------------------------------------------------- the ledger
-- Every kind of row there is, as 0074 has them, and three more.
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
  'ai_replied',
  'share_started',
  'share_stopped',
  'share_refused'
));

-- ------------------------------------------------------------------ tables
create table if not exists tab_shares (
  id           uuid primary key default gen_random_uuid(),
  course_id    uuid not null references courses(id) on delete cascade,
  project_id   uuid not null,
  student_id   uuid not null,
  workspace_id uuid not null,
  block_id     uuid not null,
  session_id   uuid not null,
  started_at   timestamptz not null default now(),
  /** When the page sharing it was last heard from. */
  seen_at      timestamptz not null default now(),
  stopped_at   timestamptz
);
-- One at a time on a block, and what the settling looks for.
create unique index if not exists tab_shares_open_idx on tab_shares (block_id) where stopped_at is null;
create index if not exists tab_shares_course_idx on tab_shares (course_id);

create table if not exists tab_shots (
  id           uuid primary key,
  course_id    uuid not null references courses(id) on delete cascade,
  project_id   uuid not null,
  student_id   uuid not null,
  workspace_id uuid not null,
  block_id     uuid not null,
  share_id     uuid not null,
  session_id   uuid not null,
  taken_at     timestamptz not null default now(),
  -- Where the file is in the bucket, never a URL: a signed URL expires.
  path         text not null unique,
  bytes        int  not null check (bytes > 0),
  width        int  not null check (width between 1 and 1280),
  height       int  not null check (height between 1 and 10000)
);
create index if not exists tab_shots_block_idx   on tab_shots (block_id, taken_at);
create index if not exists tab_shots_share_idx   on tab_shots (share_id, taken_at);
create index if not exists tab_shots_session_idx on tab_shots (session_id, taken_at);
create index if not exists tab_shots_course_idx  on tab_shots (course_id);

-- -------------------------------------------------------------- the bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tab-shots', 'tab-shots', false, 2097152, array['image/webp'])
on conflict (id) do nothing;
-- One of this name made by hand could be public. Restated, as 0065 does.
update storage.buckets
   set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/webp']
 where id = 'tab-shots';

-- ------------------------------------------------------------ for this file
create or replace function tab_shot_path(sh tab_shares, shot text) returns text
language sql immutable set search_path = public as $$
  select concat_ws('/', sh.course_id, sh.workspace_id, sh.id, shot || '.webp');
$$;

/** Whether a share has gone 2 minutes unheard. */
create or replace function tab_share_silent(sh tab_shares) returns boolean
language sql stable set search_path = public as $$
  select sh.seen_at < now() - interval '2 minutes';
$$;

/** End a share and log it: now, or when it was last heard from if it had gone silent. Ending one twice does nothing. */
create or replace function end_tab_share(sid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  sh tab_shares;
  n  int;
begin
  update tab_shares s
     set stopped_at = case when tab_share_silent(s) then s.seen_at else greatest(now(), s.seen_at) end
   where s.id = sid and s.stopped_at is null
  returning * into sh;
  if sh.id is null then
    return;
  end if;
  select count(*) into n from tab_shots where share_id = sid;
  perform ledger_write(sh.workspace_id, 'share_stopped', sh.session_id, sh.block_id,
    (select b.title from workspace_blocks b where b.id = sh.block_id),
    jsonb_build_object('share', sh.id, 'pictures', n,
                       'seconds', round(extract(epoch from sh.stopped_at - sh.started_at))::int),
    moment => sh.stopped_at);
end $$;

/** The caller's own shared-tab block, locked, or an error in words. */
create or replace function my_tab_block(bid uuid) returns workspace_blocks
language plpgsql security definer set search_path = public as $$
declare b workspace_blocks;
begin
  select * into b from workspace_blocks where id = bid for update;
  if b.id is null or b.kind <> 'tab' or not is_my_workspace(b.workspace_id) then
    raise sqlstate 'PT403' using message = 'That shared tab isn''t yours';
  end if;
  if b.removed_at is not null then
    raise sqlstate 'PT409' using message = 'That shared tab was removed';
  end if;
  return b;
end $$;

-- ------------------------------------------------- what the student calls
/** A tab is being shared in this block. Whatever was shared in it before has stopped. */
create or replace function start_tab_share(bid uuid, session uuid) returns tab_shares
language plpgsql security definer set search_path = public as $$
declare
  b  workspace_blocks := my_tab_block(bid);
  sh tab_shares;
begin
  perform end_tab_share(s.id) from tab_shares s where s.block_id = bid and s.stopped_at is null;
  insert into tab_shares (course_id, project_id, student_id, workspace_id, block_id, session_id)
  select p.course_id, p.id, w.student_id, w.id, b.id, session
    from workspaces w join projects p on p.id = w.project_id
   where w.id = b.workspace_id
  returning * into sh;
  perform ledger_write(b.workspace_id, 'share_started', session, bid, b.title, jsonb_build_object('share', sh.id));
  return sh;
end $$;

/** A window or a whole screen was picked, so nothing was shared. */
create or replace function refuse_tab_share(bid uuid, session uuid, picked text) returns void
language plpgsql security definer set search_path = public as $$
declare b workspace_blocks := my_tab_block(bid);
begin
  perform ledger_write(b.workspace_id, 'share_refused', session, bid, b.title,
    jsonb_build_object('picked', case when picked in ('window', 'monitor') then picked else 'unknown' end));
end $$;

/**
 * Still sharing. Answers 'open', or why not: 'replaced' when the block has since
 * been shared from somewhere else, 'ended' when it only went quiet for too long.
 */
create or replace function touch_tab_share(sid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare sh tab_shares;
begin
  select * into sh from tab_shares where id = sid for update;
  if sh.id is null or not is_my_workspace(sh.workspace_id) then
    raise sqlstate 'PT403' using message = 'That shared tab isn''t yours';
  end if;
  if sh.stopped_at is null and not tab_share_silent(sh) then
    update tab_shares set seen_at = now() where id = sid;
    return 'open';
  end if;
  perform end_tab_share(sid);
  return case when exists (select 1 from tab_shares where block_id = sh.block_id and stopped_at is null)
              then 'replaced' else 'ended' end;
end $$;

create or replace function stop_tab_share(sid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from tab_shares where id = sid and is_my_workspace(workspace_id)) then
    raise sqlstate 'PT403' using message = 'That shared tab isn''t yours';
  end if;
  perform end_tab_share(sid);
end $$;

/** Keep a picture whose file is already in the bucket. Sending the same one twice keeps one. */
create or replace function keep_tab_shot(sid uuid, shot uuid, width int, height int) returns void
language plpgsql security definer set search_path = public as $$
declare
  sh   tab_shares;
  size int;
begin
  -- Locked, so a share can't stop, and be counted, with a picture half in.
  select * into sh from tab_shares where id = sid for update;
  if sh.id is null or not is_my_workspace(sh.workspace_id) then
    raise sqlstate 'PT403' using message = 'That shared tab isn''t yours';
  end if;
  if sh.stopped_at is not null or tab_share_silent(sh) then
    raise sqlstate 'PT409' using message = 'That tab is no longer shared';
  end if;
  select (o.metadata ->> 'size')::int into size
    from storage.objects o where o.bucket_id = 'tab-shots' and o.name = tab_shot_path(sh, shot::text);
  if size is null then
    raise sqlstate 'PT409' using message = 'That picture hasn''t been sent';
  end if;
  insert into tab_shots (id, course_id, project_id, student_id, workspace_id, block_id, share_id, session_id,
                         path, bytes, width, height)
  values (shot, sh.course_id, sh.project_id, sh.student_id, sh.workspace_id, sh.block_id, sh.id, sh.session_id,
          tab_shot_path(sh, shot::text), size, keep_tab_shot.width, keep_tab_shot.height)
  on conflict (id) do nothing;
  update tab_shares set seen_at = now() where id = sid;
end $$;

/** May the caller put a file here: under a share of their own that is still going, named as a picture is. */
create or replace function can_add_tab_shot(object_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from tab_shares sh
     where sh.id = project_video_id(object_name, 3)
       and sh.stopped_at is null
       and is_my_workspace(sh.workspace_id)
       and object_name = tab_shot_path(sh, project_video_id(replace(object_name, '.webp', ''), 4)::text));
$$;

-- ------------------------------------------------- what else stops a share
-- 0074's three, each with a line or two more. It can't be run again to undo
-- them: 0077 saw to that.

/** Log every stretch of typing on this canvas that nothing has logged yet, and every share that went silent. */
create or replace function settle_workspace(wid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update workspace_blocks set edit_started_at = null, edit_from_chars = null
   where workspace_id = wid and edit_started_at is not null;
  perform end_tab_share(s.id) from tab_shares s
    where s.workspace_id = wid and s.stopped_at is null and tab_share_silent(s);
end $$;

/** The same for a whole project, before its ledger is read: all of it for staff, the caller's own for a student. */
create or replace function ledger_settle(pid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform settle_workspace(w.id) from workspaces w
    where w.project_id = pid
      and (w.student_id in (select my_student_ids()) or project_staff(project_course(pid)));
end $$;

create or replace function ledger_log(wid uuid, what text, session uuid, bid uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare b workspace_blocks;
begin
  if not is_my_workspace(wid) then
    raise sqlstate 'PT403' using message = 'That isn''t your workspace';
  end if;
  if what in ('session_started', 'session_ended') and bid is null then
    perform settle_workspace(wid);
    if what = 'session_ended' then
      -- Leaving stops what this sitting was sharing.
      perform end_tab_share(s.id) from tab_shares s
        where s.workspace_id = wid and s.session_id = session and s.stopped_at is null;
    end if;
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

/** Taking the block off the canvas stops what was shared in it. */
create or replace function end_share_with_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform end_tab_share(s.id) from tab_shares s where s.block_id = new.id and s.stopped_at is null;
  return null;
end $$;

-- By its name it fires before trg_log_workspace_block, so the ledger reads
-- stopped, then removed.
drop trigger if exists trg_end_share_with_block on workspace_blocks;
create trigger trg_end_share_with_block
  after update on workspace_blocks
  for each row when (old.removed_at is null and new.removed_at is not null)
  execute function end_share_with_block();

/** So does the student or the project going, while there is still a workspace to log it under. */
create or replace function end_shares_before_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from courses where id = old.course_id) then
    perform end_tab_share(s.id) from tab_shares s
      where s.course_id = old.course_id and s.stopped_at is null
        and old.id = case tg_table_name when 'students' then s.student_id else s.project_id end;
  end if;
  return old;
end $$;

drop trigger if exists trg_end_shares_before_delete on students;
create trigger trg_end_shares_before_delete
  before delete on students
  for each row execute function end_shares_before_delete();

drop trigger if exists trg_end_shares_before_delete on projects;
create trigger trg_end_shares_before_delete
  before delete on projects
  for each row execute function end_shares_before_delete();

-- -------------------------------------------------------------------- RLS
alter table tab_shares enable row level security;
alter table tab_shots  enable row level security;
revoke all on tab_shares, tab_shots from anon, authenticated;
revoke insert, update, delete, truncate on tab_shares, tab_shots from service_role;
grant select on tab_shots to authenticated;

drop policy if exists "workspace readers read tab_shots" on tab_shots;
create policy "workspace readers read tab_shots" on tab_shots
  for select to authenticated using (
    student_id in (select my_student_ids()) or project_staff(course_id) or can_read_block(block_id));

drop policy if exists "read tab shot objects" on storage.objects;
create policy "read tab shot objects" on storage.objects
  for select to authenticated using (
    bucket_id = 'tab-shots' and exists (select 1 from tab_shots s where s.path = objects.name));

drop policy if exists "add tab shot objects" on storage.objects;
create policy "add tab shot objects" on storage.objects
  for insert to authenticated with check (bucket_id = 'tab-shots' and can_add_tab_shot(name));

revoke all on function
  tab_shot_path(tab_shares, text), tab_share_silent(tab_shares), end_tab_share(uuid), my_tab_block(uuid),
  start_tab_share(uuid, uuid), refuse_tab_share(uuid, uuid, text), touch_tab_share(uuid), stop_tab_share(uuid),
  keep_tab_shot(uuid, uuid, int, int), can_add_tab_shot(text), end_share_with_block(), end_shares_before_delete()
  from public, anon, authenticated, service_role;
grant execute on function
  start_tab_share(uuid, uuid), refuse_tab_share(uuid, uuid, text), touch_tab_share(uuid), stop_tab_share(uuid),
  keep_tab_shot(uuid, uuid, int, int), can_add_tab_shot(text)
  to authenticated;

-- ------------------------------------------------------------- realtime
-- A teammate or the instructor looking on gets each picture as it is kept.
do $$ begin
  alter publication supabase_realtime add table tab_shots;
exception when duplicate_object or undefined_object then null; end $$;
