-- Video activities: a team hands in a video for an activity in a week (0066).
--
-- Run in Supabase → SQL Editor, after 0065. Safe to re-run.
--
-- 0065 put videos on projects, so a teacher who wanted one made a Project.
-- Teachers think of it as an assignment, like Live questions or a Team
-- evaluation: something in a week, made from "+ Activity". So it becomes a
-- type of activity, 'video'. Each team hands in one video; one grader scores
-- it against the rubric, 1–5 per category; every member of the team gets the
-- team's total as their own grade, out of 5 × categories.
--
-- A video activity is two rows that never come apart:
--   activities  type 'video': its title, week, position, when students see it,
--               its due date and description, and its gradebook column
--   projects    activity_id set: its rubric (project_categories), the grading
--               (project_gradings, project_scores), the videos
--               (project_videos), the AI drafts (project_ai_reviews), and
--               released_at
-- The project is the one the grading screens built for 0059–0065 already
-- read, so they work on a video activity as they are.
--
-- What this file guarantees, because the app hiding a button is not a rule:
--   - Every video activity has exactly one project, made by the database when
--     the type becomes 'video', with the activity's title. Renaming the
--     activity renames it. Only the database makes one, and the project only
--     goes when the activity (or its course) does.
--   - A video activity's project takes a video and has one grader per team.
--   - Projects don't take videos on their own any more: no new standalone
--     project can be made to take one. The few made on this branch before
--     this file keep theirs; nothing is deleted.
--   - The activity is out of 5 × categories, and its gradebook column says
--     the same, however the rubric changes.
--   - A type can't change away from video once a team has handed one in or
--     been graded: that would strand both.
--   - A student hands a video in only once the activity is open to them.
--   - release_video is the one switch. On: students see their team's scores
--     and the graders' reasons (project_results, 0063) and each member of a
--     team with a done grading gets the team's total in the gradebook,
--     released. Off: both are taken back.
--   - While released, the gradebook follows the grading: a score changed,
--     a grading marked done or reopened, a category added or removed.
--   - Replacing a team's video keeps the old one handed in until the new one
--     is in its place, and a team's folder in the bucket holds two files at
--     most: its video and one on its way in.
--
-- Deleting: the activity takes its project and everything under it with it.
-- The video files are storage objects, which a cascade can't reach: the
-- storage policy (0065) finds a file's project through its row, so the app
-- removes the files first, while the rows are still there.

-- ---------------------------------------------------------------- prereqs
do $$
declare missing text;
begin
  select string_agg(want.fn, ', ' order by want.fn)
    into missing
    from (values
      ('can_add_project_video(uuid, uuid)'),
      ('project_results(uuid)'),
      ('project_current_set(uuid)'),
      ('project_owner(uuid)'),
      ('can_grade_course(uuid)'),
      ('can_release_check_in(uuid)'),
      ('activity_open(timestamp with time zone)'),
      ('recompute_result_score(uuid)'),
      ('my_course_ids()')
    ) as want(fn)
   where to_regprocedure('public.' || want.fn) is null;

  if missing is not null then
    raise exception
      'Missing functions (%) -- run every migration through 0065 before this file.',
      missing;
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'projects'
                    and column_name = 'takes_video') then
    raise exception 'Missing projects.takes_video -- run 0065 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------ the new type
-- Find whichever check on activities lists the types and replace it, by what
-- it says rather than by name (0047 explains why).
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
  check (type in ('challenge', 'combo', 'skills', 'amplify', 'live', 'teameval', 'video'));

-- ---------------------------------------------------------------- the link
alter table projects
  add column if not exists activity_id uuid references activities(id) on delete cascade;

-- Unique, so a video activity has one project, and the index ensure_video_project
-- names in its ON CONFLICT. NULLs don't collide: standalone projects are many.
create unique index if not exists projects_activity_idx on projects (activity_id);

-- A video activity's grading takes a video, from one grader per team.
alter table projects drop constraint if exists projects_activity_shape;
alter table projects
  add constraint projects_activity_shape
  check (activity_id is null or (takes_video and graders_per_team = 1));

-- --------------------------------------------------------------- helpers

/** A project's title from an activity's: 0059 keeps a project's to 1–200 characters. */
create or replace function video_project_title(t text) returns text
language sql immutable set search_path = public as $$
  select coalesce(nullif(left(btrim(coalesce(t, '')), 200), ''), 'Video');
$$;

/**
 * The gradebook column a video activity's grades go in: its individual
 * check-in, the first by position if there are somehow several. Null until
 * there is one (video_write_grades makes it).
 */
create or replace function video_check_in(aid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select ci.id from check_ins ci
   where ci.activity_id = aid and ci.kind = 'individual'
   order by ci.position, ci.created_at, ci.id
   limit 1;
$$;

/** Whether students can see this activity yet (0011). For the projects policy below. */
create or replace function video_activity_open(aid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from activities a where a.id = aid and activity_open(a.opens_at));
$$;

/**
 * Each student's grade on a video project: their team's total, the sum over
 * categories of the mean score over the team's done gradings — the rule the
 * staff's own screens use (teamResult, src/projects/model.ts). One row per
 * student on a team of the set the project grades with at least one done
 * grading; nobody else. A student on two teams of that set is judged with
 * the first, as my_project_team (0065) has it.
 */
create or replace function video_grades(pid uuid)
returns table (student_id uuid, score numeric)
language sql stable security definer set search_path = public as $$
  with members as (
    select distinct on (tm.student_id) tm.student_id, t.id as team_id
      from projects p
      join teams t on t.team_set_id = p.team_set_id
      join team_members tm on tm.team_id = t.id
     where p.id = pid
     order by tm.student_id, t.position, t.id
  ), totals as (
    select a.team_id, round(sum(a.mean), 2) as score
      from (
        select x.team_id, avg(x.score)::numeric as mean
          from project_scores x
          join project_gradings g
            on g.project_id = x.project_id and g.team_id = x.team_id and g.slot = x.slot
         where x.project_id = pid and g.done_at is not null and x.score is not null
         group by x.team_id, x.category_id
      ) a
     group by a.team_id
  )
  select m.student_id, t.score from members m join totals t on t.team_id = m.team_id;
$$;

-- ------------------------------------------- a video activity's project
-- Made when the type becomes 'video', on insert or on a later change: the app
-- makes an activity first and sets its type after. Changing the type away and
-- back finds the project already there, rubric and all.
create or replace function ensure_video_project() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'video' then
    insert into projects (course_id, title, graders_per_team, takes_video, activity_id)
    values (new.course_id, video_project_title(new.title), 1, true, new.id)
    on conflict (activity_id) do nothing;
    perform video_sync_points(new.id);
  end if;
  return null;
end $$;

-- Turning a video activity into something else would strand the videos and
-- the grades given for them.
create or replace function guard_video_type() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.type = 'video' and new.type is distinct from 'video'
     and exists (
       select 1 from projects p
        where p.activity_id = old.id
          and (exists (select 1 from project_videos v where v.project_id = p.id)
               or exists (select 1 from project_gradings g where g.project_id = p.id))) then
    raise exception 'Teams have handed in videos or been graded on this one, so it has to stay a video activity';
  end if;
  return new;
end $$;

-- The activity owns the title; its project carries a copy for the screens
-- that read projects.
create or replace function video_sync_title() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update projects set title = video_project_title(new.title)
   where activity_id = new.id
     and title is distinct from video_project_title(new.title);
  return null;
end $$;

/**
 * A video activity is out of 5 per category, on the activity and on its
 * gradebook column, so every place that shows what it's out of agrees with
 * the grade. Nothing for an activity that is no longer a video.
 */
create or replace function video_sync_points(aid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare pts int;
begin
  if not exists (select 1 from activities a where a.id = aid and a.type = 'video') then
    return;
  end if;
  select 5 * count(c.id) into pts
    from projects p left join project_categories c on c.project_id = p.id
   where p.activity_id = aid;
  update activities set points_total = pts
   where id = aid and points_total is distinct from pts;
  update check_ins set max_points = pts
   where id = video_check_in(aid) and max_points is distinct from pts;
end $$;

drop trigger if exists trg_ensure_video_project on activities;
create trigger trg_ensure_video_project
  after insert or update of type on activities
  for each row execute function ensure_video_project();

drop trigger if exists trg_guard_video_type on activities;
create trigger trg_guard_video_type
  before update of type on activities
  for each row execute function guard_video_type();

drop trigger if exists trg_video_sync_title on activities;
create trigger trg_video_sync_title
  after update of title on activities
  for each row execute function video_sync_title();

-- ------------------------------------------------- the project's own rules
/**
 * 0059's guard_project, with one more kind of inner write: release_video,
 * which a TF may run when the course lets TFs release (0055), setting
 * released_at on a project only the owner may otherwise change. Everything
 * else is as 0059 has it.
 */
create or replace function guard_project() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  -- Written from inside another trigger or a foreign-key action: the first
  -- grade fixing the teams, or the team set being deleted. Those carry their
  -- own caller's permission, and a deleted set is not the project changing
  -- its mind. Or by release_video, which checked its caller itself. Never
  -- null: an unset setting reads as null, and `not null` would let anyone by.
  inner_write boolean := pg_trigger_depth() > 1
                         or coalesce(current_setting('video.releasing', true), '') = 'on';
begin
  -- RLS refuses anyone else too, but only after this trigger has run, and its
  -- messages would tell a stranger things about a course they can't see. No
  -- signed-in user at all is the SQL editor or the service role, which RLS
  -- doesn't apply to either: maintenance, not a stranger.
  if auth.uid() is not null and not inner_write and not project_owner(new.course_id) then
    raise exception 'Only the instructor can change a project';
  end if;
  if tg_op = 'UPDATE' and new.course_id is distinct from old.course_id then
    raise exception 'A project can''t move to another course';
  end if;
  if new.team_set_id is not null and not exists (
    select 1 from team_sets s where s.id = new.team_set_id and s.course_id = new.course_id)
  then
    raise exception 'Those teams aren''t on this project''s course';
  end if;
  if tg_op = 'UPDATE'
     and not inner_write
     and old.team_set_id is not null
     and new.team_set_id is distinct from old.team_set_id
     and exists (select 1 from project_gradings g where g.project_id = old.id) then
    raise exception 'Teams have been graded on this project, so it keeps the teams it has';
  end if;
  new.title := btrim(new.title);
  new.updated_at := now();
  return new;
end $$;

/**
 * Which activity a project belongs to is the database's to say: it links one
 * when it makes it (ensure_video_project) and never moves it. A linked project
 * goes when its activity does, not on its own. And a project on its own no
 * longer takes a video: that is a video activity now.
 *
 * Inner writes (another trigger, a cascade) and maintenance (no signed-in
 * user) pass, as in guard_project. Only the move is refused to everyone.
 */
create or replace function guard_project_link() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  outside boolean := auth.uid() is not null and pg_trigger_depth() <= 1;
begin
  if tg_op = 'DELETE' then
    if old.activity_id is not null and outside then
      raise exception 'This is a video activity''s grading: delete the activity instead';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' and new.activity_id is not null and outside then
    raise exception 'A video activity makes its own project';
  end if;
  if tg_op = 'UPDATE' and new.activity_id is distinct from old.activity_id then
    raise exception 'A project can''t move to another activity';
  end if;
  -- Turning it on, not having it: standalone video projects made before this
  -- file still save.
  if new.activity_id is null and new.takes_video and auth.uid() is not null
     and (tg_op = 'INSERT' or not old.takes_video) then
    raise exception 'Teams hand in videos on a video activity now: add one with "+ Activity" in a week';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_project_link on projects;
create trigger trg_guard_project_link
  before insert or update or delete on projects
  for each row execute function guard_project_link();

-- ------------------------------------------------------ the rubric's points
create or replace function video_categories_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := coalesce(new.project_id, old.project_id);
  aid uuid;
begin
  -- A cascade from deleting the project: nothing left to keep in step.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  select p.activity_id into aid from projects p where p.id = pid;
  if aid is null then
    return null;
  end if;
  perform video_sync_points(aid);
  -- A category taken out takes its scores with it, as a cascade, which the
  -- grading triggers below leave alone: the totals change here.
  if tg_op = 'DELETE' then
    perform video_follow_grading(pid);
  end if;
  return null;
end $$;

drop trigger if exists trg_video_categories_changed on project_categories;
create trigger trg_video_categories_changed
  after insert or delete on project_categories
  for each row execute function video_categories_changed();

-- ------------------------------------------------ video grades stay put
-- recompute_result_score as 0058 left it, with video activities in the early
-- return beside live questions and team evaluations: video_write_grades
-- writes these, and there are no rubric deductions to take from them. Without
-- it, the points total changing with the rubric would reset every video
-- grade to full marks.
create or replace function recompute_result_score(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  total numeric;
  taken numeric;
begin
  if exists (
    select 1 from check_in_results r
      join check_ins ci on ci.id = r.check_in_id
      join activities a on a.id = ci.activity_id
     where r.id = rid and a.type in ('live', 'teameval', 'video'))
  then
    return;
  end if;

  select a.points_total
    into total
    from check_in_results r
    join check_ins ci on ci.id = r.check_in_id
    join activities a on a.id = ci.activity_id
   where r.id = rid;

  if total is null then
    return;
  end if;

  select coalesce(sum(ri.deduction), 0)
    into taken
    from submission_marks m
    join rubric_items ri on ri.id = m.rubric_item_id
   where m.result_id = rid;

  update check_in_results
     set score = greatest(total - taken, 0),
         updated_at = now()
   where id = rid;
end $$;

-- ------------------------------------------------------------ the gradebook
/**
 * Write a video project's grades into its activity's gradebook column,
 * released: each member of a team with a done grading gets the team's total
 * (video_grades). Whoever has a released grade here and no longer should —
 * their team's grading reopened, or they left the team — has it taken back
 * to 'needs_review', as release_video's off does: hidden, not deleted.
 * An excused student stays excused.
 *
 * Internal. It checks nobody: release_video and the triggers below do, and
 * the gradebook's own guards (0025, 0044, 0055) still run on every row it
 * writes, as the caller.
 */
create or replace function video_write_grades(pid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  aid   uuid;
  total int;
  ciid  uuid;
begin
  select p.activity_id into aid from projects p where p.id = pid;
  if aid is null then
    return;
  end if;
  select 5 * count(*) into total from project_categories where project_id = pid;

  ciid := video_check_in(aid);
  if ciid is null then
    insert into check_ins (activity_id, label, kind, scale, max_points, posted, position)
    values (aid, 'Individual', 'individual', 'points', total, true, 0)
    returning id into ciid;
  else
    -- Only when it differs: a TF may not change a check-in (0010), and this
    -- runs as whoever graded.
    update check_ins set scale = 'points', max_points = total
     where id = ciid and (scale, max_points) is distinct from ('points', total);
  end if;

  insert into check_in_results (check_in_id, subject_type, student_id, status, score, is_ci, ci_met)
  select ciid, 'student', g.student_id, 'scored', g.score, false, true
    from video_grades(pid) g
  on conflict (check_in_id, student_id) where subject_type = 'student'
  do update set
    score = excluded.score,
    status = 'scored',
    is_ci = false,
    ci_met = true,
    updated_at = now()
  where check_in_results.status <> 'excused'
    -- Unchanged rows are left alone, so a grade nobody touched is not
    -- rewritten under whoever saved something else.
    and (check_in_results.status, check_in_results.score, check_in_results.is_ci, check_in_results.ci_met)
        is distinct from ('scored', excluded.score, false, true);

  update check_in_results r
     set status = 'needs_review', updated_at = now()
   where r.check_in_id = ciid
     and r.subject_type = 'student'
     and r.status = 'scored'
     and r.student_id not in (select g.student_id from video_grades(pid) g);
end $$;

/**
 * Write the grades again if this project's results are out. The project row
 * is read FOR SHARE: a grading saved while release_video runs either waits
 * for it and then sees the release, or holds release_video until it commits
 * and is seen by it. Without the lock each could miss the other, and a done
 * grading would be released with no grade in the gradebook.
 */
create or replace function video_follow_grading(pid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare live boolean;
begin
  select p.released_at is not null into live
    from projects p
    join activities a on a.id = p.activity_id and a.type = 'video'
   where p.id = pid
     for share of p;
  if coalesce(live, false) then
    -- The release was decided by someone allowed to make it (release_video).
    -- A grader who saves afterwards is following it, not releasing anew, so
    -- guard_release lets these rows through whoever that grader is.
    perform set_config('video.following', 'on', true);
    perform video_write_grades(pid);
    perform set_config('video.following', 'off', true);
  end if;
end $$;

/**
 * 0055's guard, plus one way through: a released video activity's grades
 * written by video_follow_grading. Without it, a TF on a course that keeps
 * releasing to the instructor could not mark a grading done once the results
 * were out ("Only the instructor can release a grade"). The flag is
 * transaction-local and set only there, and it only opens this activity
 * type's own column; every other grade is guarded exactly as before.
 */
create or replace function guard_release() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if can_release_check_in(new.check_in_id) then
    return new;
  end if;

  if coalesce(current_setting('video.following', true), '') = 'on'
     and exists (select 1 from check_ins c join activities a on a.id = c.activity_id
                  where c.id = new.check_in_id and a.type = 'video') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'scored' then
      raise exception 'Only the instructor can release a grade - send it for review instead';
    end if;
    return new;
  end if;

  if new.status = 'scored' and old.status is distinct from 'scored' then
    raise exception 'Only the instructor can release a grade - send it for review instead';
  end if;
  if old.status = 'scored' then
    if new.status is distinct from 'scored' then
      raise exception 'Only the instructor can take back a released grade';
    end if;
    if new.is_ci is distinct from old.is_ci or new.ci_met is distinct from old.ci_met then
      raise exception 'Only the instructor can change a released grade';
    end if;
  end if;

  return new;
end $$;

create or replace function video_grading_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- A cascade — the team, the category or the project going — is not a
  -- grader changing a grade; the category trigger above covers its case.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  perform video_follow_grading(coalesce(new.project_id, old.project_id));
  return null;
end $$;

drop trigger if exists trg_video_gradings_follow on project_gradings;
create trigger trg_video_gradings_follow
  after insert or update or delete on project_gradings
  for each row execute function video_grading_changed();

drop trigger if exists trg_video_scores_follow on project_scores;
create trigger trg_video_scores_follow
  after insert or update or delete on project_scores
  for each row execute function video_grading_changed();

/**
 * Release a video activity's results, or take them back: the one switch.
 *
 *   on   students see their team's scores and the graders' reasons
 *        (projects.released_at, read by project_results), and each member
 *        of a team with a done grading gets the team's total in the
 *        gradebook, released
 *   off  released_at cleared, and those grades back to 'needs_review': the
 *        student no longer sees them and the Canvas export leaves them blank
 *
 * Whoever may release a check-in on the course (0055): the owner, or a TF who
 * may grade when the course lets TFs release.
 */
create or replace function release_video(aid uuid, released boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  cid uuid;
  pid uuid;
begin
  select a.course_id, p.id into cid, pid
    from activities a join projects p on p.activity_id = a.id
   where a.id = aid and a.type = 'video';
  -- One message for missing, not a video, and not yours: a stranger learns nothing.
  if pid is null
     or not (project_owner(cid)
             or (can_grade_course(cid)
                 and exists (select 1 from courses c where c.id = cid and c.tf_can_release))) then
    raise exception 'You can''t release this video activity''s results';
  end if;
  if released and not exists (select 1 from project_categories c where c.project_id = pid) then
    raise exception 'Add a category to the rubric before you release results';
  end if;

  -- First, and as an update: it holds the row until this commits, so a grade
  -- saved meanwhile waits and then sees the release (video_follow_grading).
  perform set_config('video.releasing', 'on', true);
  update projects
     set released_at = case when released then coalesce(released_at, now()) end
   where id = pid;
  perform set_config('video.releasing', 'off', true);

  if released then
    perform video_write_grades(pid);
  else
    update check_in_results
       set status = 'needs_review', updated_at = now()
     where check_in_id = video_check_in(aid)
       and subject_type = 'student'
       and status = 'scored';
  end if;
end $$;

-- ------------------------------------------------------------- uploads
/**
 * 0065's, with a video activity's own rule: its students hand a video in once
 * the activity is open to them, and only while it is a video activity. Staff
 * adding a team's file for them don't wait. Everything else as 0065 has it.
 */
create or replace function can_add_project_video(pid uuid, tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select pid is not null and tid is not null
     and exists (
       select 1 from projects p
         left join activities a on a.id = p.activity_id
        where p.id = pid and p.takes_video
          and (p.activity_id is null
               or (a.type = 'video'
                   and (activity_open(a.opens_at) or can_grade_course(p.course_id)))))
     and project_has_team(pid, tid)
     and (on_project_team(pid, tid) or can_grade_course(project_course(pid)));
$$;

-- ------------------------------------------------------------------- reads
-- 0063's, with a video activity's project hidden from its students until the
-- activity is open to them (0011): its title is the activity's.
drop policy if exists "students read projects" on projects;
create policy "students read projects" on projects
  for select to authenticated
  using (course_id in (select my_course_ids())
         and (activity_id is null or video_activity_open(activity_id)));

-- --------------------------------------------------------------- backfill
-- A re-run puts back a project any video activity is missing (none should be).
insert into projects (course_id, title, graders_per_team, takes_video, activity_id)
select a.course_id, video_project_title(a.title), 1, true, a.id
  from activities a
 where a.type = 'video'
on conflict (activity_id) do nothing;

do $$
declare r record;
begin
  for r in select id from activities where type = 'video' loop
    perform video_sync_points(r.id);
  end loop;
end $$;

-- ---------------------------------------------------------------- grants
-- release_video is the only door. The policy helper runs as the caller, so the
-- caller needs it. Everything else is for nobody to call.
revoke all on function
  video_project_title(text), video_check_in(uuid), video_activity_open(uuid),
  video_grades(uuid), ensure_video_project(), guard_video_type(), video_sync_title(),
  video_sync_points(uuid), guard_project(), guard_project_link(), video_categories_changed(),
  video_write_grades(uuid), video_follow_grading(uuid), video_grading_changed(),
  release_video(uuid, boolean), can_add_project_video(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  release_video(uuid, boolean), video_activity_open(uuid), can_add_project_video(uuid, uuid)
  to authenticated;

-- ------------------------------------------------ replacing a team's video
-- 0065 replaced a video by removing it and adding another. If the new upload
-- then failed (the network, the size limit, the activity hidden again), the
-- team had nothing handed in. Now the new file goes up beside the old one,
-- and replace_project_video moves the row onto it in one statement: until it
-- runs, the old video is what's handed in. The old file goes last.
--
-- The row is still never edited in place: there is no UPDATE grant on
-- project_videos, so this function is the only way a row moves, and it moves
-- only to a new object. No object is ever overwritten: there is no UPDATE
-- policy on the bucket.
--
-- That needs room for two files in a team's folder: the video and one on its
-- way in. And no more: 0065 checked only that a file went into the caller's
-- team folder, so a team member could fill the bucket with files no row
-- names. The folder now holds two objects at most, for everyone. A file left
-- behind by a replace that stopped halfway is a stray: project_video_strays
-- names them, and the app clears them before the next upload and when a
-- project is deleted.

/**
 * How many objects a team's folder holds. For the bucket's insert policy:
 * a policy on storage.objects that read storage.objects itself would recurse,
 * so this reads it as its owner. 0 for anyone who can't watch the team's videos.
 */
create or replace function project_video_count(pid uuid, tid uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from storage.objects o
   where o.bucket_id = 'project-videos'
     and o.name like pid::text || '/' || tid::text || '%'
     and can_read_project_video(pid, tid);
$$;

/**
 * The objects in a project's folders (one team's, given tid) that no row
 * names: what an upload or a replace that stopped halfway left behind. Only
 * the ones the caller may remove.
 */
create or replace function project_video_strays(pid uuid, tid uuid default null) returns setof text
language sql stable security definer set search_path = public as $$
  select o.name from storage.objects o
   where o.bucket_id = 'project-videos'
     and o.name like pid::text || '/' || coalesce(tid::text, '') || '%'
     and can_remove_project_video(pid, project_video_id(o.name, 2))
     and not exists (select 1 from project_videos v where v.path = o.name);
$$;

/**
 * Move a team's row from the video it names to one the caller has already
 * uploaded into the team's folder, and return it. Whoever could take the old
 * one back and hand a new one in may: a team member until grading starts and
 * while they could hand one in at all, the staff always. Only while the row
 * still names old_path, so two teammates replacing at once can't both win.
 * Removing the old file is the caller's job, after this.
 */
create or replace function replace_project_video(
  pid uuid, tid uuid, old_path text, new_path text,
  new_mime text, new_size bigint, new_duration numeric
) returns project_videos
language plpgsql security definer set search_path = public as $$
declare v project_videos;
begin
  -- First, so a stranger learns nothing about the project from what follows.
  if not can_read_project_video(pid, tid) then
    raise exception 'You can''t add a video for that team';
  end if;
  if not can_remove_project_video(pid, tid) then
    raise exception 'This video can''t be replaced now: grading has started on it. Ask your instructor.';
  end if;
  if not can_add_project_video(pid, tid) then
    raise exception 'You can''t add a video for that team';
  end if;
  if new_path is not distinct from old_path then
    raise exception 'That is the video already handed in';
  end if;
  if not exists (select 1 from storage.objects o
                  where o.bucket_id = 'project-videos' and o.name = new_path) then
    raise exception 'The new video didn''t finish uploading. Try again.';
  end if;

  update project_videos
     set path = new_path, mime = new_mime, size_bytes = new_size, duration_s = new_duration,
         uploaded_by = coalesce(auth.uid(), uploaded_by), created_at = now()
   where project_id = pid and team_id = tid and path = old_path
  returning * into v;
  if not found then
    raise exception 'Your team''s video changed while this one was uploading. Reload to see it.';
  end if;
  return v;
end $$;

drop policy if exists "add project video objects" on storage.objects;
create policy "add project video objects" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'project-videos'
     and can_add_project_video(project_video_id(name, 1), project_video_id(name, 2))
     and project_video_count(project_video_id(name, 1), project_video_id(name, 2)) < 2);

revoke all on function
  project_video_count(uuid, uuid), project_video_strays(uuid, uuid),
  replace_project_video(uuid, uuid, text, text, text, bigint, numeric)
  from public, anon, authenticated;
grant execute on function
  project_video_count(uuid, uuid), project_video_strays(uuid, uuid),
  replace_project_video(uuid, uuid, text, text, text, bigint, numeric)
  to authenticated;
