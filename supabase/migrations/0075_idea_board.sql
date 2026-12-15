-- The idea board (the student Workspace's first tool): a team's sticky notes
-- in columns, three votes each, and a Parked column that says why. The
-- teaching team replays how a team built its board, one person at a time.
--
-- DEV ONLY, like 0064: not for the live project. Run after 0064 (it uses
-- 0064's progress_on_team, progress_reads_team and progress_person_removed),
-- on a local Supabase (scripts/local-db.sh), or on collage-team-dev only with
-- the user's go-ahead. Safe to re-run.
--
--   idea_board_events   every step anyone took on a team's board, in order
--
-- THE BOARD IS ITS STEPS. Nothing stores the board itself: a note added, a
-- note moved, a vote, a column named, each is one row, and the board is those
-- rows played back in `seq` order (src/workspace/board.ts). Two teammates at
-- once each only add a row, so neither overwrites the other, and the replay is
-- exactly what happened. A step that no longer makes sense when played (a
-- fourth vote, an edit to someone else's note) changes nothing.
--
-- WHO SEES WHAT. The team's members and its course's staff read the team's
-- steps, as with the rest of a team's trail (0064). Nobody else.
--
-- WHO WRITES WHAT. A member adds steps to their own team's board, as
-- themselves, now: the database fills in who and when, never the browser.
-- Nobody changes or removes a step, staff included. A step goes only with its
-- whole team; one whose student leaves the course stays, by nobody.

create table if not exists idea_board_events (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references teams(id) on delete cascade,
  /** The order steps are played in. Set by the database. */
  seq        bigint generated always as identity,
  /** Who took the step: their roster row on this team. Set by the database. */
  student_id uuid references students(id) on delete set null,
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('add', 'edit', 'remove', 'move', 'column', 'rename', 'vote', 'why')),
  /** The step's details (which note, which column, the words). Read by src/workspace/board.ts eventOf. */
  body       jsonb not null default '{}'::jsonb
             check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 2000)
);
create index if not exists idea_board_events_team_idx on idea_board_events (team_id, seq);

create or replace function guard_idea_board_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- A signed-in student takes a step as themselves, now. Only the service
    -- role (a seed) may say who and when.
    if auth.uid() is not null then
      new.student_id := (
        select s.id from team_members m join students s on s.id = m.student_id
         where m.team_id = new.team_id and s.user_id = auth.uid()
         order by s.id limit 1);
      if new.student_id is null then
        raise exception 'You can only add to your own team''s board';
      end if;
      new.at := now();
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  if tg_op = 'UPDATE' and progress_person_removed(to_jsonb(old), to_jsonb(new), array['student_id']) then
    return new;
  end if;
  raise exception 'A step on the board can''t be changed or removed.';
end $$;

drop trigger if exists trg_guard_idea_board_event on idea_board_events;
create trigger trg_guard_idea_board_event before insert or update or delete on idea_board_events
  for each row execute function guard_idea_board_event();

alter table idea_board_events enable row level security;

revoke all on idea_board_events from anon, authenticated;
grant select on idea_board_events to authenticated;
grant insert (team_id, kind, body) on idea_board_events to authenticated;

drop policy if exists "team reads idea_board_events" on idea_board_events;
create policy "team reads idea_board_events" on idea_board_events
  for select to authenticated using (progress_reads_team(team_id));

drop policy if exists "member adds idea_board_events" on idea_board_events;
create policy "member adds idea_board_events" on idea_board_events
  for insert to authenticated with check (progress_on_team(team_id));

-- Teammates see each other's steps as they happen (src/workspace/supabase.ts
-- watch). Only inserts are ever sent, so the default replica identity will do.
do $$ begin
  alter publication supabase_realtime add table idea_board_events;
exception when duplicate_object or undefined_object then null; end $$;
