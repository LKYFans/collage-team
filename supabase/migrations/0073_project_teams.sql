-- 0073: teams for one project.
--
-- Run in Supabase → SQL Editor, after 0072. Safe to re-run.
--
-- THE NEED. An instructor sets a course's projects up ahead of time, each with
-- its own teams: one arrangement for the robot fair, another for the bridge
-- build. A project already grades one set (projects.team_set_id, 0059), and
-- everything that reads a project's teams already reads that set when there is
-- one: grading, a student's team and results (0063), a video hand-in (0065).
-- What was missing is a way to make a set for one project that is not taken
-- for the class's teams.
--
-- THE SHAPE. One column, the project-level twin of team_sets.activity_id:
--
--   team_sets.project_id   the project this set was made for. Like a set
--                          made for one activity (0068), it is never the
--                          class's teams. Deleting the project deletes it.
--
-- projects.team_set_id stays the one answer to "which teams does this project
-- grade", for a project fair and a video activity's project alike. Null: the
-- class's set in use, until the first grade fixes it (0059), exactly as
-- before. Set ahead of time: the project's own teams. Only the instructor sets
-- it, only to a set on the course, and once a team is graded it keeps it
-- (guard_project, 0059 and 0066). None of that changes here.
--
-- default_team_set (0068) and project_current_set (0059, last written by
-- 0072) choose the class's set only among sets made for no project, so a set
-- made for one project is never adopted as the class's, nor followed by
-- another project. project_current_set keeps what 0072 added: an individual
-- video's solo set is never the class's either.

do $$
begin
  if to_regprocedure('public.default_team_set(uuid)') is null
     or to_regprocedure('public.project_current_set(uuid)') is null
     or to_regclass('public.projects') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'team_sets'
                       and column_name = 'solo') then
    raise exception 'Missing projects, default_team_set or individual videos -- run every migration through 0072 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------------ column
alter table team_sets
  add column if not exists project_id uuid references projects(id) on delete cascade;

create index if not exists idx_team_sets_project on team_sets (project_id)
  where project_id is not null;

-- The project has to be on the set's course: Roster and teams lists a set made
-- for a project under that project's name, and a set is only ever the course's.
create or replace function guard_team_set_project() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.project_id is not null and not exists (
    select 1 from projects p where p.id = new.project_id and p.course_id = new.course_id)
  then
    raise exception 'That project belongs to another course';
  end if;
  return new;
end $$;

revoke all on function guard_team_set_project() from public, anon, authenticated;

drop trigger if exists trg_guard_team_set_project on team_sets;
create trigger trg_guard_team_set_project
  before insert or update of project_id, course_id on team_sets
  for each row execute function guard_team_set_project();

-- ------------------------------------------------------- the class's set
create or replace function default_team_set(cid uuid) returns uuid
language sql stable set search_path = public as $$
  select s.id from team_sets s
   where s.course_id = cid and s.activity_id is null and s.project_id is null
   order by s.created_at, s.id limit 1;
$$;

revoke all on function default_team_set(uuid) from public, anon, authenticated;

/**
 * The set a project with none of its own follows: the one the course names,
 * else the first whole-class set, else the newest set that is neither made for
 * a project, which is that project's alone, nor an individual video's (0072).
 */
create or replace function project_current_set(cid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.id from courses c join team_sets s on s.id = c.current_team_set_id
      where c.id = cid),
    (select s.id from team_sets s
      where s.course_id = cid and s.activity_id is null and s.project_id is null
      order by s.created_at, s.id limit 1),
    (select s.id from team_sets s
      where s.course_id = cid and not s.solo and s.project_id is null
      order by s.created_at desc, s.id desc limit 1));
$$;

revoke all on function project_current_set(uuid) from public, anon, authenticated;
