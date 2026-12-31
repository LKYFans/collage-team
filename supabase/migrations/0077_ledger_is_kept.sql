-- 0077: the ledger is kept when a student leaves the roster or a project goes.
--
-- Run in Supabase → SQL Editor, after 0076. Safe to re-run. 0074 can't be run
-- again after this: it stops with an error and changes nothing.
--
-- THE NEED. 0074 hung the ledger on the student, the project and the workspace,
-- so taking a student off the roster or deleting a project deleted the record of
-- how they used AI. The instructor decided that record stays.
--
-- THE SHAPE. There are two things here, and only one of them goes:
--
--   workspaces, workspace_blocks    the canvas. It goes with its student or its
--                                   project, as before.
--   ledger_events, ledger_texts,    the record. It hangs on the course and on
--   ai_messages                     nothing else, and goes only with that.
--
-- As in 0067, a record row names what it is about by id with no foreign key, and
-- carries the names as they were when it was written: the team's already, and
-- now the student's and the project's. A replay is built from these three tables
-- alone (0076), so it still plays when the canvas is gone.
--
-- Typing that nothing had logged yet is logged just before the delete, so the
-- record ends where the student did.
--
-- WHO READS. A row of the ledger is read as before: by the course's staff, and
-- by its own student while they are on the roster. The message a row points at
-- is now read by whoever reads the row, as its text is, since the chat block it
-- was read through may be gone. Teammates still read a chat through its block,
-- so a chat whose block is gone is theirs no longer.
--
-- Nothing in the app edits or deletes any of it. Deleting the course deletes all
-- of it. One student's record can only be erased by hand, here in the SQL editor.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regclass('public.ledger_texts') is null then
    raise exception 'Missing the replay''s texts -- run 0076_ledger_replay.sql before this file.';
  end if;
end $$;

-- ------------------------------------------------------- what a row carries
alter table ledger_events add column if not exists student_name  text;
alter table ledger_events add column if not exists project_title text;
-- Which course a message goes with, now that its block may go first.
alter table ai_messages   add column if not exists course_id uuid references courses(id) on delete cascade;

update ledger_events e set student_name = s.name
  from students s where s.id = e.student_id and e.student_name is null;
update ledger_events e set project_title = p.title
  from projects p where p.id = e.project_id and e.project_title is null;
update ai_messages m set course_id = p.course_id
  from workspace_blocks b
  join workspaces w on w.id = b.workspace_id
  join projects p on p.id = w.project_id
 where b.id = m.block_id and m.course_id is null;

alter table ledger_events alter column student_name  set not null;
alter table ledger_events alter column project_title set not null;
alter table ai_messages   alter column course_id     set not null;

-- Stamped by triggers, so 0074's functions write rows as they always have.
create or replace function stamp_ledger_names() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select s.name into new.student_name from students s where s.id = new.student_id;
  select p.title into new.project_title from projects p where p.id = new.project_id;
  return new;
end $$;

drop trigger if exists trg_stamp_ledger_names on ledger_events;
create trigger trg_stamp_ledger_names
  before insert on ledger_events
  for each row execute function stamp_ledger_names();

create or replace function stamp_message_course() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select p.course_id into new.course_id
    from workspace_blocks b
    join workspaces w on w.id = b.workspace_id
    join projects p on p.id = w.project_id
   where b.id = new.block_id;
  return new;
end $$;

drop trigger if exists trg_stamp_message_course on ai_messages;
create trigger trg_stamp_message_course
  before insert on ai_messages
  for each row execute function stamp_message_course();

-- ----------------------------------------------------- nothing pulls it down
alter table ledger_events drop constraint if exists ledger_events_project_id_fkey;
alter table ledger_events drop constraint if exists ledger_events_student_id_fkey;
alter table ledger_events drop constraint if exists ledger_events_workspace_id_fkey;
alter table ledger_events drop constraint if exists ledger_events_block_id_fkey;
alter table ai_messages   drop constraint if exists ai_messages_block_id_fkey;

-- What the course's own delete, the past projects and a message's readers look up.
create index if not exists ledger_events_course_idx  on ledger_events (course_id, project_id);
create index if not exists ledger_events_message_idx on ledger_events (message_id) where message_id is not null;
create index if not exists ai_messages_course_idx    on ai_messages (course_id);

-- ------------------------------------------------------- the last few words
/**
 * Before a student or a project goes, log the typing that nothing has logged
 * yet. Not when the course is what is being deleted: the ledger goes with it,
 * and takes no more rows.
 */
create or replace function settle_before_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from courses where id = old.course_id) then
    update workspace_blocks b set edit_started_at = null, edit_from_chars = null
      from workspaces w
     where w.id = b.workspace_id and b.edit_started_at is not null
       and old.id = case tg_table_name when 'students' then w.student_id else w.project_id end;
  end if;
  return old;
end $$;

drop trigger if exists trg_settle_before_delete on students;
create trigger trg_settle_before_delete
  before delete on students
  for each row execute function settle_before_delete();

drop trigger if exists trg_settle_before_delete on projects;
create trigger trg_settle_before_delete
  before delete on projects
  for each row execute function settle_before_delete();

-- ------------------------------------------------- what the staff call
/**
 * How much each student did on this project, on each team they did it with, and
 * the name they last had. The project may be gone: its rows say whose it was.
 */
drop function if exists ledger_overview(uuid);
create function ledger_overview(pid uuid)
returns table (student_id uuid, student_name text, team_id uuid, team_name text, actions bigint, prompts bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(project_staff(coalesce(project_course(pid),
                    (select e.course_id from ledger_events e where e.project_id = pid limit 1))), false) then
    raise sqlstate 'PT403' using message = 'Only this course''s staff can read its ledger';
  end if;
  return query
    select e.student_id, (array_agg(e.student_name order by e.id desc))[1],
           e.team_id, (array_agg(e.team_name order by e.id desc))[1],
           count(*), count(*) filter (where e.kind = 'prompt_sent')
      from ledger_events e
     where e.project_id = pid
     group by e.student_id, e.team_id;
end $$;

/** The projects of this course that were deleted and left a ledger, the one last worked on first. */
create or replace function past_ledgers(cid uuid)
returns table (project_id uuid, title text, last_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(project_staff(cid), false) then
    raise sqlstate 'PT403' using message = 'Only this course''s staff can read its ledger';
  end if;
  return query
    select e.project_id, (array_agg(e.project_title order by e.id desc))[1], max(e.occurred_at)
      from ledger_events e
     where e.course_id = cid
       and not exists (select 1 from projects p where p.id = e.project_id)
     group by e.project_id
     order by 3 desc;
end $$;

-- -------------------------------------------------------------------- RLS
drop policy if exists "ledger readers read ai_messages" on ai_messages;
create policy "ledger readers read ai_messages" on ai_messages
  for select to authenticated using (exists (select 1 from ledger_events e where e.message_id = ai_messages.id));

revoke all on function
  stamp_ledger_names(), stamp_message_course(), settle_before_delete(), ledger_overview(uuid), past_ledgers(uuid)
  from public, anon, authenticated, service_role;
grant execute on function ledger_overview(uuid), past_ledgers(uuid) to authenticated;
