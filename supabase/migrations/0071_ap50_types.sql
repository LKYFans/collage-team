-- 0071: AP 50's activity types, only in a course that teaches AP 50.
--
-- Run in Supabase → SQL Editor, after 0070. Safe to re-run.
--
-- THE NEED. Combo, Challenge, Skills and Amplify are AP 50's own shapes of
-- work: a Combo is a scanned write-up graded against AP 50's Combo rubric, a
-- Challenge a problem set filed page by page under its questions, Skills and
-- Amplify the two halves of AP 50's weekly rhythm. Every course this app ran
-- so far was AP 50, so every course offered them. A course that is not AP 50
-- sets Assignments (0070), and a picker that offers it four types it has no
-- use for is a picker an instructor has to learn to ignore.
--
-- THE SHAPE.
--
--   courses.legacy_types   true for an AP 50 course; the instructor's "AP 50
--                          course" checkbox. False by default, so a new
--                          course is an ordinary one unless they say so.
--                          The backfill below marks every course that already
--                          holds one of the four, so last year's AP 50 course
--                          and this year's go on exactly as they were.
--   ap50_type(type)        the four types. Paired with AP50_TYPES in
--                          src/checkins/types.ts: change the two together.
--   activities             refuses one of the four in a course that is not
--                          marked, on insert or on a change of type or course.
--                          Any other edit to an existing Combo is untouched.
--   courses                refuses the box being UNticked while the course
--                          still holds one of the four, so the rule above is
--                          true of every row, not only of new ones.
--
-- WHO MAY TICK IT. The owner. A TF may write one column of a course, the live
-- week, and 0010's guard_course_live_week refuses anything beyond it — this
-- column included, with no change here.
--
-- THE DEFAULT TYPE. activities.type has defaulted to 'challenge' since 0006,
-- and the app makes an activity in two steps: insert, then set the type. Left
-- alone, every new activity in an ordinary course would be refused at the
-- insert for a type nobody chose. It defaults to 'upload' now, which every
-- course may hold; the app sets the real type straight after, as before.

do $$
begin
  if to_regclass('public.activities') is null
     or to_regclass('public.courses') is null
     or to_regprocedure('public.owns_course(uuid)') is null
     or not exists (
       select 1 from pg_constraint
        where conrelid = 'public.activities'::regclass
          and contype = 'c'
          and pg_get_constraintdef(oid) ilike '%''upload''%') then
    raise exception 'Missing activities, courses or the Assignment type -- run every migration through 0070 before this file.';
  end if;
end $$;

-- --------------------------------------------------------------- the flag
alter table courses add column if not exists legacy_types boolean not null default false;

comment on column courses.legacy_types is
  'An AP 50 course: offers Combo, Challenge, Skills and Amplify (0071).';

/**
 * Combo, Challenge, Skills, Amplify: the types only an AP 50 course offers.
 *
 * The list mirrors AP50_TYPES in src/checkins/types.ts: change the two
 * together. Immutable so the guards below can call it per row for free.
 */
create or replace function ap50_type(t text) returns boolean
language sql immutable as $$
  select coalesce(t in ('combo', 'challenge', 'skills', 'amplify'), false);
$$;

grant execute on function ap50_type(text) to authenticated;

-- Every course that already holds one of the four is an AP 50 course. Only
-- ever ticks the box, never unticks it, so a re-run leaves an instructor's
-- own choice alone.
update courses c
   set legacy_types = true
 where not c.legacy_types
   and exists (select 1 from activities a where a.course_id = c.id and ap50_type(a.type));

alter table activities alter column type set default 'upload';

-- -------------------------------------------------------------- the rules
/**
 * One of the four only where the course is marked AP 50.
 *
 * Insert, and a change of type or course: what puts a Combo somewhere new.
 * (0011 already refuses moving an activity between courses; the course is
 * checked here anyway so this guard does not lean on that one.) An update
 * that leaves both alone — a Combo's title, dates, points — is not
 * this guard's business, so last year's Combos stay editable however the
 * column reads. No exemption for the service role: the courses guard below
 * relies on this holding for every row.
 */
create or replace function guard_ap50_type() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not ap50_type(new.type) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.type is not distinct from old.type
     and new.course_id is not distinct from old.course_id then
    return new;
  end if;
  if not coalesce((select c.legacy_types from courses c where c.id = new.course_id), false) then
    raise exception 'Combo, Challenge, Skills and Amplify are for AP 50 courses. Tick "AP 50 course" to add them here.';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_ap50_type on activities;
create trigger trg_guard_ap50_type
  before insert or update of type, course_id on activities
  for each row execute function guard_ap50_type();

/**
 * The box stays ticked while the course holds one of the four.
 *
 * Unticking it then would leave Combos in a course that cannot have them —
 * the picker would have no entry for their own type. The app disables the
 * checkbox with the same reason; this is what holds when the app is wrong.
 */
create or replace function guard_course_legacy_types() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.legacy_types and not new.legacy_types
     and exists (select 1 from activities a where a.course_id = new.id and ap50_type(a.type)) then
    raise exception 'This course has Combo, Challenge, Skills or Amplify activities, so it stays an AP 50 course.';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_course_legacy_types on courses;
create trigger trg_guard_course_legacy_types
  before update of legacy_types on courses
  for each row execute function guard_course_legacy_types();
