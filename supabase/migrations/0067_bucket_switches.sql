-- Bucket switches: which pieces of the platform each class has.
--
-- Run in Supabase → SQL Editor, after 0066. Safe to re-run.
--
-- A bucket is one piece of functionality (Teams, Live questions, Project
-- grading, ...), defined in docs/buckets.md. Until now every class had every
-- bucket. From here each class has a switch per bucket, and the apps show only
-- the buckets a class has.
--
-- What this adds:
--   - buckets: the bucket ids and what each one needs. src/buckets/registry.ts
--     must list the same ids and needs; src/buckets/registry.test.ts checks.
--   - course_buckets: one row per class and bucket, on or off. A missing row is
--     off, so a bucket added later never appears in a running class by itself.
--   - class_changes: who switched what, and when.
--   - platform_admins: the people who switch buckets. Added by hand for now
--     (insert into platform_admins (user_id) values ('...')); the admin page
--     comes later.
--   - bucket_on(class, bucket): on, and everything it needs is on.
--   - set_course_bucket(class, bucket, on): the only way to switch. Platform
--     admins only; every change is written to class_changes.
--   - recorded_under('activities' | 'students', ids): every row a delete
--     would take with it, table by table, for the warning before it. Some of
--     it can belong to a bucket that is off and on no screen.
--
-- Switching off deletes nothing. It hides screens; the rows, files, grades and
-- settings stay where they are, and switching back on shows them as they were.
--
-- Every class that exists when this first runs gets every bucket that exists
-- today, on, so nobody sees a change. A class made afterwards gets the buckets
-- marked on_for_new_classes (today, all of them) until the admin page decides.
--
-- Admins get no blanket access to student work: these tables hold switches,
-- not submissions or grades.
--
-- supabase/tests/0067_bucket_switches.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'course_tfs'
                    and column_name = 'can_edit_rubric') then
    raise exception 'Missing course_tfs.can_edit_rubric -- run 0066 before this file.';
  end if;
end $$;

-- ---------------------------------------------------------------- buckets
create table if not exists buckets (
  id                 text primary key check (id ~ '^[a-z_]+$'),
  requires           text[] not null default '{}',
  on_for_new_classes boolean not null default false
);

-- The eight buckets that exist today. A later migration adds a new bucket
-- with on_for_new_classes false, so it reaches no class until it is switched
-- on. "do nothing" so a re-run never undoes such a change.
insert into buckets (id, requires, on_for_new_classes) values
  ('assignments',     '{}',                      true),
  ('teams',           '{}',                      true),
  ('live_discussion', '{teams,assignments}',     true),
  ('live_questions',  '{}',                      true),
  ('projects',        '{teams}',                 true),
  ('peer_eval',       '{teams}',                 true),
  ('team_files',      '{teams}',                 true),
  ('instructor_ai',   '{}',                      true)
on conflict (id) do nothing;

alter table buckets enable row level security;
drop policy if exists "anyone signed in reads buckets" on buckets;
create policy "anyone signed in reads buckets" on buckets
  for select to authenticated using (true);

-- -------------------------------------------------------- platform admins
create table if not exists platform_admins (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table platform_admins enable row level security;
-- An admin can see that they are one; nobody writes from the app yet.
drop policy if exists "admins read themselves" on platform_admins;
create policy "admins read themselves" on platform_admins
  for select to authenticated using (user_id = auth.uid());

create or replace function is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;
revoke all on function is_platform_admin() from public, anon;
grant execute on function is_platform_admin() to authenticated;

-- ------------------------------------------------------- the class's rows
do $$
begin
  if to_regclass('public.course_buckets') is not null then return; end if;

  create table course_buckets (
    course_id  uuid not null references courses(id) on delete cascade,
    bucket_id  text not null references buckets(id),
    enabled    boolean not null default true,
    updated_at timestamptz not null default now(),
    updated_by uuid references auth.users(id) on delete set null,
    primary key (course_id, bucket_id)
  );

  -- First run only: every class today has every bucket today. Named, not
  -- read from the table, so a re-run after a new bucket exists turns nothing on.
  insert into course_buckets (course_id, bucket_id, enabled)
  select c.id, b, true
    from courses c,
         unnest(array['assignments', 'teams', 'live_discussion', 'live_questions',
                      'projects', 'peer_eval', 'team_files', 'instructor_ai']) b;
end $$;

create table if not exists class_changes (
  id         bigserial primary key,
  course_id  uuid not null references courses(id) on delete cascade,
  kind       text not null check (kind in ('bucket', 'rule')),
  item_id    text not null,
  enabled    boolean not null,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists class_changes_course on class_changes (course_id, changed_at desc);

-- Anyone in the class: the owner, a TF, an enrolled student.
create or replace function is_course_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from courses c where c.id = cid and c.owner_id = auth.uid())
      or exists (select 1 from course_tfs t where t.course_id = cid and t.user_id = auth.uid())
      or exists (select 1 from students s where s.course_id = cid and s.user_id = auth.uid());
$$;
revoke all on function is_course_member(uuid) from public, anon;
grant execute on function is_course_member(uuid) to authenticated;

alter table course_buckets enable row level security;
-- Everyone in the class reads them (the apps draw their tabs from them), and
-- platform admins. Nobody writes them directly: set_course_bucket does.
drop policy if exists "class reads its buckets" on course_buckets;
create policy "class reads its buckets" on course_buckets
  for select to authenticated using (is_course_member(course_id) or is_platform_admin());

alter table class_changes enable row level security;
drop policy if exists "owner and admins read class changes" on class_changes;
create policy "owner and admins read class changes" on class_changes
  for select to authenticated using (owns_course(course_id) or is_platform_admin());

-- ------------------------------------------------------------- bucket_on
-- On, and everything it needs is on, all the way down. A missing row is off;
-- an unknown bucket is off.
create or replace function bucket_on(cid uuid, bid text) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive need(id) as (
    select bid
    union
    select r from need n join buckets b on b.id = n.id, unnest(b.requires) r
  )
  select exists (select 1 from buckets where id = bid)
     and not exists (
       select 1 from need n
        where not exists (select 1 from course_buckets cb
                           where cb.course_id = cid and cb.bucket_id = n.id and cb.enabled));
$$;
revoke all on function bucket_on(uuid, text) from public, anon;
grant execute on function bucket_on(uuid, text) to authenticated;

-- ---------------------------------------------------- set_course_bucket
-- The only way to switch. Returns whether the bucket is now on (its own
-- switch, not counting what it needs).
create or replace function set_course_bucket(cid uuid, bid text, turn_on boolean)
returns boolean
language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can switch buckets.' using errcode = '42501';
  end if;
  if not exists (select 1 from courses where id = cid) then
    raise exception 'No such class.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from buckets where id = bid) then
    raise exception 'No bucket called %.', bid using errcode = 'P0002';
  end if;
  if turn_on is null then
    raise exception 'Say on or off.' using errcode = '22004';
  end if;

  select enabled into was from course_buckets where course_id = cid and bucket_id = bid;
  if was is not distinct from turn_on then return turn_on; end if;

  insert into course_buckets (course_id, bucket_id, enabled, updated_at, updated_by)
  values (cid, bid, turn_on, now(), auth.uid())
  on conflict (course_id, bucket_id)
  do update set enabled = excluded.enabled, updated_at = excluded.updated_at,
                updated_by = excluded.updated_by;

  insert into class_changes (course_id, kind, item_id, enabled, changed_by)
  values (cid, 'bucket', bid, turn_on, auth.uid());
  return turn_on;
end $$;
revoke all on function set_course_bucket(uuid, text, boolean) from public, anon;
grant execute on function set_course_bucket(uuid, text, boolean) to authenticated;

-- ------------------------------------------- what a delete takes with it
-- Deleting an activity or a student still takes everything recorded under it,
-- in every bucket, as it always has (activities and students are the basics).
-- With buckets that can be off, some of that is on no screen, so the warning
-- before the delete counts it: every row that would go, table by table,
-- following the foreign keys that cascade, read from the schema rather than a
-- hand-kept list so a table added later is counted too. The app groups the
-- tables into buckets for the sentence it shows.
create or replace function recorded_under_walk(tbl regclass, ids uuid[], depth int)
returns table (source text, n bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  r    record;
  cnt  bigint;
  kids uuid[];
begin
  if depth > 6 or ids is null or cardinality(ids) = 0 then return; end if;
  for r in
    select c.conrelid::regclass as child, a.attname::text as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = tbl and c.confdeltype = 'c'
       and array_length(c.conkey, 1) = 1
     order by 1, 2
  loop
    execute format('select count(*) from %s where %I = any($1)', r.child, r.col) into cnt using ids;
    continue when cnt = 0;
    source := r.child::text;
    n := cnt;
    return next;
    -- And what hangs off those rows in turn, when they have an id to follow.
    if exists (select 1 from pg_attribute
                where attrelid = r.child and attname = 'id'
                  and atttypid = 'uuid'::regtype and not attisdropped) then
      execute format('select array_agg(id) from %s where %I = any($1)', r.child, r.col)
         into kids using ids;
      return query select * from recorded_under_walk(r.child, kids, depth + 1);
    end if;
  end loop;
end $$;
revoke all on function recorded_under_walk(regclass, uuid[], int) from public, anon, authenticated;

-- root is 'activities' or 'students'; only the class's owner may ask, since
-- only the owner deletes either.
create or replace function recorded_under(root text, ids uuid[])
returns table (source text, n bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if root not in ('activities', 'students') then
    raise exception 'Only activities and students can be asked about.' using errcode = '22023';
  end if;
  if auth.uid() is not null and exists (
       select 1 from unnest(ids) as want(id)
        where not coalesce(owns_course(case root
                when 'activities' then (select course_id from activities a where a.id = want.id)
                else (select course_id from students s where s.id = want.id) end), false)) then
    raise exception 'Those aren''t on a class you own.' using errcode = '42501';
  end if;
  return query
    select w.source, sum(w.n)::bigint
      from recorded_under_walk(root::regclass, ids, 0) w
     group by w.source
     order by w.source;
end $$;
revoke all on function recorded_under(text, uuid[]) from public, anon;
grant execute on function recorded_under(text, uuid[]) to authenticated;

-- ------------------------------------------------------ new classes
-- A class made after this runs gets the buckets marked on_for_new_classes.
-- Until the admin page exists, that is every bucket, which is what a new
-- instructor got before.
create or replace function default_course_buckets() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into course_buckets (course_id, bucket_id, enabled)
  select new.id, b.id, true from buckets b where b.on_for_new_classes
  on conflict do nothing;
  return new;
end $$;
revoke all on function default_course_buckets() from public, anon, authenticated;

drop trigger if exists courses_default_buckets on courses;
create trigger courses_default_buckets after insert on courses
  for each row execute function default_course_buckets();
