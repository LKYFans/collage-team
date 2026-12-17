-- On-platform work: students write their assignment here, and every draft and
-- note they make along the way is kept, so their instructor can see how they
-- got to the answer and not only the answer.
--
-- Run in Supabase → SQL Editor, after 0070. Safe to re-run.
--
-- What this adds (docs/buckets.md, "On-platform work"):
--   - The bucket on_platform_work. It needs Assignments, and it is off for
--     every class until a platform admin switches it on: no class changes
--     when this runs.
--   - work_drafts: each saved version of a student's answer, numbered 1, 2,
--     3... per student and assignment. Kept, never changed or deleted.
--   - work_notes: sticky notes a student adds while working, each tagged
--     with the draft it was written beside. Kept the same way.
--   - save_work_draft() and add_work_note(): the only way either is written,
--     by the student whose work it is, in a class they are in, on an
--     assignment that is open to them.
--   - work_draft_list() and work_summary(): drafts without their text, and
--     each student's counts, read as the caller (row-level security decides).
--   - The bucket guard from 0070 on both tables: with the bucket off a
--     student can't add to them. Staff and the student keep reading them.
--
-- Who reads them: the student their own; the class's instructor and TFs the
-- whole class's. Nobody else, platform admins included.
--
-- supabase/tests/0071_on_platform_work.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.guard_bucket_write()') is null
     or to_regprocedure('public.is_class_staff(uuid)') is null
     or to_regprocedure('public.activity_bucket(uuid)') is null then
    raise exception 'Missing the bucket guard -- run 0070 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------- the bucket
insert into buckets (id, requires, on_for_new_classes) values
  ('on_platform_work', '{assignments}',          false)
on conflict (id) do nothing;

-- ------------------------------------------------------------------ tables
create table if not exists work_drafts (
  id          uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  n           int  not null check (n >= 1),
  body        text not null check (char_length(body) <= 100000),
  created_at  timestamptz not null default now(),
  unique (activity_id, student_id, n)
);

create table if not exists work_notes (
  id          uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  color       text not null default 'yellow' check (color in ('yellow', 'blue', 'pink', 'green')),
  -- The draft the student was on when they wrote it; null before the first.
  draft_n     int check (draft_n >= 1),
  created_at  timestamptz not null default now()
);
create index if not exists work_notes_by_student on work_notes (activity_id, student_id, created_at);

alter table work_drafts enable row level security;
alter table work_notes enable row level security;

-- Reads only. There is no insert, update or delete policy: the functions
-- below write, and nothing changes or removes a draft or a note.
drop policy if exists "student reads own drafts" on work_drafts;
create policy "student reads own drafts" on work_drafts
  for select to authenticated
  using (student_id in (select s.id from students s where s.user_id = auth.uid()));

drop policy if exists "staff read class drafts" on work_drafts;
create policy "staff read class drafts" on work_drafts
  for select to authenticated
  using (is_class_staff(activity_course(activity_id)));

drop policy if exists "student reads own notes" on work_notes;
create policy "student reads own notes" on work_notes
  for select to authenticated
  using (student_id in (select s.id from students s where s.user_id = auth.uid()));

drop policy if exists "staff read class notes" on work_notes;
create policy "staff read class notes" on work_notes
  for select to authenticated
  using (is_class_staff(activity_course(activity_id)));

-- ------------------------------------------------------- the bucket guard
-- As 0070 does for every bucket's tables. registry.test.ts reads these lines.
drop trigger if exists trg_bucket_writes on work_drafts;
create trigger trg_bucket_writes before insert or update or delete on work_drafts
  for each row execute function guard_bucket_write('on_platform_work');

drop trigger if exists trg_bucket_writes on work_notes;
create trigger trg_bucket_writes before insert or update or delete on work_notes
  for each row execute function guard_bucket_write('on_platform_work');

-- ----------------------------------------------------------------- writing
-- The caller's student row in an assignment's class, if the assignment is
-- open to them. Null otherwise: not their class, not open yet, not an
-- assignment (a live question or a peer evaluation isn't worked on here).
create or replace function work_student_id(aid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select s.id
    from activities a
    join students s on s.course_id = a.course_id and s.user_id = auth.uid()
   where a.id = aid
     and activity_open(a.opens_at)
     and activity_bucket(a.id) = 'assignments'
   limit 1;
$$;
revoke all on function work_student_id(uuid) from public, anon, authenticated;

/**
 * Keep this as the student's next draft, and return its number. The same text
 * as the last draft is not kept twice: its number comes back instead.
 */
create or replace function save_work_draft(aid uuid, body text) returns int
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := work_student_id(aid);
  last_n int;
  last_body text;
begin
  if sid is null then
    raise exception 'That isn''t an assignment open to you.' using errcode = '42501';
  end if;
  if body is null then
    raise exception 'A draft needs its text.' using errcode = '22004';
  end if;
  -- One at a time per student and assignment: two tabs saving at once would
  -- otherwise both take the same number.
  perform pg_advisory_xact_lock(hashtextextended('work_drafts:' || aid || ':' || sid, 0));
  select d.n, d.body into last_n, last_body
    from work_drafts d
   where d.activity_id = aid and d.student_id = sid
   order by d.n desc
   limit 1;
  if last_n is not null and last_body = body then
    return last_n;
  end if;
  if coalesce(last_n, 0) >= 2000 then
    raise exception 'This assignment already has 2,000 saved drafts, the most kept. What you type is still kept on this device.'
      using errcode = '54000';
  end if;
  insert into work_drafts (activity_id, student_id, n, body)
  values (aid, sid, coalesce(last_n, 0) + 1, body);
  return coalesce(last_n, 0) + 1;
end $$;
revoke all on function save_work_draft(uuid, text) from public, anon;
grant execute on function save_work_draft(uuid, text) to authenticated;

/** Add a sticky note beside the student's latest draft. Returns the note. */
create or replace function add_work_note(aid uuid, body text, color text default 'yellow')
returns work_notes
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := work_student_id(aid);
  out_ work_notes;
begin
  if sid is null then
    raise exception 'That isn''t an assignment open to you.' using errcode = '42501';
  end if;
  if (select count(*) from work_notes w where w.activity_id = aid and w.student_id = sid) >= 500 then
    raise exception 'This assignment already has 500 notes, the most kept.' using errcode = '54000';
  end if;
  insert into work_notes (activity_id, student_id, body, color, draft_n)
  values (aid, sid, btrim(body), coalesce(color, 'yellow'),
          (select max(d.n) from work_drafts d where d.activity_id = aid and d.student_id = sid))
  returning * into out_;
  return out_;
end $$;
revoke all on function add_work_note(uuid, text, text) from public, anon;
grant execute on function add_work_note(uuid, text, text) to authenticated;

-- ----------------------------------------------------------------- reading
-- Run as the caller, so row-level security decides whose rows count: a
-- student gets their own, staff their class's, anyone else nothing.

/** One student's drafts on an assignment without their text: number, time, words. */
create or replace function work_draft_list(aid uuid, sid uuid)
returns table (n int, created_at timestamptz, words int)
language sql stable security invoker set search_path = public as $$
  select d.n, d.created_at,
         coalesce(array_length(regexp_split_to_array(nullif(btrim(d.body), ''), '\s+'), 1), 0)
    from work_drafts d
   where d.activity_id = aid and d.student_id = sid
   order by d.n;
$$;
revoke all on function work_draft_list(uuid, uuid) from public, anon;
grant execute on function work_draft_list(uuid, uuid) to authenticated;

/** Per student on an assignment: how many drafts and notes, first and last. */
create or replace function work_summary(aid uuid)
returns table (student_id uuid, drafts int, notes int, first_at timestamptz, last_at timestamptz)
language sql stable security invoker set search_path = public as $$
  with d as (
    select w.student_id, count(*)::int as n, min(w.created_at) as first_at, max(w.created_at) as last_at
      from work_drafts w where w.activity_id = aid group by w.student_id
  ), o as (
    select w.student_id, count(*)::int as n, min(w.created_at) as first_at, max(w.created_at) as last_at
      from work_notes w where w.activity_id = aid group by w.student_id
  )
  select coalesce(d.student_id, o.student_id),
         coalesce(d.n, 0), coalesce(o.n, 0),
         least(d.first_at, o.first_at), greatest(d.last_at, o.last_at)
    from d full join o on o.student_id = d.student_id;
$$;
revoke all on function work_summary(uuid) from public, anon;
grant execute on function work_summary(uuid) to authenticated;
