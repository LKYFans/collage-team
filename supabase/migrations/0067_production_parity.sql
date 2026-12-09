-- Production parity: what three earlier migrations meant that the live
-- project never got.
--
-- Run in Supabase -> SQL Editor, on the live project, when you choose to.
-- Safe to re-run, and a no-op on a database built from these migrations (a
-- local copy, or the hosted dev copy). It does not depend on Trace's
-- 0064-0066 and may run before them. Plain ASCII on purpose: section 4 exists
-- because a paste once turned an em dash into three other characters, and
-- this file must survive the same paste.
--
-- A read-only comparison of the live project with a database built from
-- 0001-0063 (8 Dec 2026) found these differences, all on the live side.
--
-- 1. 0006 was corrected in place (commit 059ee8c, 3 Aug) after its first
--    version had already run live, so the live project kept the first
--    version's:
--      - uniq_student_user: one roster row per login across ALL courses. A
--        student on two courses' rosters can't be claimed on the second.
--        0006, 0029 and 0030 all assume uniq_student_user_course (one per
--        course) instead.
--      - "student reads classmates": a student reads every roster row on
--        their course, email included. Now themselves and their teammates.
--      - "student writes own result" / "student updates own result" without
--        is_student() and my_check_in(): a copied check_in_id could attach a
--        row to another course. (guard_student_grading, which stops a student
--        grading themselves, is already current live.)
-- 2. 0018's delete policies on team_resources and the resources bucket: live
--    still has 0017's, so the course owner can't remove a team's file.
--    can_remove_team_resource itself is already live.
-- 3. 0037 never ran: no can_write_rubric, and the rubric and question write
--    policies are still 0036's. The app copes (facultyData.ts reads a missing
--    function as "don't know"), but the pencil can show to a TF the database
--    then refuses.
-- 4. guard_te_shape, save_team_eval and score_team_eval have garbled em
--    dashes in their error messages, which students see.
--
-- Checked against live data before writing (counts only): no roster row is
-- linked to a non-student profile, no result is attached to another course's
-- check-in, and no login is on two courses. So the tighter rules strand
-- nobody and hide nothing anyone has now.
--
-- Not here, on purpose:
--   - 0006's profiles backfill: a one-time fix for accounts made before 0006.
--   - lock_team_answer, move_team_on, set_live_absences: live differs only in
--     comments.
--   - EXECUTE grants on functions: live is stricter than these migrations
--     (anon can run none of the helper functions). That is the live project
--     being safer, so nothing here loosens it.

-- ------------------------------------------------------------------ 1. 0006

-- New index first, so there's never a moment with no uniqueness at all.
create unique index if not exists uniq_student_user_course
  on students (course_id, user_id) where user_id is not null;
drop index if exists uniq_student_user;

drop policy if exists "student reads classmates" on students;
drop policy if exists "student reads self and teammates" on students;
create policy "student reads self and teammates" on students
  for select to authenticated
  using (
    user_id = auth.uid()
    or id in (select tm.student_id from team_members tm
               where tm.team_id in (select my_team_ids()))
  );

drop policy if exists "student writes own result" on check_in_results;
create policy "student writes own result" on check_in_results
  for insert to authenticated
  with check (
    is_student()
    and my_check_in(check_in_id)
    and (
      (subject_type = 'student' and student_id in (select s.id from students s where s.user_id = auth.uid()))
      or (subject_type = 'team' and team_id in (select my_team_ids()))
    )
  );

drop policy if exists "student updates own result" on check_in_results;
create policy "student updates own result" on check_in_results
  for update to authenticated
  using (
    is_student()
    and my_check_in(check_in_id)
    and (
      (subject_type = 'student' and student_id in (select s.id from students s where s.user_id = auth.uid()))
      or (subject_type = 'team' and team_id in (select my_team_ids()))
    )
  )
  with check (
    is_student()
    and my_check_in(check_in_id)
    and (
      (subject_type = 'student' and student_id in (select s.id from students s where s.user_id = auth.uid()))
      or (subject_type = 'team' and team_id in (select my_team_ids()))
    )
  );

-- ------------------------------------------------------------------ 2. 0018

drop policy if exists "delete team_resources" on team_resources;
create policy "delete team_resources" on team_resources
  for delete to authenticated using (can_remove_team_resource(team_id));

drop policy if exists "delete resource objects" on storage.objects;
create policy "delete resource objects" on storage.objects
  for delete to authenticated
  using (bucket_id = 'resources' and can_remove_team_resource(resource_team_id(name)));

-- ------------------------------------------------------------------ 3. 0037

create or replace function can_write_rubric(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select owns_course(cid)
      or (lower(coalesce(auth.jwt() ->> 'email', '')) = 'elliewynkoop@college.harvard.edu'
          and can_grade_course(cid));
$$;
grant execute on function can_write_rubric(uuid) to authenticated;

drop policy if exists "tf writes rubric_items" on rubric_items;
create policy "tf writes rubric_items" on rubric_items
  for all to authenticated
  using (exists (select 1 from activities a where a.id = rubric_items.activity_id
                   and can_write_rubric(a.course_id)))
  with check (exists (select 1 from activities a where a.id = rubric_items.activity_id
                   and can_write_rubric(a.course_id)));

drop policy if exists "tf writes activity_questions" on activity_questions;
create policy "tf writes activity_questions" on activity_questions
  for all to authenticated
  using (exists (select 1 from activities a where a.id = activity_questions.activity_id
                   and can_write_rubric(a.course_id)))
  with check (exists (select 1 from activities a where a.id = activity_questions.activity_id
                   and can_write_rubric(a.course_id)));

-- ------------------------------------------------------- 4. garbled dashes

-- UTF-8 punctuation read as Mac Roman: an em dash (bytes E2 80 94) became the
-- three characters U+201A U+00C4 U+00EE. Each function is re-created from its
-- own definition with the punctuation put back, so nothing else about it
-- (owner, grants, settings, triggers using it) changes. Written with chr() so
-- this file stays ASCII. Finds nothing on a clean database.
do $$
declare
  f   record;
  def text;
  bad text := chr(8218) || chr(196);  -- what every garbled E2 80 xx starts with
begin
  for f in
    select p.oid
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and position(bad in p.prosrc) > 0
  loop
    def := pg_get_functiondef(f.oid);
    def := replace(def, bad || chr(238), chr(8212));  -- em dash
    def := replace(def, bad || chr(236), chr(8211));  -- en dash
    def := replace(def, bad || chr(242), chr(8216));  -- left single quote
    def := replace(def, bad || chr(244), chr(8217));  -- right single quote, apostrophe
    def := replace(def, bad || chr(250), chr(8220));  -- left double quote
    def := replace(def, bad || chr(249), chr(8221));  -- right double quote
    def := replace(def, bad || chr(182), chr(8230));  -- ellipsis
    execute def;
  end loop;
end $$;
