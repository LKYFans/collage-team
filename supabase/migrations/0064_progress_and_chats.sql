-- Progress and Chats (Trace): a team's project trail, for the student Progress
-- tab and the teaching team's view of it. docs/trace/ORCHESTRATION.md has the
-- plan; src/trace/types.ts is what the screens read; src/trace/supabase/ turns
-- these rows into that.
--
-- DEV ONLY. Not to be run on the live project until Trace has been tried on a
-- dev copy. Run after 0063, on a local Supabase (scripts/local-db.sh). Safe to
-- re-run.
--
--   progress_terms            when a course's week 1 starts (weeks group the timeline), and its own-evidence target
--   progress_projects         what a team is working on ("Zendesk: seats or resolutions?")
--   progress_milestones       the course's deliverables and their deadlines
--   progress_submissions      what a team hands in for one (its claim, later drafts). Add-only
--   progress_marks            the teaching team's decision on it (received, approved, revise)
--   progress_sources          the team's dossier: what they read, and their own evidence
--   progress_chats            a claude.ai chat a student captured: undecided until they include it
--   progress_uploads          each capture that added to a chat (a scan, an upload)
--   progress_messages         the messages, in order
--   progress_chat_sources     which sources a chat drew on
--   progress_milestone_links  which chats and sources a milestone built on
--
-- WHO SEES WHAT
--   * A team's members and its course's staff (owner, TFs) read the team's
--     trail. Nobody else reads any of it.
--   * A chat is its author's. An undecided chat, and everything in it, is
--     visible to that student only. Excluding one deletes it: an excluded chat
--     leaves no rows at all.
--   * An included chat shows on the team's timeline (its title, when it
--     started, what it drew on). What was said in it, its captures and
--     messages, is read by its author and the course's staff, not teammates.
--   * Course rows (the term, the milestones) are read by everyone on the course.
--
-- WHO WRITES WHAT
--   * The owner sets the term, the milestones, the projects, and the marks.
--   * A team member hands in a submission for their own team, as themselves.
--     Nobody, staff included, can change or delete one afterwards: a team that
--     wants different words hands in a new version, and both stay on record.
--   * A student includes or excludes their own captured chats, redacts
--     messages in their own chats, and redacts sources they added. Each through
--     a function below, never a plain update.
--   * Chats, captures, messages and sources arrive through the capture path
--     (Collage Capture, an export upload, the Compliance API), which runs with
--     the service role and is not part of this migration.
--
-- PEOPLE. Whose something is (a chat's student_id, a source's added_by) is a
-- roster row, students.id. Who did something while signed in (submitted_by,
-- redacted_by, decided_by) is the auth user, auth.users.id, because that is
-- what the database knows at the time. src/trace/supabase/rows.ts maps auth
-- users back to roster rows before anything reaches a screen.
--
-- REDACTION IS VISIBLE AND FINAL. A redacted message keeps its place, its time
-- and who wrote it; its text is erased in the same statement that marks it.
-- Staff see "Redacted by student", never what it said. Its content_hash stays,
-- so the recorded copy can still be checked against what was captured.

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

/** Is the caller on this team? */
create or replace function progress_on_team(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members m join students s on s.id = m.student_id
     where m.team_id = tid and s.user_id = auth.uid());
$$;

/** May the caller read this team's trail? Its members, and its course's staff. */
create or replace function progress_reads_team(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select progress_on_team(tid) or progress_staff(progress_team_course(tid));
$$;

/** May the caller read this course's term and milestones? */
create or replace function progress_reads_course(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select cid in (select my_course_ids()) or progress_staff(cid);
$$;

/** Is this roster row the caller? */
create or replace function progress_is_me(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from students s where s.id = sid and s.user_id = auth.uid());
$$;

create or replace function progress_sha256(t text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(sha256(convert_to(t, 'UTF8')), 'hex');
$$;

-- ------------------------------------------------------------------ tables

create table if not exists progress_terms (
  course_id       uuid primary key references courses(id) on delete cascade,
  /** The Monday of teaching week 1. Week n is the seven days from week 1 + 7(n-1). */
  week1_starts_on date not null,
  /** The share of a team's sources that should be its own evidence (interviews, own data), 0 to 1. MG486: 0.25. Null: the course sets none. */
  own_evidence_share numeric null check (own_evidence_share between 0 and 1),
  updated_at      timestamptz not null default now()
);

create table if not exists progress_projects (
  team_id    uuid primary key references teams(id) on delete cascade,
  title      text not null check (length(btrim(title)) > 0 and length(title) <= 200),
  updated_at timestamptz not null default now()
);

create table if not exists progress_milestones (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references courses(id) on delete cascade,
  /**
   * What it is a checkpoint of: claim, dossier, artifact_version,
   * red_team_findings, red_team_fixes, demo_day, checkpoint. Data, not a fixed
   * list, so a course can add its own; src/trace/registry.ts names the ones the
   * screens know, and anything else reads as "checkpoint".
   */
  deliverable text not null default 'checkpoint' check (deliverable ~ '^[a-z][a-z0-9_]{0,39}$'),
  title       text not null check (length(btrim(title)) > 0 and length(title) <= 120),
  /** What the milestone asks a team for, in a sentence. */
  asks        text not null default '' check (length(asks) <= 600),
  due_at      timestamptz,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists progress_milestones_course_idx on progress_milestones (course_id, due_at);

/**
 * What a team hands in for a milestone, in its own words. Add-only: the newest
 * per (milestone, team) is current, and every version stays. A milestone a team
 * has handed something in for can't be deleted out from under it
 * (guard_progress_milestone); it goes only with its whole course.
 */
create table if not exists progress_submissions (
  id           uuid primary key default gen_random_uuid(),
  milestone_id uuid not null references progress_milestones(id) on delete cascade,
  team_id      uuid not null references teams(id) on delete cascade,
  body         text not null check (length(btrim(body)) > 0 and length(body) <= 5000),
  /** sha256 of body as handed in. Set by the database. */
  content_hash text not null default '',
  /** Later: a draft or an artifact version handed in as a file. */
  file_name    text check (file_name is null or length(file_name) <= 300),
  file_sha256  text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  /** The auth user who handed it in. Cleared if their account is deleted; the words stay. */
  submitted_by uuid default auth.uid() references auth.users(id) on delete set null,
  submitted_at timestamptz not null default now()
);
create index if not exists progress_submissions_team_idx on progress_submissions (team_id, milestone_id, submitted_at);

/** The teaching team's decision on a team's milestone. Theirs to change; never the team's words. */
create table if not exists progress_marks (
  milestone_id  uuid not null references progress_milestones(id) on delete cascade,
  team_id       uuid not null references teams(id) on delete cascade,
  /** For a milestone nothing is handed in for: when the teaching team counted it done. */
  done_at       timestamptz,
  note          text not null default '' check (length(note) <= 1000),
  /** The submission this decision is about, if any. Same milestone and team. */
  submission_id uuid references progress_submissions(id),
  decision      text not null default 'received' check (decision in ('received', 'approved', 'revise')),
  decided_by    uuid references auth.users(id) on delete set null,
  decided_at    timestamptz,
  primary key (milestone_id, team_id)
);
create index if not exists progress_marks_team_idx on progress_marks (team_id);

create table if not exists progress_sources (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references teams(id) on delete cascade,
  /** 'source' goes in the reference list. 'evidence' is the team's own (an interview), cited in the text only. */
  kind        text not null default 'source' check (kind in ('source', 'evidence')),
  /**
   * The source as the student recorded it, in their own words ("Goldfarb &
   * Tucker (2019). Digital economics. Journal of Economic Literature 57(1),
   * 3–43."). The reference list is formatted from this by collage-trace's
   * engine, which names any missing part rather than guess it. For own
   * evidence, what it is ("Interview: support lead, UK fintech"). Null only
   * once redacted.
   */
  recorded    text check (recorded is null or (length(btrim(recorded)) > 0 and length(recorded) <= 2000)),
  doi         text,
  url         text,
  note        text check (note is null or length(note) <= 1000),
  /** A chip's label and a one-line summary, when someone wrote one. */
  short       text check (short is null or length(short) <= 120),
  summary     text check (summary is null or length(summary) <= 600),
  /** Own evidence kept as a file: its name and fingerprint. The file stays in storage. */
  file_name   text,
  file_sha256 text check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  /** The student who added it (a roster row). */
  added_by    uuid references students(id) on delete set null,
  added_at    timestamptz not null default now(),
  redacted_at timestamptz,
  redacted_by uuid references auth.users(id) on delete set null,
  check ((redacted_at is null) = (recorded is not null))
);
create index if not exists progress_sources_team_idx on progress_sources (team_id, added_at);

create table if not exists progress_chats (
  id                     uuid primary key default gen_random_uuid(),
  team_id                uuid not null references teams(id) on delete cascade,
  /** Whose chat it is (a roster row): the only person who may include, exclude or redact in it. */
  student_id             uuid not null references students(id) on delete cascade,
  /** claude.ai's own id for the conversation, so a second capture adds to the same chat. */
  claude_conversation_id text,
  title                  text not null check (length(btrim(title)) > 0 and length(title) <= 300),
  short                  text check (short is null or length(short) <= 120),
  summary                text check (summary is null or length(summary) <= 600),
  /** https://claude.ai/chat/<uuid>, when known. */
  claude_url             text check (claude_url is null or claude_url like 'https://claude.ai/%'),
  /** The student's decision. Only an included chat is on the team's record. */
  decision               text not null default 'undecided' check (decision in ('undecided', 'include')),
  decided_at             timestamptz,
  started_at             timestamptz not null,
  created_at             timestamptz not null default now(),
  unique (student_id, claude_conversation_id)
);
create index if not exists progress_chats_team_idx on progress_chats (team_id, started_at);
create index if not exists progress_chats_student_idx on progress_chats (student_id);

create table if not exists progress_uploads (
  id          uuid primary key default gen_random_uuid(),
  chat_id     uuid not null references progress_chats(id) on delete cascade,
  captured_at timestamptz not null,
  /** How it arrived: src/trace/registry.ts CAPTURE_SOURCES. */
  via         text not null check (via in ('capture_extension', 'export_upload', 'compliance_api', 'claude_code')),
  created_at  timestamptz not null default now()
);
create index if not exists progress_uploads_chat_idx on progress_uploads (chat_id, captured_at);

create table if not exists progress_messages (
  id           uuid primary key default gen_random_uuid(),
  chat_id      uuid not null references progress_chats(id) on delete cascade,
  upload_id    uuid not null references progress_uploads(id) on delete cascade,
  position     int not null,
  role         text not null check (role in ('student', 'claude')),
  sent_at      timestamptz not null,
  /** Null once redacted: the text is gone, not hidden. */
  body         text check (body is null or length(body) <= 200000),
  /** sha256 of the text as captured. Set by the database; redaction keeps it. */
  content_hash text not null default '',
  redacted_at  timestamptz,
  redacted_by  uuid references auth.users(id) on delete set null,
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

/** What a team's milestone built on: chats and sources, shown as its links. */
create table if not exists progress_milestone_links (
  milestone_id uuid not null references progress_milestones(id) on delete cascade,
  team_id      uuid not null references teams(id) on delete cascade,
  chat_id      uuid references progress_chats(id) on delete cascade,
  source_id    uuid references progress_sources(id) on delete cascade,
  check ((chat_id is null) <> (source_id is null)),
  unique nulls not distinct (milestone_id, team_id, chat_id, source_id)
);
create index if not exists progress_milestone_links_team_idx on progress_milestone_links (team_id);

-- Who reads a chat (after the tables: SQL functions are checked when made).

/** May the caller see that this chat exists? Its author always; the team and staff once it's included. */
create or replace function progress_sees_chat(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from progress_chats c
     where c.id = cid
       and (progress_is_me(c.student_id) or (c.decision = 'include' and progress_reads_team(c.team_id))));
$$;

/** May the caller read what was said in this chat? Its author always; the course's staff once it's included. */
create or replace function progress_reads_chat(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from progress_chats c
     where c.id = cid
       and (progress_is_me(c.student_id)
            or (c.decision = 'include' and progress_staff(progress_team_course(c.team_id)))));
$$;

/**
 * Is this update only a removed person's link being cleared (a roster row or an
 * account deleted, and the foreign key setting its columns to null)? That runs
 * inside the foreign key's own trigger, so pg_trigger_depth() > 1, and nothing
 * but the named columns changes, each to null.
 */
create or replace function progress_person_removed(old_row jsonb, new_row jsonb, cols text[]) returns boolean
language sql immutable set search_path = public as $$
  select pg_trigger_depth() > 1
     and (old_row - cols) = (new_row - cols)
     and not exists (select 1 from unnest(cols) c where new_row -> c <> 'null'::jsonb and new_row -> c is distinct from old_row -> c);
$$;

-- ------------------------------------------------------------- consistency
-- What the foreign keys can't say: things that point at each other belong to
-- the same team (or course, or chat).

create or replace function guard_progress_links() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'progress_chat_sources' then
    if not exists (
      select 1 from progress_chats c join progress_sources s on s.team_id = c.team_id
       where c.id = new.chat_id and s.id = new.source_id) then
      raise exception 'That source belongs to another team';
    end if;
  elsif tg_table_name = 'progress_milestone_links' then
    if progress_team_course(new.team_id) is distinct from
       (select course_id from progress_milestones where id = new.milestone_id) then
      raise exception 'That milestone belongs to another course';
    end if;
    if new.chat_id is not null and not exists (
      select 1 from progress_chats c where c.id = new.chat_id and c.team_id = new.team_id) then
      raise exception 'That chat belongs to another team';
    end if;
    if new.source_id is not null and not exists (
      select 1 from progress_sources s where s.id = new.source_id and s.team_id = new.team_id) then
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
  elsif tg_table_name = 'progress_marks' then
    if progress_team_course(new.team_id) is distinct from
       (select course_id from progress_milestones where id = new.milestone_id) then
      raise exception 'That milestone belongs to another course';
    end if;
    if new.submission_id is not null and not exists (
      select 1 from progress_submissions s
       where s.id = new.submission_id and s.milestone_id = new.milestone_id and s.team_id = new.team_id) then
      raise exception 'That submission is for another milestone or team';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_progress_chat_sources on progress_chat_sources;
create trigger trg_guard_progress_chat_sources before insert or update on progress_chat_sources
  for each row execute function guard_progress_links();
drop trigger if exists trg_guard_progress_milestone_links on progress_milestone_links;
create trigger trg_guard_progress_milestone_links before insert or update on progress_milestone_links
  for each row execute function guard_progress_links();
drop trigger if exists trg_guard_progress_messages on progress_messages;
create trigger trg_guard_progress_messages before insert on progress_messages
  for each row execute function guard_progress_links();
drop trigger if exists trg_guard_progress_chats on progress_chats;
create trigger trg_guard_progress_chats before insert on progress_chats
  for each row execute function guard_progress_links();
drop trigger if exists trg_guard_progress_marks on progress_marks;
create trigger trg_guard_progress_marks before insert or update on progress_marks
  for each row execute function guard_progress_links();

/**
 * A milestone stays in the course it was made for, and one a team has handed
 * work in for isn't deleted on its own (only with its whole course, a cascade).
 */
create or replace function guard_progress_milestone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() <= 1 and exists (select 1 from progress_submissions s where s.milestone_id = old.id) then
      raise exception 'Teams have handed work in for this milestone, so it can''t be deleted';
    end if;
    return old;
  end if;
  if new.course_id is distinct from old.course_id then
    raise exception 'A milestone stays in its course';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_progress_milestone on progress_milestones;
create trigger trg_guard_progress_milestone before update or delete on progress_milestones
  for each row execute function guard_progress_milestone();

/** Who decided, and when: stamped by the database whenever a signed-in person sets or changes the decision. */
create or replace function stamp_progress_mark() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null
     and (tg_op = 'INSERT' or new.decision is distinct from old.decision
          or new.submission_id is distinct from old.submission_id or new.note is distinct from old.note
          or new.done_at is distinct from old.done_at) then
    new.decided_by := auth.uid();
    new.decided_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_stamp_progress_mark on progress_marks;
create trigger trg_stamp_progress_mark before insert or update on progress_marks
  for each row execute function stamp_progress_mark();

-- ------------------------------------------------------- the team's words
-- A submission is handed in once and never changed or removed, by anybody: no
-- update or delete is granted, no policy allows one, and this trigger refuses
-- it even for the service role. The one way a submission goes is with its
-- whole team, when that is deleted: a cascade, which runs inside the foreign
-- key's own trigger (pg_trigger_depth() > 1).

create or replace function guard_progress_submission() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if progress_team_course(new.team_id) is distinct from
       (select course_id from progress_milestones where id = new.milestone_id) then
      raise exception 'That milestone belongs to another course';
    end if;
    new.content_hash := progress_sha256(new.body);
    -- A signed-in person hands in as themselves, now. Only the service role
    -- (a seed, an import of earlier work) may say otherwise.
    if auth.uid() is not null then
      new.submitted_by := auth.uid();
      new.submitted_at := now();
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  if tg_op = 'UPDATE' and progress_person_removed(to_jsonb(old), to_jsonb(new), array['submitted_by']) then
    return new;
  end if;
  raise exception 'A submission can''t be changed or removed. Hand in a new version instead.';
end $$;

drop trigger if exists trg_guard_progress_submission on progress_submissions;
create trigger trg_guard_progress_submission before insert or update or delete on progress_submissions
  for each row execute function guard_progress_submission();

-- ------------------------------------------------------------ the record
-- A message is never edited. The one change is redaction, and only in the
-- direction that erases: once redacted it stays redacted, and its place, time,
-- author and fingerprint never move. Applies to everybody, the service role
-- included. Nothing in an included chat is deleted except with its whole team.

create or replace function guard_progress_message() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.body is null or new.redacted_at is not null then
      raise exception 'A message is recorded with its text; redaction comes after';
    end if;
    new.content_hash := progress_sha256(new.body);
    return new;
  end if;
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then
      return old;
    end if;
    raise exception 'A recorded message can be redacted, not removed';
  end if;
  if progress_person_removed(to_jsonb(old), to_jsonb(new), array['redacted_by']) then
    return new;
  end if;
  if new.chat_id is distinct from old.chat_id
  or new.upload_id is distinct from old.upload_id
  or new.position is distinct from old.position
  or new.role is distinct from old.role
  or new.sent_at is distinct from old.sent_at
  or new.content_hash is distinct from old.content_hash then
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
drop trigger if exists trg_guard_progress_message_write on progress_messages;
create trigger trg_guard_progress_message_write before insert or update or delete on progress_messages
  for each row execute function guard_progress_message();

/** An included chat is on the record: its decision and author never change, and it isn't deleted on its own. */
create or replace function guard_progress_chat() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.decision = 'include' and pg_trigger_depth() <= 1 then
      raise exception 'An included chat stays on the record. Redact messages in it instead.';
    end if;
    return old;
  end if;
  if new.team_id is distinct from old.team_id or new.student_id is distinct from old.student_id then
    raise exception 'A chat stays with the student and team it was captured for';
  end if;
  if old.decision = 'include' and new.decision is distinct from old.decision then
    raise exception 'An included chat stays on the record';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_progress_chat on progress_chats;
create trigger trg_guard_progress_chat before update or delete on progress_chats
  for each row execute function guard_progress_chat();

/** A source is redacted, never edited: once its words are gone they stay gone. */
create or replace function guard_progress_source() returns trigger
language plpgsql set search_path = public as $$
begin
  if progress_person_removed(to_jsonb(old), to_jsonb(new), array['added_by', 'redacted_by']) then
    return new;
  end if;
  if new.team_id is distinct from old.team_id or new.kind is distinct from old.kind
  or new.added_by is distinct from old.added_by or new.added_at is distinct from old.added_at then
    raise exception 'A source can be redacted, not changed';
  end if;
  if old.redacted_at is not null then
    raise exception 'That source is already redacted';
  end if;
  if new.redacted_at is null and (
       new.recorded is distinct from old.recorded or new.doi is distinct from old.doi
    or new.url is distinct from old.url or new.note is distinct from old.note
    or new.file_name is distinct from old.file_name or new.file_sha256 is distinct from old.file_sha256) then
    raise exception 'A source can be redacted, not changed';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_progress_source on progress_sources;
create trigger trg_guard_progress_source before update on progress_sources
  for each row execute function guard_progress_source();

-- ---------------------------------------------------------------------- RLS

alter table progress_terms           enable row level security;
alter table progress_projects        enable row level security;
alter table progress_milestones      enable row level security;
alter table progress_submissions     enable row level security;
alter table progress_marks           enable row level security;
alter table progress_sources         enable row level security;
alter table progress_chats           enable row level security;
alter table progress_uploads         enable row level security;
alter table progress_messages        enable row level security;
alter table progress_chat_sources    enable row level security;
alter table progress_milestone_links enable row level security;

revoke all on progress_terms, progress_projects, progress_milestones, progress_submissions, progress_marks,
  progress_sources, progress_chats, progress_uploads, progress_messages, progress_chat_sources,
  progress_milestone_links
  from anon, authenticated;
grant select on progress_terms, progress_projects, progress_milestones, progress_submissions, progress_marks,
  progress_sources, progress_chats, progress_uploads, progress_messages, progress_chat_sources,
  progress_milestone_links
  to authenticated;
-- The owner sets up the course side and decides on milestones.
grant insert, update, delete on progress_terms, progress_milestones, progress_projects, progress_marks
  to authenticated;
-- A team member hands in. Never update or delete.
grant insert (milestone_id, team_id, body, file_name, file_sha256) on progress_submissions to authenticated;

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

drop policy if exists "team reads progress_submissions" on progress_submissions;
create policy "team reads progress_submissions" on progress_submissions
  for select to authenticated using (progress_reads_team(team_id));
drop policy if exists "member hands in progress_submissions" on progress_submissions;
create policy "member hands in progress_submissions" on progress_submissions
  for insert to authenticated
  with check (progress_on_team(team_id) and submitted_by = auth.uid());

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
  for select to authenticated using (
    progress_is_me(student_id) or (decision = 'include' and progress_reads_team(team_id)));

drop policy if exists "team reads progress_uploads" on progress_uploads;
drop policy if exists "chat readers read progress_uploads" on progress_uploads;
create policy "chat readers read progress_uploads" on progress_uploads
  for select to authenticated using (progress_reads_chat(chat_id));

drop policy if exists "team reads progress_messages" on progress_messages;
drop policy if exists "chat readers read progress_messages" on progress_messages;
create policy "chat readers read progress_messages" on progress_messages
  for select to authenticated using (progress_reads_chat(chat_id));

drop policy if exists "team reads progress_chat_sources" on progress_chat_sources;
create policy "team reads progress_chat_sources" on progress_chat_sources
  for select to authenticated using (progress_sees_chat(chat_id));

drop policy if exists "team reads progress_milestone_links" on progress_milestone_links;
create policy "team reads progress_milestone_links" on progress_milestone_links
  for select to authenticated using (
    progress_reads_team(team_id) and (chat_id is null or progress_sees_chat(chat_id)));

-- ------------------------------------------------------- student actions

/**
 * Include a captured chat on the team's record, or exclude it. Excluding
 * deletes it and everything captured with it: an excluded chat leaves no rows.
 * Only the student whose chat it is decides, and an included chat stays
 * (redact messages in it instead). Returns 'include' or 'exclude'.
 */
create or replace function decide_progress_chat(cid uuid, include boolean) returns text
language plpgsql security definer set search_path = public as $$
declare
  mine boolean;
  was  text;
begin
  select progress_is_me(c.student_id), c.decision into mine, was
    from progress_chats c where c.id = cid for update;
  if not found then
    raise exception 'That chat isn''t there any more';
  end if;
  if not mine then
    raise exception 'Only the person whose chat it is can decide';
  end if;
  if was = 'include' then
    if include then return 'include'; end if;
    raise exception 'That chat is already on your record. Redact messages in it instead.';
  end if;
  if include then
    update progress_chats set decision = 'include', decided_at = now() where id = cid;
    return 'include';
  end if;
  delete from progress_chats where id = cid;
  return 'exclude';
end $$;

/**
 * Redact one message in a chat of your own. Erases its text and marks it, in
 * one statement; returns when it was redacted (the first time, if it already
 * was). Staff read your included chats but cannot redact in them, and you
 * cannot redact in anyone else's.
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
  if owner_user is null or owner_user is distinct from auth.uid() then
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

/** Redact a source you added. Its words go; that it was there stays. */
create or replace function redact_progress_source(sid uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  adder_user uuid;
  was        timestamptz;
  stamp      timestamptz := now();
begin
  select st.user_id, s.redacted_at into adder_user, was
    from progress_sources s left join students st on st.id = s.added_by
   where s.id = sid
   for update of s;
  if not found then
    raise exception 'That source isn''t there any more';
  end if;
  if adder_user is null or adder_user is distinct from auth.uid() then
    raise exception 'Only the person who added a source can redact it';
  end if;
  if was is not null then
    return was;
  end if;
  update progress_sources
     set recorded = null, doi = null, url = null, note = null, short = null, summary = null,
         file_name = null, file_sha256 = null, redacted_at = stamp, redacted_by = auth.uid()
   where id = sid;
  return stamp;
end $$;

revoke all on function progress_team_course(uuid), progress_staff(uuid), progress_owner(uuid),
  progress_on_team(uuid), progress_reads_team(uuid), progress_reads_course(uuid), progress_is_me(uuid),
  progress_sees_chat(uuid), progress_reads_chat(uuid), decide_progress_chat(uuid, boolean),
  redact_progress_message(uuid), redact_progress_source(uuid)
  from public, anon;
grant execute on function progress_team_course(uuid), progress_staff(uuid), progress_owner(uuid),
  progress_on_team(uuid), progress_reads_team(uuid), progress_reads_course(uuid), progress_is_me(uuid),
  progress_sees_chat(uuid), progress_reads_chat(uuid), decide_progress_chat(uuid, boolean),
  redact_progress_message(uuid), redact_progress_source(uuid)
  to authenticated;
