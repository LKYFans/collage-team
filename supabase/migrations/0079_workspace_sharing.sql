-- 0079: a canvas shared with classmates outside the team, and a block copied
-- from somebody else's canvas.
--
-- Run in Supabase → SQL Editor, after 0078. Safe to re-run. Don't run 0078 again
-- after this: it would put back a list of ledger rows without the ones here.
--
-- THE NEED. Teammates already look at each other's canvases. A student may also
-- want one classmate on another team to see theirs, and anyone looking at a
-- canvas may want one block of it on their own to go on from. Everybody keeps
-- their own canvas and their own record, and nobody writes on anyone else's.
--
-- THE SHAPE.
--
--   workspace_shares   one row for each workspace and classmate it was ever
--                      shared with. Taking it back stamps stopped_at, and does
--                      not delete the row: realtime tells a student about a
--                      changed row of theirs, and can't check who may hear about
--                      a deleted one.
--   workspace_blocks   copied_from and copied_from_name: the block this one was
--                      copied from and whose it was, as it was then. No foreign
--                      key, as 0077 has it, because the source can go first.
--                      Null on a block that wasn't copied. No API role can write
--                      either one.
--
-- WHO READS. can_read_workspace also says yes to a student it is shared with, so
-- the blocks, the chats and the pictures of shared tabs all follow, and all stop
-- when the share does. A link to a picture that was already handed out works
-- until it expires, within the hour. Nothing else about reading changes, and
-- sharing never lets anybody write.
--
-- WHAT CAN BE COPIED. A doc, a note and a link, with the words or the address
-- they have at that moment. Not a Claude chat: a copy would be a record of
-- prompts the copier never sent. Not a shared tab: its pictures are somebody's
-- record. The copy is an ordinary block of the copier's from then on.
--
-- THE LEDGER. canvas_shared and canvas_unshared on the owner's, with the
-- classmate's name. block_copied on the copier's, in place of block_added, with
-- what it was copied from. What a copy said is kept in ledger_texts, so a replay
-- puts it on the canvas with its words, though the copier typed none of them.
--
-- NAMES. A student reads only themselves and their teammates in `students`, and
-- that stays so. workspace_classmates gives the owner of a workspace the id and
-- name of each classmate they could share it with, and shared_with_me gives a
-- student the id and name of whoever shared one with them.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regclass('public.tab_shots') is null then
    raise exception 'Missing shared tabs -- run 0078_shared_tab.sql before this file.';
  end if;
end $$;

-- ------------------------------------------------------------------ tables
create table if not exists workspace_shares (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  shared_at    timestamptz not null default now(),
  stopped_at   timestamptz,
  primary key (workspace_id, student_id)
);
create index if not exists workspace_shares_student_idx on workspace_shares (student_id);

alter table workspace_blocks add column if not exists copied_from      uuid;
alter table workspace_blocks add column if not exists copied_from_name text;
alter table workspace_blocks drop constraint if exists workspace_blocks_copied_check;
alter table workspace_blocks add constraint workspace_blocks_copied_check check (
  (copied_from is null) = (copied_from_name is null)
  and (copied_from is null or kind in ('doc', 'note', 'link')));

-- Every kind of row there is, as 0078 has them, and three more.
alter table ledger_events drop constraint if exists ledger_events_kind_check;
alter table ledger_events add constraint ledger_events_kind_check check (kind in (
  'recording_acknowledged',
  'session_started',
  'session_ended',
  'block_added',
  'block_copied',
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
  'share_refused',
  'canvas_shared',
  'canvas_unshared'
));

-- ----------------------------------------------------------------- reading
/** Its student, anyone on the team they do this project with, anyone it is shared with, and the course's staff. */
create or replace function can_read_workspace(wid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_my_workspace(wid)
      or exists (
        select 1 from workspaces w
         where w.id = wid
           and (project_staff(project_course(w.project_id))
             or exists (select 1 from team_members tm
                         where tm.student_id = w.student_id
                           and tm.team_id = my_project_team(w.project_id))))
      or exists (
        select 1 from workspace_shares sh
         where sh.workspace_id = wid and sh.stopped_at is null
           and sh.student_id in (select my_student_ids()));
$$;

/** Whether this student is on the caller's team for the workspace's project. */
create or replace function is_workspace_teammate(wid uuid, sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from workspaces w join team_members tm on tm.team_id = my_project_team(w.project_id)
     where w.id = wid and tm.student_id = sid);
$$;

/**
 * Whom the caller's workspace is shared with or could be: everyone in the class
 * but themselves and their team. A teammate it was shared with before they were
 * one is still listed, so that it can be taken back.
 */
create or replace function workspace_classmates(wid uuid) returns table (id uuid, name text, shared boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_my_workspace(wid) then
    raise sqlstate 'PT403' using message = 'That isn''t your workspace';
  end if;
  return query
    select s.id, s.name, sh.student_id is not null
      from workspaces w
      join projects p on p.id = w.project_id
      join students s on s.course_id = p.course_id and s.id <> w.student_id
      left join workspace_shares sh
        on sh.workspace_id = w.id and sh.student_id = s.id and sh.stopped_at is null
     where w.id = wid
       and (sh.student_id is not null or not is_workspace_teammate(wid, s.id))
     order by s.name, s.id;
end $$;

/** Whose workspaces on this project are shared with the caller, in the order they were. */
create or replace function shared_with_me(pid uuid) returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select s.id, s.name
    from workspace_shares sh
    join workspaces w on w.id = sh.workspace_id
    join students s on s.id = w.student_id
   where w.project_id = pid and sh.stopped_at is null
     and sh.student_id in (select my_student_ids())
   order by sh.shared_at, s.id;
$$;

-- ----------------------------------------------------------------- sharing
/** Let a classmate see the caller's workspace. Sharing it with them twice logs once. */
create or replace function share_workspace(wid uuid, sid uuid, session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  who text;
  n   int;
begin
  if not is_my_workspace(wid) then
    raise sqlstate 'PT403' using message = 'That isn''t your workspace';
  end if;
  select s.name into who
    from workspaces w
    join projects p on p.id = w.project_id
    join students s on s.course_id = p.course_id
   where w.id = wid and s.id = sid and s.id <> w.student_id;
  if who is null then
    raise sqlstate 'PT403' using message = 'You can only share with a classmate';
  end if;
  if is_workspace_teammate(wid, sid) then
    raise sqlstate 'PT409' using message = who || ' is on your team, so they already see your canvas';
  end if;
  insert into workspace_shares as sh (workspace_id, student_id) values (wid, sid)
  on conflict (workspace_id, student_id) do update set shared_at = now(), stopped_at = null
    where sh.stopped_at is not null;
  get diagnostics n = row_count;
  if n > 0 then
    perform settle_workspace(wid);
    perform ledger_write(wid, 'canvas_shared', session, info => jsonb_build_object('student', sid, 'name', who));
  end if;
end $$;

/** Take it back. Taking it back twice logs once. */
create or replace function stop_sharing_workspace(wid uuid, sid uuid, session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_my_workspace(wid) then
    raise sqlstate 'PT403' using message = 'That isn''t your workspace';
  end if;
  update workspace_shares set stopped_at = now()
   where workspace_id = wid and student_id = sid and stopped_at is null;
  get diagnostics n = row_count;
  if n > 0 then
    perform settle_workspace(wid);
    perform ledger_write(wid, 'canvas_unshared', session,
      info => jsonb_build_object('student', sid, 'name', (select s.name from students s where s.id = sid)));
  end if;
end $$;

-- ----------------------------------------------------------------- copying
/**
 * Copy a block the caller can see onto their own canvas for the same project,
 * to the right of what is there. Where it goes isn't the caller's to say.
 */
create or replace function copy_block(bid uuid, session uuid) returns workspace_blocks
language plpgsql security definer set search_path = public as $$
declare
  src  workspace_blocks;
  mine uuid;
  made workspace_blocks;
begin
  select * into src from workspace_blocks where id = bid;
  if src.id is null or not can_read_workspace(src.workspace_id) then
    raise sqlstate 'PT403' using message = 'That block isn''t one you can see';
  end if;
  if is_my_workspace(src.workspace_id) then
    raise sqlstate 'PT409' using message = 'That block is on your own canvas';
  end if;
  if src.removed_at is not null then
    raise sqlstate 'PT409' using message = 'That block was removed';
  end if;
  if src.kind not in ('doc', 'note', 'link') then
    raise sqlstate 'PT409' using message = 'Only a doc, a note or a link can be copied';
  end if;
  select w.id into mine
    from workspaces theirs join workspaces w on w.project_id = theirs.project_id
   where theirs.id = src.workspace_id and w.student_id in (select my_student_ids());
  if mine is null then
    raise sqlstate 'PT409' using message = 'Open your own workspace on this project first';
  end if;

  perform settle_workspace(mine);
  insert into workspace_blocks (workspace_id, session_id, kind, x, y, w, h, z, title, body, copied_from, copied_from_name)
  select mine, session, src.kind,
         least(coalesce(max(b.x + b.w) + 24, 0), 100000), coalesce(min(b.y), 0), src.w, src.h, coalesce(max(b.z), 0) + 1,
         src.title, src.body, src.id,
         (select s.name from workspaces w join students s on s.id = w.student_id where w.id = src.workspace_id)
    from workspace_blocks b
   where b.workspace_id = mine and b.removed_at is null
  returning * into made;
  return made;
end $$;

/** As 0074 has it, but a block that arrives as a copy is logged as one. */
create or replace function log_workspace_block() returns trigger
language plpgsql security definer set search_path = public as $$
declare put jsonb;
begin
  if tg_op = 'INSERT' then
    put := jsonb_build_object('block', new.kind, 'x', new.x, 'y', new.y, 'w', new.w, 'h', new.h);
    if new.copied_from is null then
      perform ledger_write(new.workspace_id, 'block_added', new.session_id, new.id, new.title, put);
    else
      perform ledger_write(new.workspace_id, 'block_copied', new.session_id, new.id, new.title,
        put || jsonb_build_object('title', new.title, 'source', new.copied_from, 'from', new.copied_from_name));
    end if;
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

-- What the copy said, kept as an edit's words are. A trigger of its own, so that
-- running 0076 again doesn't undo it.
drop trigger if exists trg_keep_copied_text on ledger_events;
create trigger trg_keep_copied_text
  after insert on ledger_events
  for each row when (new.kind = 'block_copied')
  execute function keep_ledger_text();

-- -------------------------------------------------------------------- RLS
alter table workspace_shares enable row level security;
revoke all on workspace_shares from anon, authenticated;
grant select on workspace_shares to authenticated;

-- A share that was taken back too: hearing that is how its tab goes away.
drop policy if exists "both sides read workspace_shares" on workspace_shares;
create policy "both sides read workspace_shares" on workspace_shares
  for select to authenticated using (
    student_id in (select my_student_ids()) or is_my_workspace(workspace_id));

revoke all on function
  is_workspace_teammate(uuid, uuid), workspace_classmates(uuid), shared_with_me(uuid),
  share_workspace(uuid, uuid, uuid), stop_sharing_workspace(uuid, uuid, uuid), copy_block(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  workspace_classmates(uuid), shared_with_me(uuid),
  share_workspace(uuid, uuid, uuid), stop_sharing_workspace(uuid, uuid, uuid), copy_block(uuid, uuid)
  to authenticated;

-- ------------------------------------------------------------- realtime
-- A classmate's tab comes and goes as they are shared with.
do $$ begin
  alter publication supabase_realtime add table workspace_shares;
exception when duplicate_object or undefined_object then null; end $$;
