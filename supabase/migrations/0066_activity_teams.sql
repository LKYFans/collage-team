-- 0066: teams for one activity.
--
-- Run in Supabase → SQL Editor, after 0065. Safe to re-run.
--
-- THE NEED. Form teams always made the class's teams: the new set became
-- courses.current_team_set_id and stayed until the next one. An instructor
-- also wants teams for a single activity (a lab in pairs, a review in fours)
-- without touching the teams the class works in before and after it.
--
-- THE SHAPE. One column, the activity-level twin of 0045's
-- courses.current_team_set_id:
--
--   activities.team_set_id   the set this activity's teams come from, when it
--                            has its own. Null, the default, is the class's
--                            teams. Deleting the set nulls it, which hands
--                            the activity back to the class's teams.
--
-- One rule, everywhere an activity's teams are read: its frozen roster (0045)
-- when it has one, else its own set, else the class's set in use. Frozen
-- still wins, so once anything is recorded on the activity its teams are
-- locked whatever this column says later, and no trigger needs to guard it.
--
--   activity_team_set(aid)   own set, else the class's set in use
--
-- start_live_team, te_team_of, save_team_eval and score_team_eval read the
-- class's set when nothing is frozen; each is redefined here, unchanged but for
-- that lookup. freeze_activity_roster (0045) already freezes from the set of
-- the team a mark was written against, which for an activity with its own set
-- is its own set.
--
-- A set made for an activity (team_sets.activity_id) is never the class's
-- teams. default_team_set (0065) fell back to the newest set when a course had
-- no whole-session one, so the first set made for an activity on a course
-- without class teams became the class's teams. It now picks only from
-- whole-session sets. No live course has a set labelled for an activity, so no
-- class changes teams when this runs.
--
-- The team log (0065) is unchanged: an activity's own set is never the set in
-- use, so nothing is logged for it there. The app counts an activity's teams
-- as worked together once they are frozen, from activity_rosters.

do $$
begin
  if to_regprocedure('public.default_team_set(uuid)') is null
     or to_regclass('public.team_stints') is null then
    raise exception 'Missing default_team_set or team_stints -- run 0065 before this file.';
  end if;
  if to_regprocedure('public.te_team_of(uuid, uuid)') is null
     or to_regprocedure('public.start_live_team(uuid)') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'te_settings'
                       and column_name = 'late_on') then
    raise exception 'Missing team evaluations or live questions -- run every migration through 0065 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------------ column
alter table activities
  add column if not exists team_set_id uuid references team_sets(id) on delete set null;

create index if not exists idx_activities_team_set on activities (team_set_id)
  where team_set_id is not null;

-- The set has to be one of the activity's course's. The definer functions
-- below read its members for whoever calls them, so a set from another
-- course would hand that course's students to this one.
create or replace function guard_activity_team_set() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.team_set_id is not null and not exists (
    select 1 from team_sets ts where ts.id = new.team_set_id and ts.course_id = new.course_id)
  then
    raise exception 'That team set belongs to another course';
  end if;
  return new;
end $$;

revoke all on function guard_activity_team_set() from public, anon, authenticated;

drop trigger if exists trg_guard_activity_team_set on activities;
create trigger trg_guard_activity_team_set
  before insert or update of team_set_id, course_id on activities
  for each row execute function guard_activity_team_set();

-- ------------------------------------------------------------------ helper
/** The set an activity's teams come from until they are frozen. */
create or replace function activity_team_set(aid uuid) returns uuid
language sql stable set search_path = public as $$
  select coalesce(a.team_set_id, c.current_team_set_id)
    from activities a
    join courses c on c.id = a.course_id
   where a.id = aid;
$$;

revoke all on function activity_team_set(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------- the class's set
create or replace function default_team_set(cid uuid) returns uuid
language sql stable set search_path = public as $$
  select s.id from team_sets s where s.course_id = cid and s.activity_id is null
   order by s.created_at, s.id limit 1;
$$;

revoke all on function default_team_set(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------- live (0047)
/**
 * Start team mode. Freezes the activity's teams (its own set, else the
 * class's) onto it if nothing has frozen it yet; the state row is locked FOR UPDATE so an own
 * answer still being saved lands before this, not after.
 */
create or replace function start_live_team(aid uuid) returns live_state
language plpgsql security definer set search_path = public as $$
declare
  st live_state;
  set_id uuid;
begin
  if not can_run_checkins_course(activity_course(aid)) then
    raise exception 'Only the instructor, or a TF who runs check-ins, can start team mode';
  end if;
  select * into st from live_state where activity_id = aid for update;
  if st is null then
    raise exception 'That isn''t a live questions activity';
  end if;
  if st.phase <> 'individual' then
    raise exception 'Team mode has already started';
  end if;

  if not exists (select 1 from activity_rosters where activity_id = aid) then
    set_id := activity_team_set(aid);
    if set_id is null then
      raise exception 'Form teams on the Teams page first';
    end if;
    insert into activity_rosters (activity_id, team_id, student_id)
    select aid, tm.team_id, tm.student_id
      from teams t
      join team_members tm on tm.team_id = t.id
     where t.team_set_id = set_id
    on conflict (activity_id, student_id) do nothing;
  end if;

  perform set_config('live.phase_change', 'on', true);
  update live_state
     set phase = 'team', team_started_at = now()
   where activity_id = aid
  returning * into st;
  perform set_config('live.phase_change', 'off', true);
  return st;
end $$;

-- ---------------------------------------------------- team evaluation (0058)
/**
 * The team this student evaluates on this activity: from its frozen roster
 * when it has one, otherwise from its own set, else the class's.
 */
create or replace function te_team_of(aid uuid, sid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from activity_rosters r where r.activity_id = aid)
      then (select r.team_id from activity_rosters r
             where r.activity_id = aid and r.student_id = sid)
    else (select tm.team_id
            from team_members tm
            join teams t on t.id = tm.team_id
           where t.team_set_id = activity_team_set(aid) and tm.student_id = sid
           order by t.position, t.id
           limit 1)
  end;
$$;

-- ------------------------------------------------------------ saving (0060)
/**
 * Save the caller's evaluation, whole: every rating and answer they have so
 * far replaces what was saved before. With `submit`, it must be complete, and
 * it's handed in — its notes to the instructor moved to te_notes without
 * the caller's name. Once handed in, nothing more is accepted (0060).
 *
 *   ratings:  [{"category_id": "...", "ratee_id": "...", "score": 1-5}]
 *   comments: [{"question_id": "...", "subject_id": "...", "body": "..."}]
 */
create or replace function save_team_eval(aid uuid, ratings jsonb, comments jsonb, submit boolean default false)
returns te_submissions
language plpgsql security definer set search_path = public as $$
declare
  sid      uuid := te_my_student(aid);
  tid      uuid;
  set_id   uuid;
  st       te_settings;
  sub      te_submissions;
  r        record;
  missing  int;
  aud      text;
begin
  if sid is null or not te_student_reads(aid) then
    raise exception 'That evaluation isn''t available';
  end if;
  select * into st from te_settings where activity_id = aid;
  if st.activity_id is null then
    raise exception 'That isn''t a team evaluation';
  end if;
  if jsonb_typeof(coalesce(ratings, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(comments, '[]'::jsonb)) <> 'array' then
    raise exception 'That evaluation can''t be saved';
  end if;

  -- One save at a time per student: two tabs would interleave their rows.
  perform pg_advisory_xact_lock(hashtextextended('te:' || aid::text || ':' || sid::text, 0));

  -- The teams are fixed the first time anyone saves.
  if not exists (select 1 from activity_rosters where activity_id = aid) then
    set_id := activity_team_set(aid);
    if set_id is not null then
      insert into activity_rosters (activity_id, team_id, student_id)
      select aid, tm.team_id, tm.student_id
        from teams t join team_members tm on tm.team_id = t.id
       where t.team_set_id = set_id
      on conflict (activity_id, student_id) do nothing;
    end if;
  end if;
  tid := te_team_of(aid, sid);
  if tid is null then
    raise exception 'You''re not on a team for this evaluation — ask your instructor to add you';
  end if;

  -- Handed in is final: no change to it, before the due date or after.
  if exists (select 1 from te_submissions where activity_id = aid and student_id = sid) then
    raise exception 'You''ve already submitted this evaluation, so it can''t be changed';
  end if;

  delete from te_ratings where activity_id = aid and rater_id = sid;
  delete from te_comments where activity_id = aid and author_id = sid;

  for r in
    select * from jsonb_to_recordset(coalesce(ratings, '[]'::jsonb))
      as x(category_id uuid, ratee_id uuid, score int)
  loop
    if not exists (select 1 from te_categories c where c.id = r.category_id and c.activity_id = aid) then
      raise exception 'That category isn''t on this evaluation';
    end if;
    if r.ratee_id is null or r.ratee_id not in (select te_team_members(aid, tid)) then
      raise exception 'You can only rate people on your team';
    end if;
    if r.score is null or r.score not between 1 and 5 then
      raise exception 'Ratings go from 1 to 5';
    end if;
    insert into te_ratings (activity_id, category_id, rater_id, ratee_id, score)
    values (aid, r.category_id, sid, r.ratee_id, r.score)
    on conflict (category_id, rater_id, ratee_id)
    do update set score = excluded.score, updated_at = now();
  end loop;

  for r in
    select * from jsonb_to_recordset(coalesce(comments, '[]'::jsonb))
      as x(question_id uuid, subject_id uuid, body text)
  loop
    if nullif(btrim(coalesce(r.body, '')), '') is null then
      continue;
    end if;
    aud := null;
    select q.audience into aud
      from te_questions q where q.id = r.question_id and q.activity_id = aid;
    if aud is null then
      raise exception 'That question isn''t on this evaluation';
    end if;
    if aud = 'peer' then
      if not st.peer_comments then
        raise exception 'This evaluation doesn''t ask about teammates';
      end if;
      if r.subject_id is null or r.subject_id = sid
         or r.subject_id not in (select te_team_members(aid, tid)) then
        raise exception 'You can only write about people on your team';
      end if;
    elsif r.subject_id is distinct from sid then
      -- A reflection is about themselves; a note is from them, filed the same way.
      raise exception 'That question is about you';
    end if;
    insert into te_comments (activity_id, question_id, author_id, subject_id, body)
    values (aid, r.question_id, sid, r.subject_id, btrim(r.body))
    on conflict (question_id, author_id, subject_id)
    do update set body = excluded.body, updated_at = now();
  end loop;

  if not submit then
    return null;
  end if;

  -- Complete: every person on the team rated in every category, every
  -- question about themselves answered, and — when the evaluation asks about
  -- teammates — every one about each teammate. A note is optional.
  select count(*) into missing
    from te_categories c
    cross join (select te_team_members(aid, tid) as id) m
   where c.activity_id = aid
     and not exists (
       select 1 from te_ratings x
        where x.category_id = c.id and x.rater_id = sid and x.ratee_id = m.id);
  if missing > 0 then
    raise exception 'Rate everyone in every category before you submit';
  end if;

  select count(*) into missing
    from te_questions q
    cross join (select te_team_members(aid, tid) as id) m
   where q.activity_id = aid
     and ((q.audience = 'self' and m.id = sid)
          or (q.audience = 'peer' and st.peer_comments and m.id <> sid))
     and not exists (
       select 1 from te_comments x
        where x.question_id = q.id and x.author_id = sid and x.subject_id = m.id);
  if missing > 0 then
    raise exception 'Answer every question before you submit';
  end if;

  -- The notes leave their writer behind: copied without author or time, and
  -- the drafts under the caller's name deleted.
  insert into te_notes (activity_id, question_id, body)
  select x.activity_id, x.question_id, x.body
    from te_comments x
    join te_questions q on q.id = x.question_id and q.audience = 'instructor'
   where x.activity_id = aid and x.author_id = sid;
  delete from te_comments x
   using te_questions q
   where q.id = x.question_id and q.audience = 'instructor'
     and x.activity_id = aid and x.author_id = sid;

  insert into te_submissions (activity_id, student_id) values (aid, sid)
  returning * into sub;
  return sub;
end $$;

-- ----------------------------------------------------------- scoring (0061)
/**
 * 0058's score_team_eval, with the late penalty in points: a late student's
 * grade is the sum of their category averages less late_points, never below
 * 0 — when late_on. Otherwise exactly as 0058 has it.
 */
create or replace function score_team_eval(aid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st         te_settings;
  total      numeric;
  indiv_id   uuid;
  releases   boolean;
  new_status text;
  set_id     uuid;
  n          int;
  unrated    int;
begin
  if not can_grade_course(activity_course(aid)) then
    raise exception 'Only someone who can grade this course can score it';
  end if;
  select * into st from te_settings where activity_id = aid for update;
  if st.activity_id is null then
    raise exception 'That isn''t a team evaluation';
  end if;
  select 5 * count(*) into total from te_categories where activity_id = aid;
  if total = 0 then
    raise exception 'Add a category before you score it';
  end if;

  select id into indiv_id from check_ins where activity_id = aid and kind = 'individual' limit 1;
  if indiv_id is null then
    insert into check_ins (activity_id, label, kind, scale, max_points, posted, position)
    values (aid, 'Individual', 'individual', 'points', total, true, 0)
    returning id into indiv_id;
  end if;
  update check_ins set scale = 'points', max_points = total where id = indiv_id;

  releases := can_release_check_in(indiv_id);
  new_status := case when releases then 'scored' else 'needs_review' end;
  if not releases and exists (
    select 1 from check_in_results r where r.check_in_id = indiv_id and r.status = 'scored') then
    raise exception 'Already released — only someone who can release grades can re-score it';
  end if;

  -- Whoever it was run with; before anyone has saved, the teams it would run with now.
  set_id := activity_team_set(aid);

  with grades as (
    select who.id as student_id, s.submitted_at,
           case when s.student_id is null then 0
                when g.points is null then null
                when st.late_on and te_is_late(aid, who.id) then greatest(0, round(g.points - st.late_points, 2))
                else round(g.points, 2) end as score
      from (
        select r.student_id as id from activity_rosters r where r.activity_id = aid
        union
        select tm.student_id from team_members tm join teams t on t.id = tm.team_id
         where t.team_set_id = set_id
           and not exists (select 1 from activity_rosters x where x.activity_id = aid)
      ) who
      left join te_submissions s on s.activity_id = aid and s.student_id = who.id
      -- The sum of their category averages, from teammates who submitted.
      left join lateral (
        select sum(a.avg) as points
          from (
            select avg(x.score)::numeric as avg
              from te_ratings x
             where x.activity_id = aid and x.ratee_id = who.id and x.rater_id <> who.id
               and exists (select 1 from te_submissions y
                            where y.activity_id = aid and y.student_id = x.rater_id)
             group by x.category_id
          ) a
      ) g on true
  ), written as (
    insert into check_in_results (check_in_id, subject_type, student_id, status, score, is_ci, ci_met, submitted_at)
    select indiv_id, 'student', g.student_id, new_status, g.score, false, true, g.submitted_at
      from grades g
     where g.score is not null
    on conflict (check_in_id, student_id) where subject_type = 'student'
    do update set
      score = excluded.score,
      is_ci = false,
      submitted_at = excluded.submitted_at,
      status = case when check_in_results.status = 'scored' then 'scored' else excluded.status end,
      updated_at = now()
    where check_in_results.status <> 'excused'
      and (check_in_results.status <> 'scored' or releases)
    returning 1
  )
  select (select count(*) from written), (select count(*) from grades where score is null)
    into n, unrated;

  perform set_config('te.scoring', 'on', true);
  update te_settings set scored_at = now() where activity_id = aid;
  perform set_config('te.scoring', 'off', true);

  return jsonb_build_object('students', n, 'status', new_status, 'unrated', unrated, 'out_of', total);
end $$;

-- create or replace keeps the grants each function had; said again so a
-- re-run leaves no doubt.
revoke all on function start_live_team(uuid) from public, anon;
grant execute on function start_live_team(uuid) to authenticated;
revoke all on function save_team_eval(uuid, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function save_team_eval(uuid, jsonb, jsonb, boolean) to authenticated;
revoke all on function score_team_eval(uuid) from public, anon, authenticated;
grant execute on function score_team_eval(uuid) to authenticated;
