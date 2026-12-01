-- Projects: a category can take a measurement (0062).
--
-- Run in Supabase → SQL Editor, after 0059. Safe to re-run.
--
-- Some of a project fair is a number: how long the machine ran, how far the
-- car went. The rubric still scores it 1–5 ("18–19.9 seconds is a 4"), but
-- the grader also needs somewhere to put the number itself. Until now that
-- went in the reason, as "18.4s", where nothing could read it back.
--
-- What changes:
--   - project_categories.kind: 'scale', as every category has been, or
--     'measured'. A measured category is still scored 1–5; its grader also
--     types in a number.
--   - project_categories.unit: what that number is in ("seconds"). The
--     instructor sets it with the rubric, so a grader only types the number.
--   - project_scores.value: the number a grader typed. Null until they do.
--   - A measured category's number stands in for its reason. Marking a
--     grading done needs, in every category, a score and a reason — or, in a
--     measured one, a score and either. A run that never finished has no
--     number, and the reason says so instead.
--   - While a grading is done, the same holds: a measured category's number
--     can't be cleared unless it has a reason, and vice versa.
--   - Turning a measured category back into a scale makes its reason needed
--     again, so a done grading that scored it with only a number goes back to
--     in progress, as one does when a category is added.
--   - Nothing else: existing categories are scales, existing scores have no
--     number, and every done grading stays done.
--
-- The app writes kind, unit and value only for a rubric with a measured
-- category in it, so the build that knows about them still works on a
-- database without this file — until someone makes a category measured,
-- when it says to run this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regclass('public.project_scores') is null
     or to_regprocedure('public.guard_project_grading()') is null
     or to_regprocedure('public.guard_project_score()') is null then
    raise exception 'Missing the project tables -- run 0059 before this file.';
  end if;
end $$;

-- ---------------------------------------------------------------- columns
alter table project_categories
  add column if not exists kind text not null default 'scale'
    check (kind in ('scale', 'measured')),
  add column if not exists unit text not null default ''
    check (length(unit) <= 40);

-- numeric, not float: 18.4 comes back as 18.4. The bounds also keep out NaN
-- and infinity, which numeric otherwise accepts and no spreadsheet does.
alter table project_scores
  add column if not exists value numeric
    check (value is null or (value > -1e12 and value < 1e12));

-- ----------------------------------------------------------------- guards
-- Both are 0059's, with "a reason" now "a reason, or a measured category's
-- number". Everything else in them is as it was.

create or replace function guard_project_grading() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p      projects;
  set_id uuid;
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
    if exists (
      select 1 from project_categories c
       where c.project_id = new.project_id
         and not exists (
           select 1 from project_scores x
            where x.project_id = new.project_id and x.team_id = new.team_id
              and x.slot = new.slot and x.category_id = c.id
              and x.score is not null
              and (btrim(x.reason) <> '' or (c.kind = 'measured' and x.value is not null))))
    then
      raise exception 'Give every category a score and say why (a measured one can have its number instead) before marking it done';
    end if;
  end if;

  new.updated_by := coalesce(auth.uid(), new.updated_by);
  new.updated_at := now();
  return new;
end $$;

create or replace function guard_project_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  done     timestamptz;
  measured boolean;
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
    select c.kind = 'measured' into measured from project_categories c where c.id = new.category_id;
    if new.score is null
       or (btrim(new.reason) = '' and not (coalesce(measured, false) and new.value is not null)) then
      raise exception 'This grading is marked done, so every category needs a score and a reason (or, measured, its number)';
    end if;
  end if;

  new.updated_at := now();
  return new;
end $$;

-- A measured category turned back into a scale needs its reason again: every
-- done grading that scored it with only a number goes back to in progress.
create or replace function project_category_kind_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'measured' or old.kind is not distinct from new.kind then
    return null;
  end if;
  -- Wait for anyone marking one of these done right now, as a new category
  -- does (0059): whichever is second sees the first, so a done can't slip in
  -- with a reason this category no longer lets it go without.
  perform 1 from project_gradings where project_id = new.project_id for update;
  update project_gradings g set done_at = null
   where g.project_id = new.project_id
     and g.done_at is not null
     and not exists (
       select 1 from project_scores x
        where x.project_id = g.project_id and x.team_id = g.team_id and x.slot = g.slot
          and x.category_id = new.id
          and x.score is not null and btrim(x.reason) <> '');
  return null;
end $$;

drop trigger if exists trg_project_category_kind_changed on project_categories;
create trigger trg_project_category_kind_changed
  after update of kind on project_categories
  for each row execute function project_category_kind_changed();

revoke all on function project_category_kind_changed() from public, anon, authenticated;
