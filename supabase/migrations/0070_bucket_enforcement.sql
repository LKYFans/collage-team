-- A bucket that is off refuses students' writes in the database, not only in
-- the apps.
--
-- Run in Supabase → SQL Editor, after 0069. Safe to re-run.
--
-- Since 0067 the apps hide a bucket that is off and show its work read-only.
-- This makes the database say the same, so a stale tab or a hand-made request
-- can't add to or change it either. docs/modules-design.md, section 3:
--
--   Student writes in the database   on: allowed    off: refused
--   Staff reads in the database      on: allowed    off: allowed
--
-- What this adds:
--   - buckets.activity_types: which bucket each kind of activity belongs to,
--     as src/buckets/registry.ts says. activity_bucket() reads it.
--   - A trigger on every table that belongs to a bucket (trg_bucket_writes).
--     A write by someone signed in who isn't the class's instructor or a TF
--     is refused when the table's bucket isn't active, or when the activity
--     the row belongs to is in a bucket that isn't active. It is a trigger,
--     not a row-level security rule, so it also covers the functions that
--     write these tables for students (casting a live vote, saving a peer
--     evaluation, ...), and any written later.
--   - The same trigger on check_in_results (in the basics), for the
--     activity's bucket only: no hand-in to an activity whose bucket is off.
--   - activity_rosters follows only the activity's bucket too. Handing in
--     team work records the team as it stood, as a side effect, and a team
--     assignment is in Assignments; turning Teams off mustn't stop that.
--   - Restrictive storage policies: no student upload or delete of a file in
--     submissions, recordings or resources while its bucket is off. (Nobody
--     but the instructor can change a stored file in place, so updates need
--     no check; the test keeps it that way.)
--
-- Staff writes are not refused: the apps show staff a bucket that is off
-- read-only, and the database leaves room for an instructor to correct
-- something. Reads are untouched, so graded work stays visible (Decision 1).
-- Nothing is deleted or changed by switching; this only refuses new writes.
--
-- supabase/tests/0070_bucket_enforcement.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.bucket_on(uuid, text)') is null then
    raise exception 'Missing bucket_on -- run 0067 before this file.';
  end if;
  if to_regprocedure('public.admin_create_course(text, text, text, text, text[], text[])') is null then
    raise exception 'Missing admin_create_course -- run 0069 before this file.';
  end if;
  if to_regprocedure('public.recording_result_id(text)') is null
     or to_regprocedure('public.resource_team_id(text)') is null then
    raise exception 'Missing the storage path helpers -- run 0013 and 0017 before this file.';
  end if;
end $$;

-- ------------------------------------------------- activity kinds by bucket
-- The same lists as each bucket's activityTypes in src/buckets/registry.ts;
-- registry.test.ts checks.
alter table buckets add column if not exists activity_types text[] not null default '{}';

update buckets set activity_types = '{assignment,challenge,combo,skills,amplify}' where id = 'assignments';
update buckets set activity_types = '{live}'                                       where id = 'live_questions';
update buckets set activity_types = '{teameval}'                                   where id = 'peer_eval';

-- The bucket an activity's kind belongs to. A kind no bucket lists is an
-- assignment, as bucketOfType() says in the apps. Null for no such activity.
create or replace function activity_bucket(aid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
           (select b.id from buckets b where a.type = any (b.activity_types) order by b.id limit 1),
           'assignments')
    from activities a
   where a.id = aid;
$$;
revoke all on function activity_bucket(uuid) from public, anon;
grant execute on function activity_bucket(uuid) to authenticated;

-- ------------------------------------------------------------------ staff
-- The class's instructor or one of its TFs.
create or replace function is_class_staff(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from courses c where c.id = cid and c.owner_id = auth.uid())
      or exists (select 1 from course_tfs t where t.course_id = cid and t.user_id = auth.uid());
$$;
revoke all on function is_class_staff(uuid) from public, anon;
grant execute on function is_class_staff(uuid) to authenticated;

-- ------------------------------------------------------------ the one rule
-- May the signed-in person write something in class cid, in bucket bid (null
-- for the basics), for activity aid (null when it isn't an activity's)?
--
-- Yes when the class can't be told (a row whose class is being deleted with
-- it; the other rules decide). Yes for the class's staff. Otherwise only when
-- the bucket is active and so is the activity's.
create or replace function bucket_writes_open(cid uuid, aid uuid, bid text) returns boolean
language sql stable security definer set search_path = public as $$
  select cid is null
      or is_class_staff(cid)
      or ((bid is null or bucket_on(cid, bid))
          and (aid is null or bucket_on(cid, activity_bucket(aid))));
$$;
revoke all on function bucket_writes_open(uuid, uuid, text) from public, anon;
grant execute on function bucket_writes_open(uuid, uuid, text) to authenticated;

-- Where a row is: its class, and its activity if it has one. Every table the
-- trigger is on has one of these columns (the test checks that one of them
-- can't be null): course_id, activity_id, result_id, check_in_id, project_id,
-- team_set_id, team_id. Internal.
create or replace function bucket_row_place(r jsonb, out cid uuid, out aid uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  aid := (r ->> 'activity_id')::uuid;
  if aid is null and r ->> 'result_id' is not null then
    select ci.activity_id into aid
      from check_in_results x join check_ins ci on ci.id = x.check_in_id
     where x.id = (r ->> 'result_id')::uuid;
  end if;
  if aid is null and r ->> 'check_in_id' is not null then
    select ci.activity_id into aid from check_ins ci where ci.id = (r ->> 'check_in_id')::uuid;
  end if;

  cid := (r ->> 'course_id')::uuid;
  if cid is null and aid is not null then
    select a.course_id into cid from activities a where a.id = aid;
  end if;
  if cid is null and r ->> 'project_id' is not null then
    select p.course_id into cid from projects p where p.id = (r ->> 'project_id')::uuid;
  end if;
  if cid is null and r ->> 'team_set_id' is not null then
    select ts.course_id into cid from team_sets ts where ts.id = (r ->> 'team_set_id')::uuid;
  end if;
  if cid is null and r ->> 'team_id' is not null then
    select ts.course_id into cid
      from teams t join team_sets ts on ts.id = t.team_set_id
     where t.id = (r ->> 'team_id')::uuid;
  end if;
end $$;
revoke all on function bucket_row_place(jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------- the trigger
-- tg_argv[0]: the table's bucket, or '' for a table that follows only the
-- activity's bucket. Nobody signed in (the server, the SQL editor, a
-- migration) is let through. An update is checked where the row was and
-- where it goes.
create or replace function guard_bucket_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  bid text := nullif(tg_argv[0], '');
  p   record;
begin
  if auth.uid() is not null then
    if tg_op in ('UPDATE', 'DELETE') then
      select * into p from bucket_row_place(to_jsonb(old));
      if not bucket_writes_open(p.cid, p.aid, bid) then
        raise exception 'That part of the class is switched off just now, so nothing in it can change.'
          using errcode = '42501';
      end if;
    end if;
    if tg_op in ('INSERT', 'UPDATE') then
      select * into p from bucket_row_place(to_jsonb(new));
      if not bucket_writes_open(p.cid, p.aid, bid) then
        raise exception 'That part of the class is switched off just now, so nothing in it can change.'
          using errcode = '42501';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function guard_bucket_write() from public, anon, authenticated;

-- Every table of every bucket (docs/buckets.md, "Its data"), plus
-- check_in_results. registry.test.ts checks this list against the registry;
-- the SQL test checks every table in the schema against it.
do $$
declare
  t record;
begin
  for t in
    select * from (values
      -- Assignments
      ('activity_questions', 'assignments'), ('rubric_items', 'assignments'),
      ('submission_marks', 'assignments'), ('submission_files', 'assignments'),
      ('submission_pages', 'assignments'), ('hand_in_reopens', 'assignments'),
      ('feedback_images', 'assignments'), ('recordings', 'assignments'),
      -- Teams (activity_rosters: the activity's bucket only, see the top)
      ('team_sets', 'teams'), ('teams', 'teams'), ('team_members', 'teams'),
      ('activity_rosters', ''),
      -- Live discussion grading
      ('tutorial_marks', 'live_discussion'), ('tutorial_graders', 'live_discussion'),
      -- Live questions
      ('live_state', 'live_questions'), ('live_questions', 'live_questions'),
      ('live_keys', 'live_questions'), ('live_responses', 'live_questions'),
      ('live_votes', 'live_questions'), ('live_locks', 'live_questions'),
      ('live_attempts', 'live_questions'), ('live_leader_votes', 'live_questions'),
      ('live_team_setup', 'live_questions'), ('live_explanations', 'live_questions'),
      -- Project grading
      ('projects', 'projects'), ('project_categories', 'projects'),
      ('project_gradings', 'projects'), ('project_scores', 'projects'),
      -- Peer evaluation
      ('te_settings', 'peer_eval'), ('te_categories', 'peer_eval'),
      ('te_questions', 'peer_eval'), ('te_ratings', 'peer_eval'),
      ('te_comments', 'peer_eval'), ('te_submissions', 'peer_eval'),
      ('te_notes', 'peer_eval'),
      -- Team files
      ('team_resources', 'team_files'), ('team_folders', 'team_files'),
      -- The basics: hand-ins follow their activity's bucket
      ('check_in_results', '')
    ) v(tbl, bucket)
  loop
    if to_regclass('public.' || t.tbl) is null then
      raise exception 'Missing table % -- run the earlier migrations first.', t.tbl;
    end if;
    execute format('drop trigger if exists trg_bucket_writes on public.%I', t.tbl);
    execute format(
      'create trigger trg_bucket_writes before insert or update or delete on public.%I '
      'for each row execute function guard_bucket_write(%L)', t.tbl, t.bucket);
  end loop;
end $$;

-- ------------------------------------------------------------------ files
-- The storage buckets students write, and whose files belong to a bucket.
-- The object name starts course/activity-or-files/result-or-team/ (0013,
-- 0015, 0017). Feedback images are staff's alone (0046).
create or replace function storage_writes_open(bucket text, oname text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when bucket in ('submissions', 'recordings') then
      (select bucket_writes_open(p.cid, p.aid, 'assignments')
         from bucket_row_place(jsonb_build_object('result_id', recording_result_id(oname))) p)
    when bucket = 'resources' then
      (select bucket_writes_open(p.cid, p.aid, 'team_files')
         from bucket_row_place(jsonb_build_object('team_id', resource_team_id(oname))) p)
    else true
  end;
$$;
revoke all on function storage_writes_open(text, text) from public, anon;
grant execute on function storage_writes_open(text, text) to authenticated;

-- Restrictive: they narrow what the existing storage policies allow, and
-- never widen it.
drop policy if exists "bucket off: no uploads" on storage.objects;
create policy "bucket off: no uploads" on storage.objects
  as restrictive for insert to authenticated
  with check (storage_writes_open(bucket_id, name));

drop policy if exists "bucket off: no file deletes" on storage.objects;
create policy "bucket off: no file deletes" on storage.objects
  as restrictive for delete to authenticated
  using (storage_writes_open(bucket_id, name));
