-- Rubric editing becomes a setting on each TF, not an email address.
--
-- Run in Supabase → SQL Editor, after 0065. Safe to re-run.
--
-- 0036 let one TF write rubric criteria and questions, and 0037 moved that
-- rule into can_write_rubric(): the course owner, or the one account whose
-- sign-in address is written into the function, while grading is on for
-- TFs. Nobody could change who that was without editing SQL, and every other
-- class carried a rule about one person on one course.
--
-- What changes:
--   - course_tfs.can_edit_rubric, set for each TF on the TFs screen. Only the
--     instructor can change it: TFs can't write their own row (0007), and the
--     functions that link a TF's account to their row only set user_id.
--   - can_write_rubric() reads it: the owner, or a TF on the class whose row
--     has it on, while the class lets TFs grade. Grading stays a condition, as
--     it was. The rubric and question policies already ask this function
--     (0037), so they need no change, and neither does the app's own check.
--   - Carried over: when the column is first made, the TF rows that the old
--     rule let in (by the row's address, or by the address of the account
--     linked to it) get it on. The address is read from the old function as
--     it stands in this database, so it is not copied into this file. If the
--     old function names no address, nobody gets it and the instructor turns
--     it on for whoever should have it.
--
-- supabase/tests/0066_tf_rubric_permission.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.can_write_rubric(uuid)') is null then
    raise exception 'Missing can_write_rubric -- run 0037 before this file.';
  end if;
  if to_regprocedure('public.can_run_live_course(uuid)') is null then
    raise exception 'Missing can_run_live_course -- run 0065 before this file.';
  end if;
end $$;

-- ------------------------------------------------- the column, carried over
-- Only when the column is first made: a re-run never undoes what an
-- instructor has set since, and by then the old function is gone anyway.
do $$
declare
  def  text;
  addr text;
  n    int;
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'course_tfs'
                and column_name = 'can_edit_rubric') then
    return;
  end if;

  alter table course_tfs add column can_edit_rubric boolean not null default false;

  def  := pg_get_functiondef('public.can_write_rubric(uuid)'::regprocedure);
  addr := lower((regexp_match(def, $re$'([^'\s]+@[^'\s]+)'$re$))[1]);
  if addr is null then
    raise notice 'can_write_rubric names no address, so no TF was given rubric editing. Turn it on for each TF who should have it on the TFs screen.';
    return;
  end if;

  update course_tfs t
     set can_edit_rubric = true
   where lower(t.email) = addr
      or exists (select 1 from auth.users u where u.id = t.user_id and lower(u.email) = addr);
  get diagnostics n = row_count;
  raise notice 'Rubric editing carried over to % TF row(s).', n;
end $$;

-- ------------------------------------------------------------- the check
/** May the caller write this course's rubric criteria and questions? */
create or replace function can_write_rubric(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select owns_course(cid)
      or (can_grade_course(cid)
          and exists (select 1 from course_tfs t
                       where t.course_id = cid
                         and t.user_id = auth.uid()
                         and t.can_edit_rubric));
$$;

grant execute on function can_write_rubric(uuid) to authenticated;
