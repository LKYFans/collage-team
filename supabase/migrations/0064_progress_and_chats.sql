-- Progress and Chats: a team's project trail, for the student Progress tab.
--
-- Run in Supabase → SQL Editor, after 0063. Safe to re-run.
--
-- DEV ONLY FOR NOW. This is not to be run on the live project until the
-- Progress tab has been tried on a dev copy. Nothing in the app reads these
-- tables unless it is on the branch that adds the tab.
--
-- What it holds, from the design (Collage Progress — extension + Progress tab):
--
--   progress_terms       when a course's week 1 starts, so entries group by teaching week
--   progress_projects    what a team is working on ("Zendesk: seats or resolutions?")
--   progress_milestones  the course's deliverables and their deadlines
--   progress_marks       a team reaching one (the claim they registered, the date)
--   progress_sources     the team's dossier: papers, reports, and their own evidence
--   progress_chats       a claude.ai chat a student chose to include
--   progress_uploads     each time more of a chat arrived (a scan, an export upload)
--   progress_messages    the messages themselves, in order
--   progress_chat_sources  which sources a chat drew on
--
-- WHO SEES WHAT. A team's members and the course's staff read the team's
-- trail; nobody else reads any of it. That is the same rule team files follow
-- (0017), argued for there and not widened here. Course-level rows (the term,
-- the milestones) are read by everybody on the course.
--
-- WHO WRITES WHAT. Staff (the owner) set the term and the milestones. Chats,
-- messages and sources arrive through the capture path — the Collage Capture
-- extension or an export upload — which is not part of this migration, so
-- there are no insert policies for students here at all. The one thing a
-- student does to a chat from this app is redact a message in it, and that
-- goes through redact_progress_message(), never a plain update.
--
-- REDACTION IS VISIBLE AND FINAL. A redacted message keeps its place, its
-- time and who wrote it; its text is erased in the same statement that marks
-- it. Staff see "Redacted by student", never what it said. There is no undo,
-- because there is nothing left to restore.

-- ------------------------------------------------------------------ helpers

/** The course a team belongs to. */
create or replace function progress_team_course(tid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select ts.course_id from teams t join team_sets ts on ts.id = t.team_set_id where t.id = tid;
$$;

/** The owner of the course, or any TF on it (the same people project_staff names). */
create or replace function progress_staff(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from courses c where c.id = cid and c.owner_id = auth.uid())
      or exists (select 1 from course_tfs t where t.course_id = cid and t.user_id = auth.uid());
$$;

create or replace function progress_owner(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from courses c where c.id = cid and c.owner_id = auth.uid());
$$;

/** May the caller read this team's trail? Its members, and its course's staff. */
create or replace function progress_reads_team(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select tid in (select my_team_ids()) or progress_staff(progress_team_course(tid));
$$;

/** May the caller read this course's terms and milestones? */
create or replace function progress_reads_course(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select cid in (select my_course_ids()) or progress_staff(cid);
$$;

revoke all on function progress_team_course(uuid), progress_staff(uuid), progress_owner(uuid),
  progress_reads_team(uuid), progress_reads_course(uuid) from public, anon;
grant execute on function progress_team_course(uuid), progress_staff(uuid), progress_owner(uuid),
  progress_reads_team(uuid), progress_reads_course(uuid) to authenticated;

-- ------------------------------------------------------------------ tables

create table if not exists progress_terms (
  course_id      uuid primary key references courses(id) on delete cascade,
  /** The Monday of teaching week 1. Week n is the seven days from week 1 + 7(n-1). */
  week1_starts_on date not null,
  updated_at     timestamptz not null default now()
);

create table if not exists progress_projects (
  team_id    uuid primary key references teams(id) on delete cascade,
  title      text not null check (length(btrim(title)) > 0 and length(title) <= 200),
  updated_at timestamptz not null default now()
);

create table if not exists progress_milestones (
  id         uuid primary key default gen_random_uuid(),
  course_id  uuid not null references courses(id) on delete cascade,
  title      text not null check (length(btrim(title)) > 0 and length(title) <= 120),
  /** What the milestone asks a team for, in a sentence. */
  asks       text not null default '' check (length(asks) <= 600),
  due_at     timestamptz not null,
  position   int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists progress_milestones_course_idx on progress_milestones (course_id, due_at);

create table if not exists progress_marks (
  milestone_id uuid not null references progress_milestones(id) on delete cascade,
  team_id      uuid not null references teams(id) on delete cascade,
  done_at      timestamptz not null,
  /** The claim, for the milestone that registers one; otherwise empty. */
  claim        text not null default '' check (length(claim) <= 1000),
  note         text not null default '' check (length(note) <= 1000),
  primary key (milestone_id, team_id)
);
create index if not exists progress_marks_team_idx on progress_marks (team_id);

create table if not exists progress_sources (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references teams(id) on delete cascade,
  /** 'source' is in the bibliography; 'evidence' is the team's own (an interview), cited in the text only. */
  kind        text not null default 'source' check (kind in ('source', 'evidence')),
  /** [{"family": "Goldfarb", "initials": "A."}, …] in the order the work lists them. */
  authors     jsonb not null default '[]'::jsonb check (jsonb_typeof(authors) = 'array'),
  year        int check (year between 1500 and 2200),
  title       text not null check (length(btrim(title)) > 0 and length(title) <= 500),
  /** The journal, or the publisher of a report or web page. */
  container   text not null default '',
  volume      text not null default '',
  issue       text not null default '',
  pages       text not null default '',
  doi         text not null default '',
  url         text not null default '',
  /** For own evidence: what it is ("40-minute interview, notes only"). */
  note        text not null default '' check (length(note) <= 1000),
  added_by    uuid references students(id) on delete set null,
  added_at    timestamptz not null default now()
);
create index if not exists progress_sources_team_idx on progress_sources (team_id, added_at);

create table if not exists progress_chats (
  id           uuid primary key default gen_random_uuid(),
  team_id      uuid not null references teams(id) on delete cascade,
  /** Whose chat it is: the only person who may redact in it. */
  student_id   uuid not null references students(id) on delete cascade,
  title        text not null check (length(btrim(title)) > 0 and length(title) <= 300),
  /** https://claude.ai/chat/<uuid>, when known. */
  claude_url   text not null default '' check (claude_url = '' or claude_url like 'https://claude.ai/%'),
  started_at   timestamptz not null,
  created_at   timestamptz not null default now()
);
create index if not exists progress_chats_team_idx on progress_chats (team_id, started_at);

create table if not exists progress_uploads (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references progress_chats(id) on delete cascade,
  captured_at timestamptz not null,
  via         text not null check (via in ('extension', 'export')),
  created_at  timestamptz not null default now()
);
create index if not exists progress_uploads_chat_idx on progress_uploads (chat_id, captured_at);

create table if not exists progress_messages (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references progress_chats(id) on delete cascade,
  upload_id   uuid not null references progress_uploads(id) on delete cascade,
  position    int not null,
  role        text not null check (role in ('student', 'claude')),
  sent_at     timestamptz not null,
  /** Null once redacted: the text is gone, not hidden. */
  body        text check (body is null or length(body) <= 200000),
  redacted_at timestamptz,
  redacted_by uuid references auth.users(id) on delete set null,
  unique (chat_id, position),
  check ((redacted_at is null) = (body is not null))
);
create index if not exists progress_messages_upload_idx on progress_messages (upload_id);

create table if not exists progress_chat_sources (
  chat_id   uuid not null references progress_chats(id) on delete cascade,
  source_id uuid not null references progress_sources(id) on delete cascade,
  primary key (chat_id, source_id)
);
create index if not exists progress_chat_sources_source_idx on progress_chat_sources (source_id);

-- A chat and the sources it links to belong to the same team; an upload and
-- its messages to the same chat. The foreign keys can't say either.
create or replace function guard_progress_links() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'progress_chat_sources' then
    if not exists (
      select 1 from progress_chats c join progress_sources s on s.team_id = c.team_id
       where c.id = new.chat_id and s.id = new.source_id) then
      raise exception 'That source belongs to another team';
    end if;
  elsif tg_table_name = 'progress_messages' then
    if not exists (select 1 from progress_uploads u where u.id = new.upload_id and u.chat_id = new.chat_id) then
      raise exception 'That upload belongs to another chat';
    end if;
  elsif tg_table_name = 'progress_chats' then
    if not exists (select 1 from team_members m where m.team_id = new.team_id and m.student_id = new.student_id) then
      raise exception 'A chat belongs to somebody on the team';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_progress_chat_sources on progress_chat_sources;
create trigger trg_guard_progress_chat_sources before insert or update on progress_chat_sources
  for each row execute function guard_progress_links();
drop trigger if exists trg_guard_progress_messages on progress_messages;
create trigger trg_guard_progress_messages before insert on progress_messages
  for each row execute function guard_progress_links();
drop trigger if exists trg_guard_progress_chats on progress_chats;
create trigger trg_guard_progress_chats before insert on progress_chats
  for each row execute function guard_progress_links();

-- A message is never edited. The one change is redaction, and only in the
-- direction that erases: once redacted it stays redacted, and its place, time
-- and author never move. Applies to everybody, the service role included.
create or replace function guard_progress_message() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.chat_id is distinct from old.chat_id
  or new.upload_id is distinct from old.upload_id
  or new.position is distinct from old.position
  or new.role is distinct from old.role
  or new.sent_at is distinct from old.sent_at then
    raise exception 'A message can be redacted, not changed';
  end if;
  if old.redacted_at is not null then
    raise exception 'That message is already redacted';
  end if;
  if new.body is not null and new.body is distinct from old.body then
    raise exception 'A message can be redacted, not changed';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_progress_message on progress_messages;
create trigger trg_guard_progress_message before update on progress_messages
  for each row execute function guard_progress_message();

-- ---------------------------------------------------------------------- RLS

alter table progress_terms        enable row level security;
alter table progress_projects     enable row level security;
alter table progress_milestones   enable row level security;
alter table progress_marks        enable row level security;
alter table progress_sources      enable row level security;
alter table progress_chats        enable row level security;
alter table progress_uploads      enable row level security;
alter table progress_messages     enable row level security;
alter table progress_chat_sources enable row level security;

revoke all on progress_terms, progress_projects, progress_milestones, progress_marks,
  progress_sources, progress_chats, progress_uploads, progress_messages, progress_chat_sources
  from anon, authenticated;
grant select on progress_terms, progress_projects, progress_milestones, progress_marks,
  progress_sources, progress_chats, progress_uploads, progress_messages, progress_chat_sources
  to authenticated;
-- The owner sets up the course side; nothing else is written from the app yet.
grant insert, update, delete on progress_terms, progress_milestones, progress_projects, progress_marks
  to authenticated;

drop policy if exists "course reads progress_terms" on progress_terms;
create policy "course reads progress_terms" on progress_terms
  for select to authenticated using (progress_reads_course(course_id));
drop policy if exists "owner writes progress_terms" on progress_terms;
create policy "owner writes progress_terms" on progress_terms
  for all to authenticated using (progress_owner(course_id)) with check (progress_owner(course_id));

drop policy if exists "course reads progress_milestones" on progress_milestones;
create policy "course reads progress_milestones" on progress_milestones
  for select to authenticated using (progress_reads_course(course_id));
drop policy if exists "owner writes progress_milestones" on progress_milestones;
create policy "owner writes progress_milestones" on progress_milestones
  for all to authenticated using (progress_owner(course_id)) with check (progress_owner(course_id));

drop policy if exists "team reads progress_projects" on progress_projects;
create policy "team reads progress_projects" on progress_projects
  for select to authenticated using (progress_reads_team(team_id));
drop policy if exists "owner writes progress_projects" on progress_projects;
create policy "owner writes progress_projects" on progress_projects
  for all to authenticated
  using (progress_owner(progress_team_course(team_id)))
  with check (progress_owner(progress_team_course(team_id)));

drop policy if exists "team reads progress_marks" on progress_marks;
create policy "team reads progress_marks" on progress_marks
  for select to authenticated using (progress_reads_team(team_id));
drop policy if exists "owner writes progress_marks" on progress_marks;
create policy "owner writes progress_marks" on progress_marks
  for all to authenticated
  using (progress_owner(progress_team_course(team_id)))
  with check (progress_owner(progress_team_course(team_id)));

drop policy if exists "team reads progress_sources" on progress_sources;
create policy "team reads progress_sources" on progress_sources
  for select to authenticated using (progress_reads_team(team_id));

drop policy if exists "team reads progress_chats" on progress_chats;
create policy "team reads progress_chats" on progress_chats
  for select to authenticated using (progress_reads_team(team_id));

drop policy if exists "team reads progress_uploads" on progress_uploads;
create policy "team reads progress_uploads" on progress_uploads
  for select to authenticated using (
    exists (select 1 from progress_chats c where c.id = chat_id and progress_reads_team(c.team_id)));

drop policy if exists "team reads progress_messages" on progress_messages;
create policy "team reads progress_messages" on progress_messages
  for select to authenticated using (
    exists (select 1 from progress_chats c where c.id = chat_id and progress_reads_team(c.team_id)));

drop policy if exists "team reads progress_chat_sources" on progress_chat_sources;
create policy "team reads progress_chat_sources" on progress_chat_sources
  for select to authenticated using (
    exists (select 1 from progress_chats c where c.id = chat_id and progress_reads_team(c.team_id)));

-- ---------------------------------------------------------------- redaction

/**
 * Redact one message in a chat of your own. Erases its text and marks it, in
 * one statement; returns when it was redacted. Teammates and staff can read
 * your chats but cannot redact in them, and you cannot redact in theirs.
 */
create or replace function redact_progress_message(mid uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  owner_user uuid;
  was        timestamptz;
  stamp      timestamptz := now();
begin
  select s.user_id, m.redacted_at into owner_user, was
    from progress_messages m
    join progress_chats c on c.id = m.chat_id
    join students s on s.id = c.student_id
   where m.id = mid
   for update of m;
  if not found then
    raise exception 'That message isn''t there any more';
  end if;
  if owner_user is distinct from auth.uid() then
    raise exception 'Only the person whose chat it is can redact it';
  end if;
  if was is not null then
    return was;
  end if;
  update progress_messages
     set body = null, redacted_at = stamp, redacted_by = auth.uid()
   where id = mid;
  return stamp;
end $$;

revoke all on function redact_progress_message(uuid) from public, anon;
grant execute on function redact_progress_message(uuid) to authenticated;
