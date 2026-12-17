-- Class rules: how a bucket works for one class.
--
-- Run in Supabase → SQL Editor, after 0067. Safe to re-run.
--
-- AP 50's own way of working (its activity kinds, "a week is worth 30", its
-- check-in sheet, ...) was written into the general code, so every class got
-- it. From here each piece is a class rule, switched on per class, and a class
-- without it gets the standard behaviour. docs/ap50-rules.md lists them.
--
-- What this adds:
--   - class_rules: the rule ids, which set each belongs to (ap50 or common)
--     and which bucket it changes. src/classRules/registry.ts lists the same;
--     src/classRules/registry.test.ts checks.
--   - course_rules: one row per class and rule, on or off. A missing row is
--     off: a class made from now on works the standard way until a rule is
--     switched on for it.
--   - course_rule_on(class, rule), and set_course_rule(class, rule, on) for
--     platform admins, logged in class_changes like the bucket switches.
--   - The standard kind of activity, 'assignment', for which the instructor
--     picks who hands in: activities.scope (each student, each team, or both).
--     AP 50's kinds keep the scope their kind implies; scope stays empty there.
--   - The class's own names for the two check-in scores
--     (courses.checkin_scores), used where AP 50's check-in sheet is off.
--   - Hand-ins close at the deadline only where that rule is on:
--     hand_in_open() asks it. Elsewhere work can be handed in late, and is
--     marked Late.
--
-- Every class that exists when this first runs gets every rule, on, so AP 50
-- works exactly as before.
--
-- supabase/tests/0068_class_rules.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.set_course_bucket(uuid, text, boolean)') is null then
    raise exception 'Missing set_course_bucket -- run 0067 before this file.';
  end if;
  if to_regprocedure('public.hand_in_open(uuid, uuid)') is null then
    raise exception 'Missing hand_in_open -- run 0044 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------- the rules
create table if not exists class_rules (
  id        text primary key check (id ~ '^[a-z0-9]+\.[a-z0-9_]+$'),
  rule_set  text not null check (rule_set in ('ap50', 'common')),
  bucket_id text not null references buckets(id)
);
insert into class_rules (id, rule_set, bucket_id) values
  ('ap50.activity_kinds',      'ap50',   'assignments'),
  ('ap50.amplify_elsewhere',   'ap50',   'assignments'),
  ('ap50.combo_rubric',        'ap50',   'assignments'),
  ('ap50.combo_one_pdf',       'ap50',   'assignments'),
  ('ap50.week_worth_30',       'ap50',   'assignments'),
  ('ap50.earlier_weeks_late',  'ap50',   'assignments'),
  ('ap50.checkin_sheet',       'ap50',   'live_discussion'),
  ('common.handins_close',     'common', 'assignments')
on conflict (id) do nothing;

alter table class_rules enable row level security;
drop policy if exists "anyone signed in reads class rules" on class_rules;
create policy "anyone signed in reads class rules" on class_rules
  for select to authenticated using (true);

do $$
begin
  if to_regclass('public.course_rules') is not null then return; end if;

  create table course_rules (
    course_id  uuid not null references courses(id) on delete cascade,
    rule_id    text not null references class_rules(id),
    enabled    boolean not null default true,
    updated_at timestamptz not null default now(),
    updated_by uuid references auth.users(id) on delete set null,
    primary key (course_id, rule_id)
  );

  -- First run only: every class today works the AP 50 way, so it gets every
  -- rule, on. Named, so a re-run after a new rule exists turns nothing on.
  insert into course_rules (course_id, rule_id, enabled)
  select c.id, r, true
    from courses c,
         unnest(array['ap50.activity_kinds', 'ap50.amplify_elsewhere', 'ap50.combo_rubric',
                      'ap50.combo_one_pdf', 'ap50.week_worth_30', 'ap50.earlier_weeks_late',
                      'ap50.checkin_sheet', 'common.handins_close']) r;
end $$;

alter table course_rules enable row level security;
drop policy if exists "class reads its rules" on course_rules;
create policy "class reads its rules" on course_rules
  for select to authenticated using (is_course_member(course_id) or is_platform_admin());

create or replace function course_rule_on(cid uuid, rid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from course_rules
                  where course_id = cid and rule_id = rid and enabled);
$$;
revoke all on function course_rule_on(uuid, text) from public, anon;
grant execute on function course_rule_on(uuid, text) to authenticated;

create or replace function set_course_rule(cid uuid, rid text, turn_on boolean)
returns boolean
language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can switch class rules.' using errcode = '42501';
  end if;
  if not exists (select 1 from courses where id = cid) then
    raise exception 'No such class.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from class_rules where id = rid) then
    raise exception 'No class rule called %.', rid using errcode = 'P0002';
  end if;
  if turn_on is null then
    raise exception 'Say on or off.' using errcode = '22004';
  end if;

  select enabled into was from course_rules where course_id = cid and rule_id = rid;
  if was is not distinct from turn_on then return turn_on; end if;

  insert into course_rules (course_id, rule_id, enabled, updated_at, updated_by)
  values (cid, rid, turn_on, now(), auth.uid())
  on conflict (course_id, rule_id)
  do update set enabled = excluded.enabled, updated_at = excluded.updated_at,
                updated_by = excluded.updated_by;

  insert into class_changes (course_id, kind, item_id, enabled, changed_by)
  values (cid, 'rule', rid, turn_on, auth.uid());
  return turn_on;
end $$;
revoke all on function set_course_rule(uuid, text, boolean) from public, anon;
grant execute on function set_course_rule(uuid, text, boolean) to authenticated;

-- ------------------------------------------- the standard kind of activity
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.activities'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ~* '\mtype\M'
       and pg_get_constraintdef(oid) ilike '%''challenge''%'
       and pg_get_constraintdef(oid) ilike '%''amplify''%'
  loop
    execute format('alter table public.activities drop constraint %I', c.conname);
  end loop;
end $$;
alter table activities
  add constraint activities_type_check
  check (type in ('assignment', 'challenge', 'combo', 'skills', 'amplify', 'live', 'teameval'));

-- Who hands in: each student, each team, or both. Only the standard kind
-- stores it; AP 50's kinds, live questions and team evaluations imply theirs.
alter table activities add column if not exists scope text
  check (scope in ('indiv', 'team', 'both'));

-- ------------------------------------------- the class's check-in scores
-- Two names, for the two scores each presenter gets on the check-in sheet.
-- Empty is "Score 1" and "Score 2". Read only where AP 50's sheet is off.
alter table courses add column if not exists checkin_scores text[]
  check (checkin_scores is null or array_length(checkin_scores, 1) = 2);

-- ------------------------------------------------------ hand-in deadlines
-- Closed after the due time only where the class has the rule. Elsewhere it
-- stays open, and the app marks work after the due time Late.
create or replace function hand_in_open(ciid uuid, sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select not course_rule_on(a.course_id, 'common.handins_close')
        or coalesce(a.due_at, a.individual_due_at) is null
        or now() <= coalesce(a.due_at, a.individual_due_at)
        or exists (
          select 1 from hand_in_reopens o
           where o.activity_id = a.id and o.student_id = sid)
      from check_ins ci
      join activities a on a.id = ci.activity_id
     where ci.id = ciid), true);
$$;
grant execute on function hand_in_open(uuid, uuid) to authenticated;
