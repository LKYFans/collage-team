-- Projects: a rubric a panel of judges can grade by (MG486 Demo Day).
--
-- Run in Supabase → SQL Editor, after 0063. Safe to re-run.
--
-- Until now every category was a 1–5 score with a reason (0059), some with a
-- number too (0062), all counting the same. MG486's syllabus grades its board
-- rehearsal and Demo Day differently:
--   - five criteria, each 20% (framework application; grounding and
--     provenance; honesty under uncertainty; robustness under questioning;
--     design rationale and ethics);
--   - six requirements a team either meets or doesn't (own evidence, a claim
--     registered early, a record of the process, unseen test questions,
--     individual defence, rejected alternatives);
--   - one rule that ties them: "One fabricated or misattributed citation caps
--     the grounding criterion at Pass";
--   - and judges who need somewhere to write freehand — which member answered
--     which question, the live news item, the audit's flags — that is not a
--     score and that students may never see.
--
-- What changes:
--   - project_categories.kind gains 'check' (met / not met, with a reason
--     when not met) and 'note' (free text only; nothing required, no score).
--   - project_categories.guidance: what the judges should look for, shown on
--     the grading sheet under the category's name.
--   - project_categories.weight: the category's share of the mark, in
--     percent. Null: an equal share. Only scored kinds (scale, measured)
--     count toward the total.
--   - project_categories.staff_only: never shown to students, even once the
--     results are released — the category, its scores and its notes. The
--     rubric policy and project_results() both leave it out.
--   - project_categories.caps_category / cap_score, on a check: while a grader
--     says it is NOT met, their score for that (scored) category can be at
--     most cap_score. Kept by the database at "done", and while done.
--   - project_scores.met: a check's verdict. Null until given.
--   - Marking a grading done needs, per category: a scale, a score and a
--     reason; a measured one, a score and a reason or its number (0062); a
--     check, a verdict, and a reason when it isn't met; a note, nothing. And
--     no score above a cap that applies. The message names the category.
--   - A category added, or one whose kind or cap changes, reopens only the
--     done gradings it leaves incomplete. Adding a note leaves them done.
--   - Nothing else: existing categories are equal-weight scales or measured,
--     visible to students as before, and every done grading stays done.
--
-- The app writes the new columns only for a rubric that uses one of them, so
-- a rubric of plain scales saves on a database without this file just as
-- before; using a check, a note, a weight, guidance or staff-only there says
-- to run it.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.project_results(uuid)') is null
     or to_regprocedure('public.project_category_kind_changed()') is null then
    raise exception 'Missing project release -- run 0062 and 0063 before this file.';
  end if;
end $$;

-- ---------------------------------------------------------------- columns
alter table project_categories drop constraint if exists project_categories_kind_check;
alter table project_categories
  add constraint project_categories_kind_check check (kind in ('scale', 'measured', 'check', 'note'));

alter table project_categories
  add column if not exists guidance text not null default ''
    check (length(guidance) <= 2000),
  add column if not exists weight numeric
    check (weight is null or (weight >= 0 and weight <= 100)),
  add column if not exists staff_only boolean not null default false,
  add column if not exists caps_category uuid,
  add column if not exists cap_score int
    check (cap_score is null or cap_score between 1 and 4);

-- A cap is a check's, it points at a category of the same project, and never
-- at itself. Deleting the capped category takes the cap with it, not the check.
do $$ begin
  alter table project_categories
    add constraint project_categories_cap_target
      foreign key (caps_category, project_id) references project_categories (id, project_id)
      on delete set null (caps_category);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table project_categories
    add constraint project_categories_cap_on_check
      check ((kind = 'check' or caps_category is null) and caps_category is distinct from id);
exception when duplicate_object then null; end $$;

alter table project_scores add column if not exists met boolean;

-- ------------------------------------------------------ what "done" needs
/**
 * Why this grading can't be marked done, worded for the grader — or null when
 * it can. One place for the rule, so marking done and the reopen triggers
 * can't disagree. Reads the rows as they are in the table.
 */
create or replace function project_grading_problem(pid uuid, tid uuid, s int) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
begin
  select c.name, c.kind into r
    from project_categories c
   where c.project_id = pid
     and c.kind <> 'note'
     and not exists (
       select 1 from project_scores x
        where x.project_id = pid and x.team_id = tid and x.slot = s and x.category_id = c.id
          and case c.kind
                when 'check' then x.met is not null and (x.met or btrim(x.reason) <> '')
                when 'measured' then x.score is not null and (btrim(x.reason) <> '' or x.value is not null)
                else x.score is not null and btrim(x.reason) <> ''
              end)
   order by c.position, c.id
   limit 1;
  if found then
    -- 0059's and 0062's wording, with the category that is short named.
    return case r.kind
      when 'check' then format('Say whether every requirement is met, and why if it isn''t, before marking it done — "%s" isn''t finished', r.name)
      when 'measured' then format('Give every category a score and say why (a measured one can have its number instead) before marking it done — "%s" isn''t finished', r.name)
      else format('Give every category a score and say why before marking it done — "%s" isn''t finished', r.name)
    end;
  end if;

  select t.name as target, c.name as rule, c.cap_score into r
    from project_categories c
    join project_categories t on t.id = c.caps_category and t.kind in ('scale', 'measured')
    join project_scores xc on xc.project_id = pid and xc.team_id = tid and xc.slot = s and xc.category_id = c.id
    join project_scores xt on xt.project_id = pid and xt.team_id = tid and xt.slot = s and xt.category_id = t.id
   where c.project_id = pid and c.kind = 'check' and c.cap_score is not null
     and xc.met is false and xt.score > c.cap_score
   order by t.position, t.id
   limit 1;
  if found then
    return format('"%s" can be at most %s while "%s" isn''t met — lower it before marking it done',
                  r.target, r.cap_score, r.rule);
  end if;
  return null;
end $$;

-- ----------------------------------------------------------------- guards
-- Both are 0062's, with "every category has a score and a reason" now
-- project_grading_problem(). Everything else in them is as it was.

create or replace function guard_project_grading() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p       projects;
  set_id  uuid;
  problem text;
begin
  if tg_op = 'UPDATE' and (new.project_id, new.team_id, new.slot)
                          is distinct from (old.project_id, old.team_id, old.slot) then
    raise exception 'A grading can''t move to another team or slot';
  end if;

  select * into p from projects where id = new.project_id;
  -- Before anything else, so the messages below are only ever read by staff
  -- (or the SQL editor, which has no signed-in user and no RLS either).
  if p.id is null or (auth.uid() is not null and not can_grade_course(p.course_id)) then
    raise exception 'You can''t grade this project';
  end if;
  select t.team_set_id into set_id
    from teams t join team_sets s on s.id = t.team_set_id
   where t.id = new.team_id and s.course_id = p.course_id;
  if set_id is null then
    raise exception 'That team isn''t on this project''s course';
  end if;
  if p.team_set_id is null then
    -- The first grade fixes which teams this project grades — the class's
    -- current ones, not whatever set a screen that loaded earlier was showing.
    if set_id is distinct from project_current_set(p.course_id) then
      raise exception 'That team isn''t one of the class''s current teams. Reload and try again.';
    end if;
    update projects set team_set_id = set_id where id = p.id;
  elsif p.team_set_id <> set_id then
    raise exception 'That team isn''t one of the teams this project grades';
  end if;

  new.grader_name := btrim(new.grader_name);

  if new.done_at is not null then
    if tg_op = 'UPDATE' and old.done_at is not null then
      -- Still done: keep when it was first marked.
      new.done_at := old.done_at;
    else
      new.done_at := now();
    end if;
    if new.grader_name = '' then
      raise exception 'Say who is grading before marking it done';
    end if;
    problem := project_grading_problem(new.project_id, new.team_id, new.slot);
    if problem is not null then
      raise exception '%', problem;
    end if;
  end if;

  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;

create or replace function guard_project_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  done timestamptz;
  c    project_categories;
  r    record;
begin
  if tg_op = 'DELETE' then
    -- A cascade — the grading, category, team or project going — takes its
    -- scores with it whatever state they were in.
    if pg_trigger_depth() > 1 then
      return old;
    end if;
    select g.done_at into done from project_gradings g
     where g.project_id = old.project_id and g.team_id = old.team_id and g.slot = old.slot;
    if done is not null then
      raise exception 'This grading is marked done — reopen it to clear a score';
    end if;
    return old;
  end if;

  if auth.uid() is not null and not can_grade_course(project_course(new.project_id)) then
    raise exception 'You can''t grade this project';
  end if;
  if tg_op = 'UPDATE' and (new.project_id, new.team_id, new.slot, new.category_id)
                          is distinct from (old.project_id, old.team_id, old.slot, old.category_id) then
    raise exception 'A score can''t move to another grading or category';
  end if;

  -- The first score is what opens a grading: one write, not two.
  insert into project_gradings (project_id, team_id, slot)
  values (new.project_id, new.team_id, new.slot)
  on conflict do nothing;

  select g.done_at into done from project_gradings g
   where g.project_id = new.project_id and g.team_id = new.team_id and g.slot = new.slot;
  if done is not null then
    -- This row, as it is about to be: what its category needs.
    select * into c from project_categories where id = new.category_id;
    if c.kind = 'check' then
      if new.met is null or (not new.met and btrim(new.reason) = '') then
        raise exception 'This grading is marked done, so "%" needs a verdict — and a reason, if it isn''t met', c.name;
      end if;
    elsif c.kind = 'measured' then
      if new.score is null or (btrim(new.reason) = '' and new.value is null) then
        raise exception 'This grading is marked done, so "%" needs a score and a reason (or its number)', c.name;
      end if;
    elsif c.kind = 'scale' then
      if new.score is null or btrim(new.reason) = '' then
        raise exception 'This grading is marked done, so "%" needs a score and a reason', c.name;
      end if;
    end if;

    -- And the caps this row is either side of: a requirement turned to "not
    -- met" over a score above its cap, or a score raised past a cap in force.
    if c.kind = 'check' and new.met is false and c.cap_score is not null then
      select t.name, x.score into r
        from project_categories t
        join project_scores x on x.project_id = new.project_id and x.team_id = new.team_id
                             and x.slot = new.slot and x.category_id = t.id
       where t.id = c.caps_category and t.kind in ('scale', 'measured') and x.score > c.cap_score;
      if found then
        raise exception 'This grading is marked done: "%" can be at most % while "%" isn''t met — reopen it to change both',
          r.name, c.cap_score, c.name;
      end if;
    elsif c.kind in ('scale', 'measured') and new.score is not null then
      select q.name, q.cap_score into r
        from project_categories q
        join project_scores x on x.project_id = new.project_id and x.team_id = new.team_id
                             and x.slot = new.slot and x.category_id = q.id
       where q.project_id = new.project_id and q.kind = 'check' and q.caps_category = c.id
         and q.cap_score is not null and x.met is false and new.score > q.cap_score
       order by q.cap_score
       limit 1;
      if found then
        raise exception 'This grading is marked done: "%" can be at most % while "%" isn''t met', c.name, r.cap_score, r.name;
      end if;
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

-- A category added reopens only the done gradings it leaves incomplete: a
-- scored one or a check reopens them all (nobody has given it anything yet),
-- a note none. Same lock as 0059's, for the same race.
create or replace function project_category_added() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from project_gradings where project_id = new.project_id for update;
  update project_gradings g set done_at = null
   where g.project_id = new.project_id
     and g.done_at is not null
     and project_grading_problem(g.project_id, g.team_id, g.slot) is not null;
  return null;
end $$;

-- 0062's trigger for a measured category turned back into a scale, now for
-- any change that can make a done grading incomplete: the kind (a note made a
-- check needs a verdict), or a cap (a score above a new cap).
create or replace function project_category_kind_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.kind, old.caps_category, old.cap_score) is not distinct from (new.kind, new.caps_category, new.cap_score) then
    return null;
  end if;
  perform 1 from project_gradings where project_id = new.project_id for update;
  update project_gradings g set done_at = null
   where g.project_id = new.project_id
     and g.done_at is not null
     and project_grading_problem(g.project_id, g.team_id, g.slot) is not null;
  return null;
end $$;

drop trigger if exists trg_project_category_kind_changed on project_categories;
create trigger trg_project_category_kind_changed
  after update of kind, caps_category, cap_score on project_categories
  for each row execute function project_category_kind_changed();

revoke all on function project_grading_problem(uuid, uuid, int), project_category_added(),
  project_category_kind_changed() from public, anon, authenticated;

-- -------------------------------------------------- what students never see
-- 0063's rubric policy, minus staff-only categories.
drop policy if exists "students read project_categories" on project_categories;
create policy "students read project_categories" on project_categories
  for select to authenticated
  using (
    not staff_only
    and exists (
      select 1 from projects p
       where p.id = project_categories.project_id
         and p.released_at is not null
         and p.course_id in (select my_course_ids())));

/**
 * 0063's results, minus staff-only categories, plus a check's verdict:
 *
 *   { released: true, released_at, team: {id, name}, graders: n,
 *     scores: [{grader, category_id, score, value, met, reason}, …] }
 *
 * Everything else as 0063 has it: nothing until released, only the caller's
 * own team, only done gradings, graders numbered and never named.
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
                 'met', x.met,
                 'reason', x.reason)
               order by d.n, c.position, c.id)
          from done d
          join project_scores x on x.project_id = pid and x.team_id = tid and x.slot = d.slot
          join project_categories c on c.id = x.category_id
         where not c.staff_only), '[]'::jsonb)));
end $$;

revoke all on function project_results(uuid) from public, anon, authenticated;
grant execute on function project_results(uuid) to authenticated;
