-- Projects: a team hands in a video, and the staff can ask for an AI draft of
-- its grading.
--
-- Run in Supabase → SQL Editor, after 0064. Safe to re-run.
--
-- Until now a project was graded live, at a fair (0059): students handed
-- nothing in. A project can now take a video from each team instead — a demo
-- filmed and uploaded — and a grader watches that. To help them, the staff can
-- have a model watch it first (POST /api/project-review): it writes down what
-- was said, marks the moments that matter to the rubric, and drafts a score
-- and a reason for each category. That draft is kept here, for the staff
-- alone. It is never a grade. A grade is still a project_scores row a person
-- wrote (0059), and nothing in this file writes one.
--
--   projects.takes_video  whether teams hand a video in for this project
--   project_videos        one video per team per project: where it is
--   project_ai_reviews    the model's draft for one team's video
--   "project-videos"      the private bucket the videos are in
--
-- What this file guarantees, because the app hiding a button is not a rule:
--   - A student reads and adds only their own team's video, on a project that
--     takes one, and only for the team they're judged with (the same team
--     project_results gives them, 0063). Another team's video is refused at
--     both doors: the row and the object.
--   - A team's video is theirs to take back until a grader has started on
--     them. After that only the staff can remove it: what was graded stays.
--   - A video is never edited. There is no UPDATE policy on the row or the
--     object: replacing it is removing it and adding another, which leaves the
--     same trail a first upload does.
--   - Staff of the course read every video on it. Whoever may grade the course
--     can add one for a team (a file a team emailed in) and remove one.
--   - The AI draft is read by the course's staff and written by whoever may
--     grade. A student reads none of it, ever — not their own team's, and not
--     after results are released.
--
-- ONE THING THIS CANNOT DO ON ITS OWN. As with 0022: Supabase enforces a
-- project-wide per-file upload limit above every bucket (Free 50 MB). The
-- bucket below allows 200 MiB; on the Free plan uploads over 50 MB still fail.
-- Raise it in Dashboard → Storage → Settings → "Upload file size limit". The
-- client's own check (MAX_VIDEO_BYTES in src/projects/video.ts) matches the
-- number below.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.project_results(uuid)') is null then
    raise exception 'Missing project release -- run every migration through 0063 before this file.';
  end if;
  if to_regprocedure('public.can_grade_course(uuid)') is null
     or to_regprocedure('public.project_current_set(uuid)') is null then
    raise exception 'Missing project helpers -- run 0007 and 0059 before this file.';
  end if;
end $$;

-- ---------------------------------------------------------------- column
alter table projects add column if not exists takes_video boolean not null default false;

-- ------------------------------------------------------------ the bucket
-- PRIVATE: every video is reached through a signed URL, which is only issued
-- after the storage policies below have said yes. The mime list is what a
-- phone or a screen recorder writes: mp4 (and Apple's .mov), and webm.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'project-videos', 'project-videos', false, 209715200,
  array['video/mp4', 'video/quicktime', 'video/webm']
)
on conflict (id) do nothing;

-- A bucket of this name made by hand earlier could be public. These are
-- students on camera, so restate the settings instead of trusting them.
update storage.buckets
   set public = false,
       file_size_limit = 209715200,  -- 200 MiB
       allowed_mime_types = array['video/mp4', 'video/quicktime', 'video/webm']
 where id = 'project-videos';

-- ------------------------------------------------------------------ tables
create table if not exists project_videos (
  project_id  uuid not null references projects(id) on delete cascade,
  team_id     uuid not null references teams(id) on delete cascade,
  -- The object path inside the bucket, never a URL: a signed URL expires.
  -- <project_id>/<team_id>/<file>.
  path        text not null unique,
  mime        text not null check (mime in ('video/mp4', 'video/quicktime', 'video/webm')),
  size_bytes  bigint not null check (size_bytes > 0),
  -- What the browser read off the file before sending it. Null when it
  -- couldn't: the review works without it.
  duration_s  numeric check (duration_s is null or (duration_s >= 0 and duration_s < 86400)),
  uploaded_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  -- One video per team per project. A second is a replacement: remove first.
  primary key (project_id, team_id),
  -- The storage policies authorise by reading the two ids out of the object
  -- path, so a row may only ever name a path that carries its own.
  constraint project_videos_path_matches
    check (split_part(path, '/', 1) = project_id::text
       and split_part(path, '/', 2) = team_id::text)
);
create index if not exists project_videos_team_idx on project_videos (team_id);

create table if not exists project_ai_reviews (
  project_id  uuid not null references projects(id) on delete cascade,
  team_id     uuid not null references teams(id) on delete cascade,
  -- The video it watched. A team that replaced its video since has a draft
  -- about footage nobody will grade; the app says so by comparing the two.
  video_path  text not null,
  -- Which model, as the provider names it: a draft is only as good as that.
  model       text not null check (length(model) between 1 and 120),
  -- What was said, when: [{ t, text }, …].
  transcript  jsonb not null default '[]'::jsonb check (jsonb_typeof(transcript) = 'array'),
  -- The moments that matter to the rubric: [{ start, end, kind, weighs,
  -- label, why, categories }, …].
  moments     jsonb not null default '[]'::jsonb check (jsonb_typeof(moments) = 'array'),
  -- A draft per category: [{ category_id, score, reason, moments }, …].
  suggestions jsonb not null default '[]'::jsonb check (jsonb_typeof(suggestions) = 'array'),
  -- Anything the model wanted the grader to know: what it couldn't judge.
  notes       text not null default '' check (length(notes) <= 4000),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  -- One draft per team per project. Asking again replaces it.
  primary key (project_id, team_id)
);

-- --------------------------------------------------------------- helpers
-- Definer with a fixed search_path, like 0059's: they are called from storage
-- policies, where the caller holds no select on teams or team_members.

/**
 * The team the caller is judged with on this project, or null: the one they
 * are on in the set the project grades — or, before anything is graded, the
 * class's current set. The same team project_results (0063) reports on.
 */
create or replace function my_project_team(pid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id
    from projects p
    join students s on s.course_id = p.course_id and s.user_id = auth.uid()
    join team_members tm on tm.student_id = s.id
    join teams t on t.id = tm.team_id
   where p.id = pid
     and t.team_set_id = coalesce(p.team_set_id, project_current_set(p.course_id))
   order by t.position, t.id
   limit 1;
$$;

/**
 * Whether the caller is judged with this team on this project. Never null:
 * somebody on no team has no team to equal, and `tid = null` would be null —
 * which a policy reads as no, but an `if not …` in a trigger reads as "not
 * no" and lets through.
 */
create or replace function on_project_team(pid uuid, tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(tid = my_project_team(pid), false);
$$;

/** Whether this team is one of the teams this project grades. */
create or replace function project_has_team(pid uuid, tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from projects p join teams t on t.id = tid
     where p.id = pid
       and t.team_set_id = coalesce(p.team_set_id, project_current_set(p.course_id)));
$$;

/** Staff of the project's course see every video; a student, their own team's. */
create or replace function can_read_project_video(pid uuid, tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select pid is not null and tid is not null
     and (project_staff(project_course(pid)) or on_project_team(pid, tid));
$$;

/**
 * A video goes onto a project that takes one, for one of its teams: from a
 * member of that team, or from whoever may grade the course.
 */
create or replace function can_add_project_video(pid uuid, tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select pid is not null and tid is not null
     and exists (select 1 from projects p where p.id = pid and p.takes_video)
     and project_has_team(pid, tid)
     and (on_project_team(pid, tid) or can_grade_course(project_course(pid)));
$$;

/**
 * Taking a video back. The staff always can. A team can until a grader has
 * started on them: after that the video is what a grade was given for.
 */
create or replace function can_remove_project_video(pid uuid, tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select pid is not null and tid is not null
     and (can_grade_course(project_course(pid))
       or project_owner(project_course(pid))
       or (on_project_team(pid, tid)
           and not exists (select 1 from project_gradings g
                            where g.project_id = pid and g.team_id = tid)));
$$;

/**
 * A segment of an object path as a uuid, or NULL when it isn't one. A bare
 * cast would raise, and a raise inside a policy reaches the browser as a 500
 * on an ordinary listing (see 0013's recording_result_id).
 */
create or replace function project_video_id(object_name text, segment int) returns uuid
language plpgsql immutable as $$
begin
  return split_part(object_name, '/', segment)::uuid;
exception when others then
  return null;
end $$;

-- ---------------------------------------------------------------- guards
-- RLS decides who; this says no in words, and keeps the row honest about
-- who sent it and what it points at.
create or replace function guard_project_video() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    -- Before anything else, so the next message is only ever read by someone
    -- who could have added one: a stranger learns nothing about the project.
    if not can_read_project_video(new.project_id, new.team_id) then
      raise exception 'You can''t add a video for that team';
    end if;
    if not exists (select 1 from projects p where p.id = new.project_id and p.takes_video) then
      raise exception 'This project doesn''t take a video';
    end if;
    if not can_add_project_video(new.project_id, new.team_id) then
      raise exception 'You can''t add a video for that team';
    end if;
    new.uploaded_by := auth.uid();
  end if;
  new.created_at := now();
  return new;
end $$;

drop trigger if exists trg_guard_project_video on project_videos;
create trigger trg_guard_project_video
  before insert on project_videos
  for each row execute function guard_project_video();

create or replace function guard_project_ai_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not can_grade_course(project_course(new.project_id)) then
    raise exception 'You can''t review this project';
  end if;
  if not project_has_team(new.project_id, new.team_id) then
    raise exception 'That team isn''t one of the teams this project grades';
  end if;
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.created_at := now();
  return new;
end $$;

drop trigger if exists trg_guard_project_ai_review on project_ai_reviews;
create trigger trg_guard_project_ai_review
  before insert or update on project_ai_reviews
  for each row execute function guard_project_ai_review();

-- ----------------------------------------------------------- RLS: the rows
alter table project_videos     enable row level security;
alter table project_ai_reviews enable row level security;

revoke all on project_videos, project_ai_reviews from anon, authenticated;
-- No update on a video: it is made and it is withdrawn, never replaced under
-- a path someone has already watched.
grant select, insert, delete on project_videos to authenticated;
grant select, insert, update, delete on project_ai_reviews to authenticated;

drop policy if exists "read project_videos" on project_videos;
create policy "read project_videos" on project_videos
  for select to authenticated using (can_read_project_video(project_id, team_id));

drop policy if exists "add project_videos" on project_videos;
create policy "add project_videos" on project_videos
  for insert to authenticated with check (can_add_project_video(project_id, team_id));

drop policy if exists "remove project_videos" on project_videos;
create policy "remove project_videos" on project_videos
  for delete to authenticated using (can_remove_project_video(project_id, team_id));

drop policy if exists "staff read project_ai_reviews" on project_ai_reviews;
create policy "staff read project_ai_reviews" on project_ai_reviews
  for select to authenticated using (project_staff(project_course(project_id)));

drop policy if exists "graders write project_ai_reviews" on project_ai_reviews;
create policy "graders write project_ai_reviews" on project_ai_reviews
  for all to authenticated
  using (can_grade_course(project_course(project_id)))
  with check (can_grade_course(project_course(project_id)));

-- -------------------------------------------------------- RLS: the objects
-- Each is scoped to the bucket, so nothing here changes any other bucket. A
-- path that isn't <uuid>/<uuid>/<file> yields NULL ids, and every helper
-- answers false for NULL: such an object is reachable by nobody.
drop policy if exists "read project video objects" on storage.objects;
create policy "read project video objects" on storage.objects
  for select to authenticated
  using (bucket_id = 'project-videos'
     and can_read_project_video(project_video_id(name, 1), project_video_id(name, 2)));

drop policy if exists "add project video objects" on storage.objects;
create policy "add project video objects" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'project-videos'
     and can_add_project_video(project_video_id(name, 1), project_video_id(name, 2)));

drop policy if exists "remove project video objects" on storage.objects;
create policy "remove project video objects" on storage.objects
  for delete to authenticated
  using (bucket_id = 'project-videos'
     and can_remove_project_video(project_video_id(name, 1), project_video_id(name, 2)));

-- Policies run as the caller, so the caller needs the helpers they call. The
-- trigger functions are for nobody to call.
revoke all on function
  my_project_team(uuid), on_project_team(uuid, uuid), project_has_team(uuid, uuid),
  can_read_project_video(uuid, uuid), can_add_project_video(uuid, uuid),
  can_remove_project_video(uuid, uuid), project_video_id(text, int),
  guard_project_video(), guard_project_ai_review()
  from public, anon, authenticated;
grant execute on function
  my_project_team(uuid), on_project_team(uuid, uuid), project_has_team(uuid, uuid),
  can_read_project_video(uuid, uuid), can_add_project_video(uuid, uuid),
  can_remove_project_video(uuid, uuid), project_video_id(text, int)
  to authenticated;
