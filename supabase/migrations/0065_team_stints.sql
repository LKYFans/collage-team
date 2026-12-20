-- 0065: a log of who was on which team, and when.
--
-- Run in Supabase → SQL Editor, after 0064. Safe to re-run.
--
-- THE PROBLEM. An instructor re-forms teams several times a term and wants
-- every new arrangement to give students new teammates. Form teams worked out
-- "who has worked together" from the team sets the course still has, as they
-- look now. That is not the history. A student dragged to another team, a set
-- edited in the builder, the assistant's moves and a list import all rewrite a
-- set in place, and deleting a set takes its teams with it. Pairs who worked
-- together for weeks dropped out of the history, and pairs who never did
-- appeared in it. The assistant never read earlier teams at all.
--
-- THE FIX. One table, written only by the database:
--
--   team_stints   one row per stretch a student spent on a team while its set
--                 was the class's set in use: from joined_at to left_at, which
--                 is null while they are still on it
--
-- A set that is not in use is a draft or a spare, and nobody works in it, so
-- nothing is logged for it. Triggers keep the log. A student put on a team of
-- the set in use starts a stint, and taking them off ends it. Moving the class
-- onto another set ends every open stint and starts one for each member of the
-- new set. The team and set ids are not foreign keys, so deleting a team, a set
-- or an activity ends the stints on it and keeps them. Deleting a student
-- deletes theirs.
--
-- The table only records. Whether two stints make two people teammates (10
-- minutes together, so an Apply undone a minute later does not count) is
-- decided in one place, src/checkins/teammateHistory.ts.
--
-- WHICH SET IS IN USE, made explicit so the triggers have one answer.
-- courses.current_team_set_id (0045) was only part of it. Where it is null (a
-- course whose first set came from "+ New set", or whose set in use was
-- deleted) the app falls back to the first whole-session set, else the newest:
-- currentSetOf in src/checkins/data.ts. The column now always holds that
-- answer. It is backfilled with the same rule, a course's first set is adopted
-- by the same rule, and when the set in use is deleted the same rule picks
-- again. Nothing on screen changes, because the app's fallback already said so.
--
-- THE BACKFILL IS AN APPROXIMATION. Nothing recorded who joined or left a team
-- before this, so each course starts from what is left of its teams:
--   - The set in use: its members, on it since the set was made, still on it.
--   - Every other set with anyone on it: its members, from when the set was
--     made until the course's next set was made (or until now, for the newest).
--     Membership is as it is now, so a set rewritten in place backfills as its
--     last version.
--   - Every activity's frozen teams (0045): the hour after they were frozen.
--     That keeps the people who worked together on an activity even where
--     later moves rewrote their set.
-- A course that already has stints is skipped, so a re-run adds nothing.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'courses'
                    and column_name = 'current_team_set_id')
     or to_regclass('public.activity_rosters') is null then
    raise exception 'Missing courses.current_team_set_id or activity_rosters -- run 0045 before this file.';
  end if;
  if to_regprocedure('public.my_tf_course_ids()') is null
     or to_regprocedure('public.owns_course(uuid)') is null then
    raise exception 'Missing my_tf_course_ids or owns_course -- run every migration through 0064 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------------- table
create table if not exists team_stints (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references courses(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  -- No foreign key on the team or the set: the log outlives both.
  team_id     uuid not null,
  /** As it was when they joined. */
  team_name   text not null,
  set_id      uuid not null,
  set_name    text,
  joined_at   timestamptz not null default now(),
  /** Null while they are still on the team. */
  left_at     timestamptz
);

create index if not exists idx_team_stints_course on team_stints (course_id);
create index if not exists idx_team_stints_student on team_stints (student_id);
-- One open stint per student per team, so starting one twice starts one.
create unique index if not exists uq_team_stints_open
  on team_stints (student_id, team_id) where left_at is null;

-- -------------------------------------------------------- the set in use
/**
 * The set a course uses when none is chosen, picked the way currentSetOf
 * picks it: the first whole-session set, else the newest.
 */
create or replace function default_team_set(cid uuid) returns uuid
language sql stable set search_path = public as $$
  select coalesce(
    (select s.id from team_sets s where s.course_id = cid and s.activity_id is null
      order by s.created_at, s.id limit 1),
    (select s.id from team_sets s where s.course_id = cid
      order by s.created_at desc, s.id desc limit 1));
$$;

revoke all on function default_team_set(uuid) from public, anon, authenticated;

-- Before the triggers below exist, so the backfill further down starts these
-- courses' stints from their sets, not from now.
update courses c
   set current_team_set_id = default_team_set(c.id)
 where c.current_team_set_id is null
   and default_team_set(c.id) is not null;

/** A course with sets always has one in use. */
create or replace function fill_current_team_set() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.current_team_set_id is null then
    new.current_team_set_id := default_team_set(new.id);
  end if;
  return new;
end $$;

/** A course's first set is the one in use, as currentSetOf already said. */
create or replace function adopt_first_team_set() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update courses
     set current_team_set_id = default_team_set(id)
   where id = new.course_id and current_team_set_id is null;
  return null;
end $$;

-- Deleting the set in use nulls the column (0045's foreign key), and this
-- picks again. "f" sorts before 0045's guard, which then checks the pick.
drop trigger if exists trg_fill_current_team_set on courses;
create trigger trg_fill_current_team_set
  before update of current_team_set_id on courses
  for each row execute function fill_current_team_set();

drop trigger if exists trg_adopt_first_team_set on team_sets;
create trigger trg_adopt_first_team_set
  after insert on team_sets
  for each row execute function adopt_first_team_set();

-- ---------------------------------------------------------------- backfill
-- One statement, so every course is judged "has no stints yet" before any of
-- its rows go in.
with todo as (
  select c.id, c.current_team_set_id from courses c
   where not exists (select 1 from team_stints x where x.course_id = c.id)
),
sets as (
  select s.id, s.course_id, s.name, s.created_at,
         s.id = todo.current_team_set_id as in_use,
         (select min(n.created_at) from team_sets n
           where n.course_id = s.course_id and n.created_at > s.created_at) as next_at
    from team_sets s
    join todo on todo.id = s.course_id
)
insert into team_stints (course_id, student_id, team_id, team_name, set_id, set_name, joined_at, left_at)
select s.course_id, tm.student_id, t.id, t.name, s.id, s.name, s.created_at,
       case when s.in_use then null else coalesce(s.next_at, now()) end
  from sets s
  join teams t on t.team_set_id = s.id
  join team_members tm on tm.team_id = t.id
union all
select ts.course_id, r.student_id, t.id, t.name, ts.id, ts.name,
       r.frozen_at, least(r.frozen_at + interval '1 hour', now())
  from activity_rosters r
  join teams t on t.id = r.team_id
  join team_sets ts on ts.id = t.team_set_id
  join todo on todo.id = ts.course_id
on conflict do nothing;

-- ---------------------------------------------------------------- triggers
-- Definer: the people whose moves are logged cannot write the log.

/**
 * On or off a team. Ending a stint reads only the log, because when a team or
 * set is deleted its rows may already be gone.
 */
create or replace function log_team_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('DELETE', 'UPDATE') then
    update team_stints
       set left_at = now()
     where student_id = old.student_id and team_id = old.team_id and left_at is null;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    insert into team_stints (course_id, student_id, team_id, team_name, set_id, set_name)
    select ts.course_id, new.student_id, t.id, t.name, ts.id, ts.name
      from teams t
      join team_sets ts on ts.id = t.team_set_id
      join courses c on c.id = ts.course_id and c.current_team_set_id = ts.id
     where t.id = new.team_id
    on conflict (student_id, team_id) where left_at is null do nothing;
  end if;
  return null;
end $$;

/** The class moves to another set: the old set's stints end, the new set's start. */
create or replace function switch_team_stints() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update team_stints
     set left_at = now()
   where course_id = new.id and left_at is null;
  insert into team_stints (course_id, student_id, team_id, team_name, set_id, set_name)
  select new.id, tm.student_id, t.id, t.name, ts.id, ts.name
    from team_sets ts
    join teams t on t.team_set_id = ts.id
    join team_members tm on tm.team_id = t.id
   where ts.id = new.current_team_set_id
  on conflict (student_id, team_id) where left_at is null do nothing;
  return null;
end $$;

drop trigger if exists trg_log_team_member on team_members;
create trigger trg_log_team_member
  after insert or update or delete on team_members
  for each row execute function log_team_member();

drop trigger if exists trg_switch_team_stints on courses;
create trigger trg_switch_team_stints
  after update of current_team_set_id on courses
  for each row
  when (old.current_team_set_id is distinct from new.current_team_set_id)
  execute function switch_team_stints();

-- --------------------------------------------------------------------- RLS
alter table team_stints enable row level security;

-- The course's staff, by the same tests as the roster and its teams: the owner
-- (0004) and any TF on the course (0007). Students read none of it.
drop policy if exists "own team_stints" on team_stints;
create policy "own team_stints" on team_stints
  for select to authenticated
  using (owns_course(course_id));

drop policy if exists "tf reads team_stints" on team_stints;
create policy "tf reads team_stints" on team_stints
  for select to authenticated
  using (course_id in (select my_tf_course_ids()));

-- Read-only to every client: the triggers above are its only writers.
revoke all on team_stints from anon, authenticated;
grant select on team_stints to authenticated;
