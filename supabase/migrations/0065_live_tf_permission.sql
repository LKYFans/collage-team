-- Live questions gets its own TF permission.
--
-- Run in Supabase → SQL Editor, after 0064. Safe to re-run.
--
-- Until now a TF could run a live questions session (start team mode, close
-- it, add a late student to a team, release the answers) only through the
-- check-in switch, which belongs to Live discussion grading. So a class that
-- wanted TFs to run live questions had to hand them check-ins too, and a class
-- with no check-ins had no way to let a TF run a session at all.
--
-- What changes:
--   - courses.tf_can_run_live, a switch of its own on the TFs screen. It
--     starts as whatever each class's check-in switch is now, so nobody gains
--     or loses anything today. After that the two move separately.
--   - can_run_live_course(cid): the owner, or a TF on a class with the switch
--     on. The four session functions ask it instead of the check-in one.
--   - A TF who runs live questions can read who was marked absent in a live
--     session (the roll call shows on the live page). Absences are attendance,
--     part of the basics; they were readable only with the check-in switch.
--
-- What doesn't change: making a session visible and editing questions stay
-- with the instructor, scoring stays with the grading switch, and the check-in
-- switch keeps everything else it covers (posting check-ins, the live week, the
-- check-in sheet). A TF still can't set either switch on their own class: the
-- guard on courses (0010) lets a TF change only live_week.
--
-- supabase/tests/0065_live_tf_permission.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.release_live_individual(uuid)') is null then
    raise exception 'Missing release_live_individual -- run 0053 before this file.';
  end if;
  if to_regprocedure('public.team_recorded_work(uuid[])') is null then
    raise exception 'Missing team_recorded_work -- run 0064 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------- the column
-- Copied from the check-in switch only when the column is first made, so a
-- re-run never undoes what an instructor has set since.
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'courses'
                    and column_name = 'tf_can_run_live') then
    alter table courses add column tf_can_run_live boolean not null default false;
    update courses set tf_can_run_live = tf_can_checkin;
  end if;
end $$;

-- ------------------------------------------------------------- the helper
/** May the caller run live questions on this course — as its owner, or as a TF allowed to? */
create or replace function can_run_live_course(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from courses c where c.id = cid and c.owner_id = auth.uid())
      or exists (
        select 1 from course_tfs t
          join courses c on c.id = t.course_id
         where t.course_id = cid and t.user_id = auth.uid() and c.tf_can_run_live);
$$;

revoke execute on function can_run_live_course(uuid) from public, anon;
grant execute on function can_run_live_course(uuid) to authenticated;

-- ------------------------------------------------------ the four functions
-- Each is re-made from its current definition with only the permission check
-- and its message changed, so whatever later migrations changed in them stays.
-- A function that no longer checks the check-in permission the way 0047-0054
-- wrote it stops the migration rather than being left half-done.
do $$
declare
  fn  text;
  def text;
begin
  foreach fn in array array[
    'start_live_team(uuid)',
    'close_live(uuid)',
    'add_live_member(uuid,uuid,uuid)',
    'release_live_individual(uuid)'
  ] loop
    def := pg_get_functiondef(fn::regprocedure);
    if position('can_run_live_course(' in def) > 0 then
      continue;  -- already done
    end if;
    if position('can_run_checkins_course(activity_course(aid))' in def) = 0
       or position('a TF who runs check-ins' in def) = 0 then
      raise exception '% doesn''t check the check-in permission as expected; stopping', fn;
    end if;
    def := replace(def, 'can_run_checkins_course(activity_course(aid))', 'can_run_live_course(activity_course(aid))');
    def := replace(def, 'a TF who runs check-ins', 'a TF who runs live questions');
    execute def;
  end loop;
end $$;

-- ------------------------------------------------------------- attendance
-- Read only, and only for live sessions: the roll is taken by each team's
-- leader (set_live_absences), and the check-in sheet's absences stay with the
-- check-in switch.
drop policy if exists "live staff read tutorial_absences" on tutorial_absences;
create policy "live staff read tutorial_absences" on tutorial_absences
  for select to authenticated
  using (live_phase(activity_id) is not null
         and can_run_live_course(activity_course(activity_id)));
