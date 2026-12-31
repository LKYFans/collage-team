-- 0076: replaying a sitting in a workspace from its ledger.
--
-- Run in Supabase → SQL Editor, after 0075. Safe to re-run.
--
-- THE NEED. The instructor wants to watch how a student worked, not only read a
-- list of what they did. No video is made: the canvas is rebuilt from the
-- ledger's own rows (src/workspace/replay.ts). They carry everything it takes,
-- where each block went, what it was called and which prompt was sent, except
-- the words of a doc or a note. An edit's row says how much was typed, and the
-- block keeps only what it says now.
--
-- THE SHAPE. ledger_texts holds what a doc or a note said at each doc_edited or
-- note_edited row, whole, one row for each. It stands beside the ledger, not in
-- `detail`, because the ledger is read as a list and a doc can be long.
--
--   - The database writes it, from a trigger on the ledger row, so an edit can't
--     be logged without its words, and no words are kept that no row is about.
--   - It is append-only, as the ledger is.
--   - Whoever can read the row can read its text: the policy asks the ledger's.
--
-- An edit logged before this file ran has no text and never will, but for the
-- last one of each block that nothing has been typed in since.
--
-- ledger_sessions lists one student's sittings on a project. It runs as
-- whoever asks, so it counts only rows they may read.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regclass('public.ledger_events') is null then
    raise exception 'Missing the ledger -- run 0074_workspaces_ledger.sql before this file.';
  end if;
end $$;

-- ------------------------------------------------------------------ table
create table if not exists ledger_texts (
  event_id bigint primary key references ledger_events(id) on delete cascade,
  body     text not null
);

/** An edit was logged: keep what the block says at that moment. */
create or replace function keep_ledger_text() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into ledger_texts (event_id, body)
  select new.id, b.body from workspace_blocks b where b.id = new.block_id;
  return null;
end $$;

drop trigger if exists trg_keep_ledger_text on ledger_events;
create trigger trg_keep_ledger_text
  after insert on ledger_events
  for each row when (new.kind in ('doc_edited', 'note_edited'))
  execute function keep_ledger_text();

-- What was logged before this file: a block with no typing left to log still
-- says what its last edit left it saying.
insert into ledger_texts (event_id, body)
select e.id, b.body
  from workspace_blocks b
  cross join lateral (
    select id from ledger_events
     where block_id = b.id and kind in ('doc_edited', 'note_edited')
     order by occurred_at desc, id desc
     limit 1) e
 where b.edit_started_at is null
on conflict (event_id) do nothing;

-- --------------------------------------------------------------- sittings
/**
 * One student's sittings on a project, newest first. Accepting the notice is
 * logged under a sitting of its own, before the canvas opens, and isn't one.
 */
create or replace function ledger_sessions(pid uuid, sid uuid)
returns table (session_id uuid, started_at timestamptz, ended_at timestamptz, prompts bigint)
language sql stable security invoker set search_path = public as $$
  select e.session_id, min(e.occurred_at), max(e.occurred_at),
         count(*) filter (where e.kind = 'prompt_sent')
    from ledger_events e
   where e.project_id = pid and e.student_id = sid
   group by e.session_id
  having bool_or(e.kind <> 'recording_acknowledged')
   order by 2 desc, 1;
$$;

-- -------------------------------------------------------------------- RLS
alter table ledger_texts enable row level security;
revoke all on ledger_texts from anon, authenticated;
revoke insert, update, delete, truncate on ledger_texts from service_role;
grant select on ledger_texts to authenticated;

drop policy if exists "ledger readers read ledger_texts" on ledger_texts;
create policy "ledger readers read ledger_texts" on ledger_texts
  for select to authenticated using (exists (select 1 from ledger_events e where e.id = event_id));

revoke all on function keep_ledger_text(), ledger_sessions(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function ledger_sessions(uuid, uuid) to authenticated;
