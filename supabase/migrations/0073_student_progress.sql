-- Student progress: one page per student showing how they're doing across
-- the class, built from what other buckets already keep.
--
-- Run in Supabase → SQL Editor, after 0072. Safe to re-run.
--
-- What this adds (docs/buckets.md, "Student progress"):
--   - The bucket student_progress. It needs nothing, and it is off for every
--     class until a platform admin switches it on: no class changes when this
--     runs. It has no tables of its own: switching it off loses nothing.
--   - class_work_counts(): for each student and assignment of a class, how
--     many drafts, notes (On-platform work) and questions to the tutor (AI for
--     students) they have. Read as the caller, so row-level security decides:
--     a class's instructor and TFs get the class, a student their own, anyone
--     else nothing.
--
-- supabase/tests/0073_student_progress.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regclass('public.work_drafts') is null
     or to_regclass('public.student_ai_messages') is null then
    raise exception 'Missing On-platform work or AI for students -- run 0071 and 0072 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------- the bucket
insert into buckets (id, requires, on_for_new_classes) values
  ('student_progress', '{}',                     false)
on conflict (id) do nothing;

-- ----------------------------------------------------------------- reading

/** Per student and assignment in a class: drafts, notes and questions to the tutor. */
create or replace function class_work_counts(cid uuid)
returns table (activity_id uuid, student_id uuid, drafts int, notes int, questions int)
language sql stable security invoker set search_path = public as $$
  select x.activity_id, x.student_id,
         (count(*) filter (where x.kind = 'draft'))::int,
         (count(*) filter (where x.kind = 'note'))::int,
         (count(*) filter (where x.kind = 'question'))::int
    from (
      select w.activity_id, w.student_id, 'draft' as kind from work_drafts w
      union all
      select w.activity_id, w.student_id, 'note' from work_notes w
      union all
      select m.activity_id, m.student_id, 'question' from student_ai_messages m where m.role = 'student'
    ) x
    join activities a on a.id = x.activity_id and a.course_id = cid
   group by x.activity_id, x.student_id
   order by x.activity_id, x.student_id;
$$;
revoke all on function class_work_counts(uuid) from public, anon;
grant execute on function class_work_counts(uuid) to authenticated;
