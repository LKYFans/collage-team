-- The admin page: platform admins set up classes for instructors.
--
-- Run in Supabase → SQL Editor, after 0068. Safe to re-run.
--
-- Until now every new instructor was handed two AP 50 courses on first
-- sign-in. From here a platform admin creates the class, for the instructor's
-- email, with the buckets and class rules it needs, and the instructor finds
-- it ready when they sign in. docs/modules-design.md, section 8.
--
-- What this adds:
--   - courses.pending_owner_email: a class made for someone who hasn't signed
--     in yet. claim_my_classes() hands it to them the first time they sign in
--     with that (confirmed) address. Only a platform admin can name who a
--     class is for.
--   - admin_create_course(): the class, its buckets (and what they need), its
--     class rules, week 1 and its join codes, in one go.
--   - Reads for the admin page that return class details only: names, terms,
--     the instructor's and TFs' names and emails, counts, switches and the
--     change log. Never a student's name, work or grade. Admins don't get any
--     wider access to the class's tables.
--   - Platform admins can add and remove each other (never the last one).
--   - The AI helper's allow-list, in the database (ai_allowed) rather than only
--     in the ASSISTANT_ALLOWED_EMAILS setting, and a switch for the whole
--     platform (platform_settings.ai_enabled). my_ai_access() is what the
--     server asks.
--
-- supabase/tests/0069_admin_classes.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.set_course_rule(uuid, text, boolean)') is null then
    raise exception 'Missing set_course_rule -- run 0068 before this file.';
  end if;
  if to_regclass('public.course_invites') is null then
    raise exception 'Missing course_invites -- run 0029 before this file.';
  end if;
end $$;

-- ------------------------------------------------------ the caller's email
-- The signed-in account's address, only once it is confirmed: a class made
-- for an address goes to whoever proved they own it. Internal; the functions
-- below call it.
create or replace function my_confirmed_email() returns text
language sql stable security definer set search_path = public as $$
  select lower(btrim(u.email)) from auth.users u
   where u.id = auth.uid() and u.email_confirmed_at is not null;
$$;
revoke all on function my_confirmed_email() from public, anon, authenticated;

-- ------------------------------------------------------ a class waiting
alter table courses add column if not exists pending_owner_email text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'courses_pending_owner_email_check') then
    alter table courses add constraint courses_pending_owner_email_check
      check (pending_owner_email is null
             or (pending_owner_email = lower(btrim(pending_owner_email))
                 and pending_owner_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
  end if;
end $$;

create index if not exists idx_courses_pending_owner
  on courses (pending_owner_email) where pending_owner_email is not null;

-- Only a platform admin names who a class is for. Anyone may make a course of
-- their own (0028), and without this one could name a classmate on it. The
-- claim below also needs the class to have no owner, which only
-- admin_create_course makes, so this is the second lock on the same door.
create or replace function guard_pending_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pending_owner_email is not null
     and (tg_op = 'INSERT' or new.pending_owner_email is distinct from old.pending_owner_email)
     and auth.uid() is not null
     and not is_platform_admin() then
    raise exception 'Only a platform admin can say who a class is for.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_pending_owner on courses;
create trigger trg_guard_pending_owner
  before insert or update of pending_owner_email on courses
  for each row execute function guard_pending_owner();

-- 0010's guard on courses lets the owner edit their course and a permitted TF
-- move the live week, and stops everyone else. Claiming is a third case: the
-- class has no owner, it was made for the caller's confirmed address, and only
-- owner_id (to the caller) and pending_owner_email (to nothing) move.
create or replace function guard_course_live_week() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or owns_course(old.id) then
    return new;
  end if;

  if old.owner_id is null
     and old.pending_owner_email is not null
     and old.pending_owner_email = my_confirmed_email()
     and new.owner_id = auth.uid()
     and new.pending_owner_email is null
     and (to_jsonb(old) - 'owner_id' - 'pending_owner_email')
         is not distinct from (to_jsonb(new) - 'owner_id' - 'pending_owner_email') then
    return new;
  end if;

  -- The one that matters most: tf_can_grade, tf_can_checkin and owner_id all
  -- live on this row, and a TF who could write them would be granting
  -- themselves the permissions the instructor is deciding about.
  if touches_beyond(to_jsonb(old), to_jsonb(new), 'live_week') then
    raise exception 'Check-in permission covers the live week, not the course settings';
  end if;

  return new;
end $$;

-- The classes made for this account's confirmed address, now theirs. Called
-- by the app on every sign-in; returns how many it took, 0 almost always.
create or replace function claim_my_classes() returns int
language plpgsql security definer set search_path = public as $$
declare
  me text := my_confirmed_email();
  n int;
begin
  if auth.uid() is null or me is null then return 0; end if;
  update courses
     set owner_id = auth.uid(), pending_owner_email = null
   where owner_id is null and pending_owner_email = me;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function claim_my_classes() from public, anon;
grant execute on function claim_my_classes() to authenticated;

-- ------------------------------------------------------ creating a class
-- The class, ready: its buckets (each with what it needs), its class rules,
-- week 1 so "+ Activity" works at once, and its student and TF join codes.
-- The instructor owns it now if they have a confirmed account, else when they
-- first sign in with that address. Every bucket and rule switched on is in
-- the change log.
create or replace function admin_create_course(
  p_name text,
  p_term text,
  p_code text,
  p_instructor_email text,
  p_buckets text[],
  p_rules text[] default '{}'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  em text := lower(btrim(coalesce(p_instructor_email, '')));
  who uuid;
  cid uuid;
  unknown text;
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can create a class.' using errcode = '42501';
  end if;
  if btrim(coalesce(p_name, '')) = '' then
    raise exception 'A class needs a name.' using errcode = '22023';
  end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That instructor email doesn''t look right.' using errcode = '22023';
  end if;
  select b into unknown from unnest(coalesce(p_buckets, '{}')) b
   where not exists (select 1 from buckets k where k.id = b) limit 1;
  if unknown is not null then
    raise exception 'No bucket called %.', unknown using errcode = 'P0002';
  end if;
  select r into unknown from unnest(coalesce(p_rules, '{}')) r
   where not exists (select 1 from class_rules k where k.id = r) limit 1;
  if unknown is not null then
    raise exception 'No class rule called %.', unknown using errcode = 'P0002';
  end if;

  select u.id into who from auth.users u
   where lower(btrim(u.email)) = em and u.email_confirmed_at is not null
   order by u.created_at limit 1;

  begin
    insert into courses (name, term, code, owner_id, pending_owner_email)
    values (btrim(p_name), nullif(btrim(coalesce(p_term, '')), ''),
            nullif(btrim(coalesce(p_code, '')), ''), who,
            case when who is null then em end)
    returning id into cid;
  exception when unique_violation then
    raise exception 'That instructor already has a class with the code %.', btrim(p_code)
      using errcode = '23505';
  end;

  -- Exactly the buckets asked for and what they need. The insert trigger
  -- (0067) gave the class the defaults; this replaces them, a row per bucket.
  with recursive wanted(id) as (
    select unnest(coalesce(p_buckets, '{}'))
    union
    select unnest(b.requires) from buckets b join wanted w on w.id = b.id
  )
  insert into course_buckets (course_id, bucket_id, enabled, updated_at, updated_by)
  select cid, b.id, b.id in (select id from wanted), now(), auth.uid() from buckets b
  on conflict (course_id, bucket_id)
  do update set enabled = excluded.enabled, updated_at = excluded.updated_at,
                updated_by = excluded.updated_by;

  insert into course_rules (course_id, rule_id, enabled, updated_at, updated_by)
  select distinct cid, r, true, now(), auth.uid() from unnest(coalesce(p_rules, '{}')) r
  on conflict (course_id, rule_id)
  do update set enabled = true, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  insert into class_changes (course_id, kind, item_id, enabled, changed_by)
  select cid, 'bucket', cb.bucket_id, true, auth.uid()
    from course_buckets cb where cb.course_id = cid and cb.enabled
  union all
  select cid, 'rule', cr.rule_id, true, auth.uid()
    from course_rules cr where cr.course_id = cid and cr.enabled;

  insert into course_weeks (course_id, week) values (cid, 1) on conflict do nothing;
  insert into course_invites (course_id, kind) values (cid, 'student'), (cid, 'tf');

  return cid;
end $$;
revoke all on function admin_create_course(text, text, text, text, text[], text[]) from public, anon;
grant execute on function admin_create_course(text, text, text, text, text[], text[]) to authenticated;

-- ------------------------------------------- what the admin page reads
-- Class details only. Nothing here returns a student's name, work or grade,
-- and admins get no wider read on any class table: these are the whole of
-- what they see.
create or replace function admin_classes()
returns table (
  id uuid, name text, code text, term text, created_at timestamptz,
  instructor_email text, instructor_name text, waiting_for_instructor boolean,
  students int, tfs int, buckets text[], rules text[], student_code text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can see every class.' using errcode = '42501';
  end if;
  return query
  select c.id, c.name, c.code, c.term, c.created_at,
         coalesce(lower(u.email), c.pending_owner_email),
         p.full_name,
         c.owner_id is null,
         (select count(*)::int from students s where s.course_id = c.id),
         (select count(*)::int from course_tfs t where t.course_id = c.id),
         coalesce((select array_agg(cb.bucket_id order by cb.bucket_id) from course_buckets cb
                    where cb.course_id = c.id and cb.enabled), '{}'),
         coalesce((select array_agg(cr.rule_id order by cr.rule_id) from course_rules cr
                    where cr.course_id = c.id and cr.enabled), '{}'),
         (select i.code from course_invites i
           where i.course_id = c.id and i.kind = 'student' and i.revoked_at is null limit 1)
    from courses c
    left join auth.users u on u.id = c.owner_id
    left join profiles p on p.id = c.owner_id
   order by c.created_at desc, c.id;
end $$;
revoke all on function admin_classes() from public, anon;
grant execute on function admin_classes() to authenticated;

-- The staff on a class: the instructor and the TFs. Students are a count on
-- admin_classes, not a list.
create or replace function admin_class_staff(cid uuid)
returns table (role text, name text, email text, signed_in boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can see a class''s staff.' using errcode = '42501';
  end if;
  return query
  select 'instructor'::text, p.full_name, coalesce(lower(u.email), c.pending_owner_email),
         c.owner_id is not null
    from courses c
    left join auth.users u on u.id = c.owner_id
    left join profiles p on p.id = c.owner_id
   where c.id = cid
  union all
  select 'tf'::text, t.name, lower(t.email), t.user_id is not null
    from course_tfs t
   where t.course_id = cid;
end $$;
revoke all on function admin_class_staff(uuid) from public, anon;
grant execute on function admin_class_staff(uuid) to authenticated;

-- A class's switches, newest first, with who made each change.
create or replace function admin_class_changes(cid uuid)
returns table (changed_at timestamptz, kind text, item_id text, enabled boolean, changed_by text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can see a class''s changes.' using errcode = '42501';
  end if;
  return query
  select ch.changed_at, ch.kind, ch.item_id, ch.enabled, lower(u.email)
    from class_changes ch
    left join auth.users u on u.id = ch.changed_by
   where ch.course_id = cid
   order by ch.changed_at desc, ch.id desc;
end $$;
revoke all on function admin_class_changes(uuid) from public, anon;
grant execute on function admin_class_changes(uuid) to authenticated;

-- ------------------------------------------------------ platform admins
create or replace function admin_list_admins()
returns table (user_id uuid, email text, added_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can see the admins.' using errcode = '42501';
  end if;
  return query
  select a.user_id, lower(u.email), a.added_at
    from platform_admins a left join auth.users u on u.id = a.user_id
   order by a.added_at, a.user_id;
end $$;
revoke all on function admin_list_admins() from public, anon;
grant execute on function admin_list_admins() to authenticated;

-- Someone who has signed in, by their confirmed address.
create or replace function admin_add_admin(p_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can add an admin.' using errcode = '42501';
  end if;
  select u.id into who from auth.users u
   where lower(btrim(u.email)) = lower(btrim(coalesce(p_email, ''))) and u.email_confirmed_at is not null
   order by u.created_at limit 1;
  if who is null then
    raise exception 'Nobody has signed in with that email yet. Ask them to sign in once, then add them.'
      using errcode = 'P0002';
  end if;
  insert into platform_admins (user_id) values (who) on conflict do nothing;
  return who;
end $$;
revoke all on function admin_add_admin(text) from public, anon;
grant execute on function admin_add_admin(text) to authenticated;

create or replace function admin_remove_admin(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can remove an admin.' using errcode = '42501';
  end if;
  if not exists (select 1 from platform_admins where user_id <> p_user) then
    raise exception 'The platform needs at least one admin.' using errcode = '23514';
  end if;
  delete from platform_admins where user_id = p_user;
end $$;
revoke all on function admin_remove_admin(uuid) from public, anon;
grant execute on function admin_remove_admin(uuid) to authenticated;

-- ------------------------------------------------------ the AI helper
-- One row: whether the AI helper is on for the whole platform.
create table if not exists platform_settings (
  id         boolean primary key default true check (id),
  ai_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into platform_settings (id) values (true) on conflict do nothing;

-- Who may use it: an address, or "@domain" for everyone there (subdomains
-- included). The ASSISTANT_ALLOWED_EMAILS setting still works beside it.
create table if not exists ai_allowed (
  entry    text primary key
           check (entry = lower(btrim(entry))
                  and (entry ~ '^@[a-z0-9-]+(\.[a-z0-9-]+)+$'
                       or entry ~ '^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$')),
  added_at timestamptz not null default now(),
  added_by uuid references auth.users(id) on delete set null
);

alter table platform_settings enable row level security;
alter table ai_allowed enable row level security;
drop policy if exists "admins read platform settings" on platform_settings;
create policy "admins read platform settings" on platform_settings
  for select to authenticated using (is_platform_admin());
drop policy if exists "admins read the ai list" on ai_allowed;
create policy "admins read the ai list" on ai_allowed
  for select to authenticated using (is_platform_admin());
grant select on platform_settings, ai_allowed to authenticated;

create or replace function admin_set_ai(turn_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can switch the AI helper.' using errcode = '42501';
  end if;
  if turn_on is null then
    raise exception 'Say on or off.' using errcode = '22004';
  end if;
  update platform_settings set ai_enabled = turn_on, updated_at = now(), updated_by = auth.uid();
  return turn_on;
end $$;
revoke all on function admin_set_ai(boolean) from public, anon;
grant execute on function admin_set_ai(boolean) to authenticated;

create or replace function admin_allow_ai(p_entry text) returns text
language plpgsql security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(p_entry, '')));
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can change who uses the AI helper.' using errcode = '42501';
  end if;
  begin
    insert into ai_allowed (entry, added_by) values (e, auth.uid()) on conflict do nothing;
  exception when check_violation then
    raise exception 'Give an email address, or @ and a domain for everyone there.' using errcode = '22023';
  end;
  return e;
end $$;
revoke all on function admin_allow_ai(text) from public, anon;
grant execute on function admin_allow_ai(text) to authenticated;

create or replace function admin_disallow_ai(p_entry text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then
    raise exception 'Only a platform admin can change who uses the AI helper.' using errcode = '42501';
  end if;
  delete from ai_allowed where entry = lower(btrim(coalesce(p_entry, '')));
end $$;
revoke all on function admin_disallow_ai(text) from public, anon;
grant execute on function admin_disallow_ai(text) to authenticated;

-- What the server asks before the AI helper answers this account: 'off' (off
-- for the platform), 'listed' (their confirmed address, or its domain, is on
-- the list) or 'unlisted'.
create or replace function my_ai_access() returns text
language plpgsql stable security definer set search_path = public as $$
declare
  me text := my_confirmed_email();
  domain text;
begin
  if not coalesce((select ai_enabled from platform_settings limit 1), true) then
    return 'off';
  end if;
  if me is null then return 'unlisted'; end if;
  domain := substr(me, position('@' in me) + 1);
  if exists (
    select 1 from ai_allowed a
     where a.entry = me
        or (a.entry like '@%'
            and (domain = substr(a.entry, 2) or domain like '%.' || substr(a.entry, 2)))
  ) then
    return 'listed';
  end if;
  return 'unlisted';
end $$;
revoke all on function my_ai_access() from public, anon;
grant execute on function my_ai_access() to authenticated;
