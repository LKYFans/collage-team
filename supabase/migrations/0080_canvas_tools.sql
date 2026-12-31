-- 0080: drawing on the canvas, undoing a removal, and pictures in docs.
--
-- Run in Supabase → SQL Editor, after 0079. Safe to re-run.
--
-- THE NEED. The workspace gets the tools of a whiteboard: a pen, undo and redo,
-- and docs with headings, lists, tables and pictures. Each of them is something
-- a student does, so each of them has to reach the ledger the way everything
-- else does: written by the database, in the same write as the change.
--
-- DRAWING. One stroke of the pen is a block of a new kind, `ink`: its box is
-- where the stroke is, and its body is the line, in whole canvas units from the
-- box's top left corner. So a stroke is added, removed, read by the team and
-- replayed exactly as a doc is, with no second mechanism. A stroke is never
-- changed after it is drawn, and it arrives whole, so draw_ink makes it: the
-- insert a student may do themselves takes no body (0078). Its line is on its
-- ledger row, because a replay has nowhere else to find it.
--
-- UNDO. Until now a removed block could never come back. Undoing a removal
-- needs it to, and so does redoing an addition that was undone. A removed
-- block can now be put back, by clearing removed_at and nothing else, and that
-- is a row in the ledger: `block_restored`. A removed block still can't be
-- edited, moved or renamed.
--
-- DOCS. A doc's body is now the editor's document, as JSON, which is longer
-- than the words in it: the limit goes from 200,000 characters to 600,000. A
-- picture in a doc is a file in a private bucket, `doc-pictures`, under its
-- workspace's id, and the doc holds only its path. Only the workspace's own
-- student adds one. Anyone on the course's roster or staff who has the path
-- can read it: the path is 244 bits nobody can guess, it is only ever written
-- in a doc, and a doc copied onto another canvas (0079) has to go on showing
-- its pictures after the first canvas stops being shared.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.copy_block(uuid, uuid)') is null then
    raise exception 'Missing canvas sharing -- run 0079_workspace_sharing.sql before this file.';
  end if;
end $$;

-- --------------------------------------------------------------- the block
alter table workspace_blocks drop constraint if exists workspace_blocks_kind_check;
alter table workspace_blocks add constraint workspace_blocks_kind_check
  check (kind in ('chat', 'tab', 'doc', 'note', 'link', 'ink'));

-- A stroke can be a few units across; everything else keeps its least size.
alter table workspace_blocks drop constraint if exists workspace_blocks_w_check;
alter table workspace_blocks add constraint workspace_blocks_w_check
  check (w between (case when kind = 'ink' then 1 else 160 end) and 4000);
alter table workspace_blocks drop constraint if exists workspace_blocks_h_check;
alter table workspace_blocks add constraint workspace_blocks_h_check
  check (h between (case when kind = 'ink' then 1 else 100 end) and 4000);

alter table workspace_blocks drop constraint if exists workspace_blocks_body_check;
alter table workspace_blocks add constraint workspace_blocks_body_check check (
  case kind
    when 'chat' then body = ''
    when 'tab' then body = ''
    when 'link' then body = '' or (body ~* '^https?://[^[:space:]]+$' and length(body) <= 2000)
    when 'note' then length(body) <= 5000
    -- "M3 4 L5 6 L7 8": a start and at least one more point, whole numbers only.
    when 'ink' then body ~ '^M-?[0-9]{1,4} -?[0-9]{1,4}( L-?[0-9]{1,4} -?[0-9]{1,4})+$' and length(body) <= 20000
    else length(body) <= 600000
  end);

-- -------------------------------------------------------------- the ledger
-- Every kind of row there is, as 0079 has them, and one more.
alter table ledger_events drop constraint if exists ledger_events_kind_check;
alter table ledger_events add constraint ledger_events_kind_check check (kind in (
  'recording_acknowledged',
  'session_started',
  'session_ended',
  'block_added',
  'block_copied',
  'block_removed',
  'block_restored',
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

-- ------------------------------------------------------------ the triggers
/** As 0074 has it, but a removed block can be put back, when that is all the write does. */
create or replace function stamp_workspace_block() returns trigger
language plpgsql set search_path = public as $$
begin
  new.title := btrim(new.title);
  if tg_op = 'INSERT' then
    return new;
  end if;
  if old.removed_at is not null then
    if new.removed_at is null
       and (to_jsonb(new) - 'removed_at' - 'session_id' - 'updated_at')
         = (to_jsonb(old) - 'removed_at' - 'session_id' - 'updated_at') then
      new.updated_at := now();
      return new;
    end if;
    raise exception 'This block was removed, so it can''t be changed';
  end if;
  if new.kind = 'ink' and (new.body, new.w, new.h) is distinct from (old.body, old.w, old.h) then
    raise exception 'A drawing can''t be changed once it is drawn';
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

/** As 0079 has it, with a stroke's line on its row, and a block put back logged as that. */
create or replace function log_workspace_block() returns trigger
language plpgsql security definer set search_path = public as $$
declare put jsonb;
begin
  put := jsonb_build_object('block', new.kind, 'x', new.x, 'y', new.y, 'w', new.w, 'h', new.h);
  if tg_op = 'INSERT' then
    if new.kind = 'ink' then
      put := put || jsonb_build_object('path', new.body);
    end if;
    if new.copied_from is null then
      perform ledger_write(new.workspace_id, 'block_added', new.session_id, new.id, new.title, put);
    else
      perform ledger_write(new.workspace_id, 'block_copied', new.session_id, new.id, new.title,
        put || jsonb_build_object('title', new.title, 'source', new.copied_from, 'from', new.copied_from_name));
    end if;
    return null;
  end if;

  if old.removed_at is not null and new.removed_at is null then
    perform ledger_write(new.workspace_id, 'block_restored', new.session_id, new.id, new.title, put);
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

-- ---------------------------------------------------------------- drawing
/** One stroke of the pen on the caller's own canvas, in front of everything. */
create or replace function draw_ink(wid uuid, session uuid, x int, y int, w int, h int, path text)
returns workspace_blocks
language plpgsql security definer set search_path = public as $$
declare made workspace_blocks;
begin
  if not is_my_workspace(wid) then
    raise sqlstate 'PT403' using message = 'That isn''t your workspace';
  end if;
  insert into workspace_blocks (workspace_id, session_id, kind, x, y, w, h, z, title, body)
  select wid, session, 'ink', draw_ink.x, draw_ink.y, draw_ink.w, draw_ink.h, coalesce(max(b.z), 0) + 1, 'Drawing', path
    from workspace_blocks b
   where b.workspace_id = wid and b.removed_at is null
  returning * into made;
  return made;
end $$;

-- ----------------------------------------------------- pictures in a doc
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('doc-pictures', 'doc-pictures', false, 2097152, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
-- One of this name made by hand could be public. Restated, as 0078 does.
update storage.buckets
   set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/png']
 where id = 'doc-pictures';

/** The workspace a picture's file is under, or null when its name isn't "<workspace>/<picture>.jpg" or ".png". */
create or replace function doc_picture_workspace(object_name text) returns uuid
language sql immutable set search_path = public as $$
  select case
    when object_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png)$'
    then left(object_name, 36)::uuid
  end;
$$;

create or replace function can_add_doc_picture(object_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_my_workspace(doc_picture_workspace(object_name)), false);
$$;

/**
 * Whoever can read the workspace the picture was added to, and whoever can read a doc that holds it: a copied doc
 * keeps the path of the picture it was copied with. Being in the same course is not enough, since Storage lists
 * every file this lets through.
 */
create or replace function can_read_doc_picture(object_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(can_read_workspace(doc_picture_workspace(object_name)), false)
      or exists (
        select 1
          from workspaces home
          join workspaces w on w.project_id = home.project_id
          join workspace_blocks b on b.workspace_id = w.id
         where home.id = doc_picture_workspace(object_name)
           and b.kind = 'doc'
           and position(object_name in b.body) > 0
           and can_read_workspace(w.id));
$$;

drop policy if exists "read doc picture objects" on storage.objects;
create policy "read doc picture objects" on storage.objects
  for select to authenticated using (bucket_id = 'doc-pictures' and can_read_doc_picture(name));

drop policy if exists "add doc picture objects" on storage.objects;
create policy "add doc picture objects" on storage.objects
  for insert to authenticated with check (bucket_id = 'doc-pictures' and can_add_doc_picture(name));

-- ------------------------------------------------------------------ grants
revoke all on function
  draw_ink(uuid, uuid, int, int, int, int, text), doc_picture_workspace(text),
  can_add_doc_picture(text), can_read_doc_picture(text)
  from public, anon, authenticated, service_role;
grant execute on function
  draw_ink(uuid, uuid, int, int, int, int, text), can_add_doc_picture(text), can_read_doc_picture(text)
  to authenticated;
