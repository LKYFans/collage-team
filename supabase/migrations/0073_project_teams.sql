-- 0073: teams for chosen activities and projects.
--
-- Run in Supabase → SQL Editor, after 0072. Safe to re-run.
--
-- THE NEED. An instructor sets a course's work up ahead of time with teams of
-- its own: one arrangement for two labs and the robot fair, another for the
-- bridge build. A set made for one activity (0068) or several (the team
-- builder) already does this for activities. A project already grades one set
-- (projects.team_set_id, 0059), and everything that reads a project's teams
-- reads that set when there is one: grading, a student's team and results
-- (0063), a video hand-in (0065). What was missing is a way to say that a set
-- is some activities' and projects' own, not the class's, when no activity is
-- among them.
--
-- THE SHAPE. One mark on the set; which work uses it is said by the work:
--
--   team_sets.own           made for the activities and projects that point at
--                           it. Never the class's teams. Every set made for an
--                           activity (team_sets.activity_id, 0068) is one, and
--                           stays one when that activity is deleted.
--   activities.team_set_id  an activity's own teams (0068).
--   projects.team_set_id    the teams a project grades (0059). Set ahead of
--                           time: its own. Only the instructor sets it, only
--                           to a set on the course, and once a team is graded
--                           it keeps it (guard_project, 0059 and 0066).
--
-- Deleting a project or an activity leaves the set for whatever else uses it.
--
-- default_team_set (0068) and project_current_set (0059, last written by
-- 0072) choose the class's set only among sets that are not own. An
-- individual video's solo set (0072) is made for its activity, so it is own
-- too, and stays out of the class's teams as 0072 has it.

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
alter table team_sets add column if not exists own boolean not null default false;

update team_sets set own = true where activity_id is not null and not own;

-- A set made for an activity is own however it was written: an app from
-- before this file sends activity_id alone.
create or replace function team_set_own() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.activity_id is not null then
    new.own := true;
  end if;
  return new;
end $$;

revoke all on function team_set_own() from public, anon, authenticated;

drop trigger if exists trg_team_set_own on team_sets;
create trigger trg_team_set_own
  before insert or update of activity_id, own on team_sets
  for each row execute function team_set_own();

-- ------------------------------------------------------- the class's set
create or replace function default_team_set(cid uuid) returns uuid
language sql stable set search_path = public as $$
  select s.id from team_sets s
   where s.course_id = cid and not s.own
   order by s.created_at, s.id limit 1;
$$;

revoke all on function default_team_set(uuid) from public, anon, authenticated;

/**
 * The set a project with none of its own follows: the one the course names,
 * else the first whole-class set. Never an own set: those are the teams of
 * the work that points at them, an individual video's included (0072). 0059's
 * last resort, the newest set of any kind, could only ever pick an own set,
 * so it is gone.
 */
create or replace function project_current_set(cid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.id from courses c join team_sets s on s.id = c.current_team_set_id
      where c.id = cid),
    (select s.id from team_sets s
      where s.course_id = cid and not s.own
      order by s.created_at, s.id limit 1));
$$;

revoke all on function project_current_set(uuid) from public, anon, authenticated;
