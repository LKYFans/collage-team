-- Teams: deleting a team no longer deletes other buckets' data.
--
-- Run in Supabase → SQL Editor, after 0063. Safe to re-run.
--
-- Until now thirteen tables pointed at teams with ON DELETE CASCADE, so
-- deleting a team, or re-forming a set (which deleted its teams), deleted
-- with it: team scores in the gradebook, check-in marks, absences and
-- graders, team files and folders, who was on which team for each activity,
-- live-question votes, locks, tries, leader votes and team setup, and project
-- grades. The warning before re-forming counted only some of that.
--
-- What changes:
--   - Every foreign key to teams from another table now refuses the delete
--     instead (NO ACTION) while anything still points at the team. The one
--     exception is team_members: who is on a team belongs to the team.
--     NO ACTION rather than RESTRICT because it is checked once the whole
--     statement has run: deleting a whole class still works, since the
--     class's results and marks go in the same statement as its teams.
--   - teams.archived_at: a team that has recorded work is archived instead
--     of deleted. It leaves the team lists and loses its members; everything
--     recorded against it stays.
--   - team_recorded_work(team_ids): what is recorded against these teams,
--     table by table, read from the schema rather than a hand-kept list, so
--     a table added later is counted without anyone remembering to.
--
-- The app (Teams screen) now re-forms teams into a NEW team set when the
-- current one has recorded work, and archives a team rather than deleting
-- it. supabase/tests/0064_team_data_safety.sql checks all of this, and that
-- no foreign key between two buckets' tables cascades.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regclass('public.project_gradings') is null then
    raise exception 'Missing project grading -- run 0059 before this file.';
  end if;
  if to_regclass('public.activity_rosters') is null then
    raise exception 'Missing activity rosters -- run 0045 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------ the column
alter table teams add column if not exists archived_at timestamptz;

-- --------------------------------------------------------- the foreign keys
-- Found in the schema rather than listed, so the re-run is a no-op and no
-- table is missed. Each is re-made with the same definition and only the
-- delete rule changed.
do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as child, pg_get_constraintdef(c.oid) as def
      from pg_constraint c
     where c.contype = 'f'
       and c.confrelid = 'public.teams'::regclass
       and c.confdeltype = 'c'
       and c.conrelid <> 'public.team_members'::regclass
  loop
    execute format('alter table %s drop constraint %I', r.child, r.conname);
    execute format('alter table %s add constraint %I %s', r.child, r.conname,
                   replace(r.def, 'ON DELETE CASCADE', 'ON DELETE NO ACTION'));
  end loop;
end $$;

-- ------------------------------------------------- what a team has recorded
/**
 * What is recorded against these teams: one row per table that has any,
 * with how many rows. Every table with a foreign key to teams is counted,
 * except team_members. The Teams screen reads this before re-forming,
 * deleting a team or deleting a set, and says what stays.
 *
 * Staff of the teams' class only (the owner or a TF). The counts read every
 * row, whatever the caller's own read rules, because a count that skipped
 * rows a TF can't see would under-report what a delete would keep.
 */
create or replace function team_recorded_work(team_ids uuid[])
returns table (source text, n bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  r   record;
  cnt bigint;
begin
  if auth.uid() is not null and exists (
       select 1 from unnest(team_ids) as want(tid)
        where not exists (
          select 1 from teams t
            join team_sets ts on ts.id = t.team_set_id
            join courses c on c.id = ts.course_id
           where t.id = want.tid
             and (c.owner_id = auth.uid()
                  or exists (select 1 from course_tfs f
                              where f.course_id = c.id and f.user_id = auth.uid())))) then
    raise exception 'Those teams aren''t on a class you teach';
  end if;

  for r in
    select c.conrelid::regclass::text as tbl, a.attname::text as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'public.teams'::regclass
       and c.conrelid <> 'public.team_members'::regclass
       and array_length(c.conkey, 1) = 1
     order by 1, 2
  loop
    execute format('select count(*) from %s where %I = any($1)', r.tbl, r.col)
       into cnt using team_ids;
    if cnt > 0 then
      source := r.tbl;
      n := cnt;
      return next;
    end if;
  end loop;
end $$;

revoke all on function team_recorded_work(uuid[]) from public, anon;
grant execute on function team_recorded_work(uuid[]) to authenticated;

-- ------------------------------------------------- deleting a whole class
/**
 * Deleting a class is the one delete that takes everything, team work
 * included. Most of it goes through the class's activities and projects, but
 * team files and folders hang off teams alone, and teams now refuse to go
 * while anything points at them. So before the class row goes, this clears
 * every row that points at the class's teams, found the same way
 * team_recorded_work finds them. The cascade from courses does the rest.
 */
create or replace function clear_class_team_work() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r   record;
  ids uuid[];
begin
  select array_agg(t.id) into ids
    from teams t join team_sets ts on ts.id = t.team_set_id
   where ts.course_id = old.id;
  if ids is null then
    return old;
  end if;
  for r in
    select c.conrelid::regclass::text as tbl, a.attname::text as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f'
       and c.confrelid = 'public.teams'::regclass
       and c.conrelid <> 'public.team_members'::regclass
       and array_length(c.conkey, 1) = 1
     order by 1, 2
  loop
    execute format('delete from %s where %I = any($1)', r.tbl, r.col) using ids;
  end loop;
  return old;
end $$;

revoke all on function clear_class_team_work() from public, anon, authenticated;

drop trigger if exists courses_clear_team_work on courses;
create trigger courses_clear_team_work
  before delete on courses
  for each row execute function clear_class_team_work();
