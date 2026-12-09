-- 0070: a course with team sets always has a current one.
--
-- Run in Supabase → SQL Editor, after 0068 (it does not need 0069). Safe to re-run.
--
-- THE BUG. courses.current_team_set_id (0045) is the one stored answer to
-- "which teams is the class using now". 0045 filled it in for the courses that
-- existed when it ran; after that, only "Use these teams now" and the
-- assistant's re-seating set it. A course made later, whose teams came from an
-- import or its first "+ New set", had none. Most screens never noticed:
-- currentSetOf() (src/checkins/data.ts) falls back to the first whole-session
-- set, so the header showed the student's team. The Progress tab and Collage
-- Capture don't fall back. signedInStudent() (src/trace/supabase/student.ts)
-- and capture_team_of() (0068) read the stored set only, so a student plainly
-- on a team was told "You're not on a team yet" and couldn't link the
-- extension. Team mode (start_live_team, 0047: "Form teams on the Teams page
-- first") and team evaluations (save_team_eval, 0058) read only the stored set
-- too. The Teams screen gave no way out: the fallback set already read
-- "in use", so "Use these teams now" never appeared. (The open PR #31, into
-- main, records the set the roster import creates; this covers every path,
-- in the database, and the two agree.)
--
-- THE FIX. Store the answer currentSetOf() was already giving, and keep it
-- stored:
--
--   default_team_set(course)   currentSetOf()'s pick: the first whole-session set, else the newest
--   backfill                   every course with sets and no current set gets that pick
--   a course's first set       becomes its current set when it is made
--   clearing it                (deleting the current set: the foreign key's on delete
--                              set null) falls back to the pick, not to nothing
--
-- So a course has no current set only when it has no sets, and every reader,
-- with a fallback or without, lands on the same team.
--
-- NOT CHANGED: a set made while the course already has a current one is not
-- put in use. Building the next arrangement must not move the class onto it
-- halfway (TeamsPillar's onCreateSet; seating.ts fills a set before switching).
-- Which is the one place this differs from the old fallback, on purpose: when
-- a course's first set was for one activity, a whole-session set made later
-- doesn't take over by itself, where currentSetOf() used to jump to it while
-- it was still empty.
--
-- Only a course's owner makes or deletes team sets (RLS, "own team_sets"), so
-- the course update below never meets trg_guard_course_live_week's refusal of
-- a TF touching more than the live week.

-- ------------------------------------------------------------------ the pick
-- Same order as 0045's backfill and currentSetOf() over sets in (created_at, id)
-- order: sets.find(activity_id == null) ?? sets[sets.length - 1].
create or replace function default_team_set(cid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select ts.id
    from team_sets ts
   where ts.course_id = cid
   order by (ts.activity_id is null) desc,
            case when ts.activity_id is null then ts.created_at end asc,
            case when ts.activity_id is null then ts.id end asc,
            ts.created_at desc,
            ts.id desc
   limit 1;
$$;

-- The triggers below call it as its owner; nobody needs to call it directly.
revoke execute on function default_team_set(uuid) from public, anon, authenticated;

-- ------------------------------------------------------- cleared: fall back
-- Named to fire before trg_guard_current_team_set (triggers fire in name
-- order), so the guard checks the set this picks.
create or replace function default_current_team_set() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.current_team_set_id is null then
    new.current_team_set_id := default_team_set(new.id);
  end if;
  return new;
end $$;

drop trigger if exists trg_default_current_team_set on courses;
create trigger trg_default_current_team_set
  before update of current_team_set_id on courses
  for each row when (new.current_team_set_id is null)
  execute function default_current_team_set();

-- ------------------------------------------------- the first set is current
create or replace function first_team_set_is_current() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update courses
     set current_team_set_id = default_team_set(new.course_id)
   where id = new.course_id and current_team_set_id is null;
  return null;
end $$;

drop trigger if exists trg_first_team_set_is_current on team_sets;
create trigger trg_first_team_set_is_current
  after insert on team_sets
  for each row execute function first_team_set_is_current();

-- ---------------------------------------------------------------- backfill
-- Only where it is unset, so a re-run does not undo a later choice.
update courses c
   set current_team_set_id = default_team_set(c.id)
 where c.current_team_set_id is null
   and exists (select 1 from team_sets ts where ts.course_id = c.id);
