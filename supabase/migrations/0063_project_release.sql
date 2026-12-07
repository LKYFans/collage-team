-- Projects: students see their team's results once the instructor releases them.
--
-- Run in Supabase → SQL Editor, after 0062. Safe to re-run.
--
-- Until now a project was staff-only (0059): students read none of it. They
-- get a Projects tab now. On it they see that each project on their course
-- exists, and nothing more until the instructor releases it. Then they see
-- its rubric and how their own team did: its score in each category and the
-- reason every grader gave for it.
--
-- What changes:
--   - projects.released_at: when the instructor let students see the results.
--     Null: not yet. Set through the ordinary project update, so only the
--     owner can set it (guard_project, 0059). Clearing it hides them again.
--   - A student on the course reads its projects, and a project's categories
--     (the rubric) only once it's released: hiding the results hides the
--     rubric again. Never the gradings or the scores: those tables keep
--     0059's staff-only reads.
--   - project_results(pid) is the only way a student reads a grade. It hands
--     back nothing until the project is released, and then only the caller's
--     own team, only gradings marked done, and never who graded: graders are
--     numbered 1, 2, … in slot order, and their names stay with the staff.
--
-- The team a student is judged with is the one they were on in the team set
-- the project graded (0059 fixes that at the first grade) — or, before
-- anything was graded, the class's current set, where nothing is done yet.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.project_category_kind_changed()') is null then
    raise exception 'Missing project measurements -- run 0062 before this file.';
  end if;
  if to_regprocedure('public.my_course_ids()') is null then
    raise exception 'Missing my_course_ids -- run 0006 before this file.';
  end if;
end $$;

-- ---------------------------------------------------------------- column
alter table projects add column if not exists released_at timestamptz;

-- ------------------------------------------------------------- the reads
-- Additive: Postgres ORs these with 0059's staff policies.

drop policy if exists "students read projects" on projects;
create policy "students read projects" on projects
  for select to authenticated
  using (course_id in (select my_course_ids()));

-- The rubric only once the results are out. Before that a student sees the
-- project's title on their list and nothing of how it's graded. (Re-running
-- this file over its first version, which showed the rubric from the start,
-- replaces that policy with this one.)
drop policy if exists "students read project_categories" on project_categories;
create policy "students read project_categories" on project_categories
  for select to authenticated
  using (exists (
    select 1 from projects p
     where p.id = project_categories.project_id
       and p.released_at is not null
       and p.course_id in (select my_course_ids())));

-- ----------------------------------------------------------- the results
/**
 * The caller's team's results on this project, once it is released.
 *
 *   { released: false }
 *   { released: true, released_at, team: null }       -- not on a graded team
 *   { released: true, released_at, team: {id, name},
 *     graders: n,                                      -- done gradings
 *     scores: [{grader, category_id, score, value, reason}, …] }
 *
 * Only gradings marked done, as the staff's own averages count only those:
 * a grading still in progress is somebody standing at the table, not a
 * result. `grader` numbers them 1…n in slot order, so a skipped slot leaves
 * no gap and nobody's name goes out.
 */
create or replace function project_results(pid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p      projects;
  sid    uuid;
  set_id uuid;
  tid    uuid;
  tname  text;
begin
  select * into p from projects where id = pid;
  -- One message for missing and not yours: a stranger learns nothing.
  if p.id is null or not exists (select 1 from my_course_ids() c where c = p.course_id) then
    raise exception 'That project isn''t available';
  end if;
  if p.released_at is null then
    return jsonb_build_object('released', false);
  end if;

  select s.id into sid from students s
   where s.course_id = p.course_id and s.user_id = auth.uid();
  set_id := coalesce(p.team_set_id, project_current_set(p.course_id));
  select t.id, t.name into tid, tname
    from team_members tm
    join teams t on t.id = tm.team_id
   where tm.student_id = sid and t.team_set_id = set_id
   order by t.position, t.id
   limit 1;
  if tid is null then
    return jsonb_build_object('released', true, 'released_at', p.released_at, 'team', null);
  end if;

  return (
    with done as (
      select g.slot, row_number() over (order by g.slot) as n
        from project_gradings g
       where g.project_id = pid and g.team_id = tid and g.done_at is not null)
    select jsonb_build_object(
      'released', true,
      'released_at', p.released_at,
      'team', jsonb_build_object('id', tid, 'name', tname),
      'graders', (select count(*) from done),
      'scores', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'grader', d.n,
                 'category_id', x.category_id,
                 'score', x.score,
                 'value', x.value,
                 'reason', x.reason)
               order by d.n, c.position, c.id)
          from done d
          join project_scores x on x.project_id = pid and x.team_id = tid and x.slot = d.slot
          join project_categories c on c.id = x.category_id), '[]'::jsonb)));
end $$;

revoke all on function project_results(uuid) from public, anon, authenticated;
grant execute on function project_results(uuid) to authenticated;
