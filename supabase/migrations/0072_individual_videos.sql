-- 0072: a video activity each student hands in on their own.
--
-- Run in Supabase → SQL Editor, after 0071. Safe to re-run.
--
-- THE NEED. A video activity (0066) took one video per team. An instructor
-- also sets a video each student records alone: a reflection, a pitch, a
-- worked problem. That is the same activity with a different answer to "who
-- hands it in".
--
-- THE SHAPE. Everything under a video activity is kept per team: the video
-- (project_videos), the grading (project_gradings, project_scores), the AI
-- draft (project_ai_reviews), the results a student reads (project_results)
-- and the gradebook rule (video_grades). So an individual one is not a second
-- copy of all that keyed by student. It is the same rows over teams of one:
--
--   projects.individual   each student hands in their own video
--   team_sets.solo        a set the database made for such an activity: one
--                         team per student on the course, named for them. It
--                         belongs to the activity (team_sets.activity_id), so
--                         it is never the class's teams (0068), and the app
--                         leaves it out of every list of teams.
--
-- The project names that set (projects.team_set_id) from the moment it
-- becomes individual, so every rule 0059–0066 wrote reads it as it is: a
-- student adds and reads only their own video, a grader scores each student,
-- and each student's gradebook grade is their own total.
--
-- What this file guarantees:
--   - set_video_individual is the one switch, the course owner's. It is
--     refused once anything has been handed in or graded: those rows name
--     teams, and switching would strand them.
--   - Whoever joins the course later gets their team of one in every such
--     activity; a student renamed is renamed there; a student removed takes
--     their team, and what hung on it, with them.
--   - A solo set goes only with its activity or through the switch.
--   - The class's teams are never a solo set (project_current_set).

do $$
begin
  if to_regprocedure('public.release_video(uuid, boolean)') is null
     or to_regprocedure('public.project_owner(uuid)') is null then
    raise exception 'Missing video activities -- run every migration through 0071 before this file.';
  end if;
end $$;

-- ----------------------------------------------------------------- columns
alter table projects  add column if not exists individual boolean not null default false;
alter table team_sets add column if not exists solo       boolean not null default false;

alter table projects drop constraint if exists projects_individual_shape;
alter table projects
  add constraint projects_individual_shape check (not individual or activity_id is not null);

alter table team_sets drop constraint if exists team_sets_solo_shape;
alter table team_sets
  add constraint team_sets_solo_shape check (not solo or activity_id is not null);

-- One per activity.
create unique index if not exists team_sets_solo_idx on team_sets (activity_id) where solo;

-- ------------------------------------------------------- the class's teams
-- 0059's, with solo sets left out of the last resort: on a course with no
-- teams at all, the newest set would otherwise be an individual video's.
create or replace function project_current_set(cid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.id from courses c join team_sets s on s.id = c.current_team_set_id
      where c.id = cid),
    (select s.id from team_sets s where s.course_id = cid and s.activity_id is null
      order by s.created_at, s.id limit 1),
    (select s.id from team_sets s where s.course_id = cid and not s.solo
      order by s.created_at desc, s.id desc limit 1));
$$;

-- ------------------------------------------------------------ teams of one
/** Give every student on the set's course who has no team in it a team of their own. */
create or replace function video_solo_fill(set_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  s   record;
  tid uuid;
begin
  for s in
    select st.id, st.name, st.position
      from team_sets ts
      join students st on st.course_id = ts.course_id
     where ts.id = set_id and ts.solo
       and not exists (
         select 1 from team_members tm join teams t on t.id = tm.team_id
          where t.team_set_id = ts.id and tm.student_id = st.id)
     order by st.position, st.created_at, st.id
  loop
    insert into teams (team_set_id, name, position)
    values (set_id, coalesce(nullif(btrim(s.name), ''), 'Student'), s.position)
    returning id into tid;
    insert into team_members (team_id, student_id) values (tid, s.id);
  end loop;
end $$;

create or replace function video_solo_student_added() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from team_sets where course_id = new.course_id and solo loop
    perform video_solo_fill(r.id);
  end loop;
  return null;
end $$;

create or replace function video_solo_student_renamed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update teams t
     set name = coalesce(nullif(btrim(new.name), ''), 'Student')
    from team_members tm, team_sets ts
   where tm.team_id = t.id and tm.student_id = new.id
     and ts.id = t.team_set_id and ts.solo;
  return null;
end $$;

-- Before, while the membership still says whose team it is.
create or replace function video_solo_student_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from teams t
   using team_members tm, team_sets ts
   where tm.team_id = t.id and tm.student_id = old.id
     and ts.id = t.team_set_id and ts.solo;
  return old;
end $$;

drop trigger if exists trg_video_solo_student_added on students;
create trigger trg_video_solo_student_added
  after insert on students
  for each row execute function video_solo_student_added();

drop trigger if exists trg_video_solo_student_renamed on students;
create trigger trg_video_solo_student_renamed
  after update of name on students
  for each row when (old.name is distinct from new.name)
  execute function video_solo_student_renamed();

drop trigger if exists trg_video_solo_student_removed on students;
create trigger trg_video_solo_student_removed
  before delete on students
  for each row execute function video_solo_student_removed();

-- ------------------------------------------------------------------ guards
-- Both columns are the switch's to write. Inner writes (a cascade, another
-- trigger) and maintenance (no signed-in user) pass, as in 0066's guards.
create or replace function guard_project_individual() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  switching boolean := coalesce(current_setting('video.solo', true), '') = 'on';
begin
  if auth.uid() is null or pg_trigger_depth() > 1 or switching then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.individual then
      raise exception 'A video activity is made individual from its own page';
    end if;
  elsif new.individual is distinct from old.individual
        or (old.individual and new.team_set_id is distinct from old.team_set_id) then
    raise exception 'Who hands in a video is changed from the activity''s own page';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_project_individual on projects;
create trigger trg_guard_project_individual
  before insert or update on projects
  for each row execute function guard_project_individual();

create or replace function guard_solo_team_set() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  switching boolean := coalesce(current_setting('video.solo', true), '') = 'on';
  outside   boolean := auth.uid() is not null and pg_trigger_depth() <= 1 and not switching;
begin
  if not outside then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.solo then
      raise exception 'These are an individual video activity''s students, not teams to delete';
    end if;
    return old;
  end if;
  if new.solo or (tg_op = 'UPDATE' and old.solo) then
    raise exception 'An individual video activity keeps its own list of students';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_solo_team_set on team_sets;
create trigger trg_guard_solo_team_set
  before insert or update or delete on team_sets
  for each row execute function guard_solo_team_set();

-- The activity going takes its solo set with it. team_sets.activity_id only
-- nulls on delete, which would leave the set behind as a set of class teams.
create or replace function video_solo_activity_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from team_sets where activity_id = old.id and solo;
  return old;
end $$;

drop trigger if exists trg_video_solo_activity_removed on activities;
create trigger trg_video_solo_activity_removed
  before delete on activities
  for each row execute function video_solo_activity_removed();

-- -------------------------------------------------------------- the switch
/**
 * Make a video activity one each student hands in alone, or one each team
 * hands in. The course owner's, and only before anything is handed in or
 * graded.
 */
create or replace function set_video_individual(aid uuid, make_individual boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  cid uuid;
  pid uuid;
  was boolean;
  sid uuid;
begin
  select a.course_id, p.id, p.individual into cid, pid, was
    from activities a join projects p on p.activity_id = a.id
   where a.id = aid and a.type = 'video';
  -- One message for missing, not a video, and not yours.
  if pid is null or not project_owner(cid) then
    raise exception 'You can''t change this video activity';
  end if;
  if was = make_individual then
    return;
  end if;
  if exists (select 1 from project_videos v where v.project_id = pid)
     or exists (select 1 from project_gradings g where g.project_id = pid) then
    raise exception 'Videos have been handed in or graded on this one, so who hands in can''t change now';
  end if;

  perform set_config('video.solo', 'on', true);
  if make_individual then
    select id into sid from team_sets where activity_id = aid and solo;
    if sid is null then
      insert into team_sets (course_id, activity_id, name, team_size, solo)
      values (cid, aid, 'Each student', 1, true)
      returning id into sid;
    end if;
    perform video_solo_fill(sid);
    update projects set individual = true, team_set_id = sid where id = pid;
  else
    update projects set individual = false, team_set_id = null where id = pid;
    delete from team_sets where activity_id = aid and solo;
  end if;
  perform set_config('video.solo', 'off', true);
end $$;

revoke all on function
  video_solo_fill(uuid), video_solo_student_added(), video_solo_student_renamed(),
  video_solo_student_removed(), video_solo_activity_removed(), guard_project_individual(),
  guard_solo_team_set(),
  set_video_individual(uuid, boolean)
  from public, anon, authenticated;
grant execute on function set_video_individual(uuid, boolean) to authenticated;
