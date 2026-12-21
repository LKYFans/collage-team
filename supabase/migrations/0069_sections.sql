-- 0069: sections inside a course.
--
-- Run in Supabase → SQL Editor, after 0068. Safe to re-run.
--
-- THE NEED. A course meets in sections, and a team works together in one of
-- them: everyone on a team has to be in the same section. Until now the only
-- way to say "section" was to make each one a course of its own, which splits
-- the activities, the rubrics and the gradebook along with the roster. An
-- instructor wants one course, its students told apart by section, teams
-- formed inside each, and each TF put on the sections they lead.
--
-- THE SHAPE.
--
--   course_sections          one row per section of a course: a name and an
--                            order. Owned by the instructor.
--   students.section_id      the section a student is in. Null is "no section
--                            yet", which is every student before this runs and
--                            everyone who joins by class code afterwards.
--                            Deleting a section nulls it.
--   course_tfs.section_ids   the sections a TF leads. Empty means none named,
--                            which the app reads as the whole course. On the
--                            TF's own row, because that row is the one thing
--                            every TF may already read (0007).
--
-- NOTHING IS ENFORCED ABOUT TEAMS HERE. A team's section is the section of the
-- people on it; the app forms teams inside a section and says so when a team
-- mixes two. Access is unchanged too: a TF still reads the whole course, and
-- the sections they lead decide what they are shown first, not what they may
-- see.

do $$
begin
  if to_regclass('public.course_tfs') is null
     or to_regprocedure('public.owns_course(uuid)') is null
     or to_regprocedure('public.my_tf_course_ids()') is null
     or to_regprocedure('public.my_course_ids()') is null then
    raise exception 'Missing course_tfs, owns_course or my_course_ids -- run every migration through 0068 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------------- table
create table if not exists course_sections (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references courses(id) on delete cascade,
  name        text not null check (length(btrim(name)) > 0),
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);

create index if not exists idx_course_sections_course on course_sections (course_id);
-- Two sections of one course cannot share a name: the class list names a
-- student's section by what it is called.
create unique index if not exists uniq_course_section_name
  on course_sections (course_id, lower(btrim(name)));

alter table students
  add column if not exists section_id uuid references course_sections(id) on delete set null;
create index if not exists idx_students_section on students (section_id)
  where section_id is not null;

alter table course_tfs
  add column if not exists section_ids uuid[] not null default '{}';

-- ------------------------------------------------------------------ guards
-- A section has to be one of the row's own course's. Without this a student
-- could be filed under another course's section, and its name read back here.
create or replace function guard_student_section() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.section_id is not null and not exists (
    select 1 from course_sections s where s.id = new.section_id and s.course_id = new.course_id)
  then
    raise exception 'That section belongs to another course';
  end if;
  return new;
end $$;

revoke all on function guard_student_section() from public, anon, authenticated;

drop trigger if exists trg_guard_student_section on students;
create trigger trg_guard_student_section
  before insert or update of section_id, course_id on students
  for each row execute function guard_student_section();

create or replace function guard_tf_sections() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from unnest(new.section_ids) as sid
     where not exists (select 1 from course_sections s
                        where s.id = sid and s.course_id = new.course_id))
  then
    raise exception 'That section belongs to another course';
  end if;
  return new;
end $$;

revoke all on function guard_tf_sections() from public, anon, authenticated;

drop trigger if exists trg_guard_tf_sections on course_tfs;
create trigger trg_guard_tf_sections
  before insert or update of section_ids, course_id on course_tfs
  for each row execute function guard_tf_sections();

-- An array is not a foreign key, so a deleted section is taken off every TF
-- who led it here.
create or replace function drop_section_from_tfs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update course_tfs t
     set section_ids = array_remove(t.section_ids, old.id)
   where t.course_id = old.course_id and old.id = any (t.section_ids);
  return old;
end $$;

revoke all on function drop_section_from_tfs() from public, anon, authenticated;

drop trigger if exists trg_drop_section_from_tfs on course_sections;
create trigger trg_drop_section_from_tfs
  after delete on course_sections
  for each row execute function drop_section_from_tfs();

-- --------------------------------------------------------------------- RLS
alter table course_sections enable row level security;

-- The instructor writes them; anyone who can see the course reads them.
drop policy if exists "own course_sections" on course_sections;
create policy "own course_sections" on course_sections
  for all to authenticated
  using (owns_course(course_id)) with check (owns_course(course_id));

drop policy if exists "read course_sections" on course_sections;
create policy "read course_sections" on course_sections
  for select to authenticated
  using (course_id in (select my_course_ids()) or course_id in (select my_tf_course_ids()));

grant select, insert, update, delete on course_sections to authenticated;
