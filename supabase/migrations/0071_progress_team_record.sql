-- 0071: what a team adds to its own record besides chats.
--
-- 1. add_progress_source: a team member puts a source on the team's record,
--    or the team's own evidence (what it is, and a file's name and
--    fingerprint, never the file), with the chats of theirs that used it.
-- 2. link_progress_source / unlink_progress_source: a chat's author says
--    which of the team's sources the chat used, or takes a link back.
-- 3. A team member names the team's project (progress_projects).
--
-- Nothing else is needed for the rest of what a team does on Progress:
-- handing work in for a milestone is 0064's "member hands in
-- progress_submissions", and the course owner's plan (week 1, the
-- own-evidence share, milestones) is 0064's owner policies.
--
-- Runs after 0064 and 0066 (it does not need 0069 or 0070). Safe to run twice.

do $$ begin
  if to_regprocedure('public.progress_on_team(uuid)') is null then
    raise exception 'Missing progress_on_team -- run 0064 before this file.';
  end if;
  if to_regclass('public.progress_chat_sources') is null then
    raise exception 'Missing progress_chat_sources -- run 0064 before this file.';
  end if;
end $$;

-- --------------------------------------------------------------- sources

/** The caller's roster row on this team, or an error. */
create or replace function progress_member_of(team uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare me uuid;
begin
  select s.id into me
    from team_members m join students s on s.id = m.student_id
   where m.team_id = team and s.user_id = auth.uid()
   order by s.id
   limit 1;
  if me is null then
    raise exception 'You can only add to your own team''s record';
  end if;
  return me;
end $$;

/**
 * Put a source on the team's record, as the signed-in student, now. `source`:
 *   { kind: "source" | "evidence", recorded, doi?, url?, note?, short?,
 *     summary?, file_name?, file_sha256? }
 * `recorded` is the source in the student's words (the reference list is
 * formatted from it), or for own evidence what it is. `chats` are chats of the
 * caller's own, on this team and on the record, that used it.
 * Returns the source's id.
 */
create or replace function add_progress_source(team uuid, source jsonb, chats uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me    uuid := progress_member_of(team);
  k     text := coalesce(nullif(btrim(source->>'kind'), ''), 'source');
  rec   text := nullif(btrim(coalesce(source->>'recorded', '')), '');
  doi   text := nullif(btrim(coalesce(source->>'doi', '')), '');
  link  text := nullif(btrim(coalesce(source->>'url', '')), '');
  fname text := nullif(btrim(coalesce(source->>'file_name', '')), '');
  fsha  text := nullif(lower(btrim(coalesce(source->>'file_sha256', ''))), '');
  sid   uuid;
  c     uuid;
begin
  if k not in ('source', 'evidence') then
    raise exception 'A source is a source or the team''s own evidence';
  end if;
  if rec is null then
    raise exception 'Say what the source is';
  end if;
  if length(coalesce(doi, '')) > 300 or length(coalesce(link, '')) > 2000 or length(coalesce(fname, '')) > 300 then
    raise exception 'That link or file name is too long';
  end if;
  if (fname is null) <> (fsha is null) then
    raise exception 'A file needs its name and its fingerprint';
  end if;
  if k = 'source' and fname is not null then
    raise exception 'Only own evidence carries a file';
  end if;
  if exists (
    select 1 from unnest(coalesce(chats, '{}')) x(id)
     where not exists (
       select 1 from progress_chats ch
        where ch.id = x.id and ch.team_id = team and ch.decision = 'include' and progress_is_me(ch.student_id))) then
    raise exception 'You can only link your own chats on the record';
  end if;

  insert into progress_sources (team_id, kind, recorded, doi, url, note, short, summary, file_name, file_sha256, added_by)
  values (team, k, rec, doi, link,
          nullif(btrim(coalesce(source->>'note', '')), ''),
          nullif(btrim(coalesce(source->>'short', '')), ''),
          nullif(btrim(coalesce(source->>'summary', '')), ''),
          fname, fsha, me)
  returning id into sid;

  foreach c in array coalesce(chats, '{}') loop
    insert into progress_chat_sources (chat_id, source_id) values (c, sid) on conflict do nothing;
  end loop;
  return sid;
end $$;

/** The chat's author, on the record, and a source of the same team that is still there; else an error. */
create or replace function progress_check_link(chat uuid, source uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (
    select 1 from progress_chats ch
     where ch.id = chat and ch.decision = 'include' and progress_is_me(ch.student_id)) then
    raise exception 'You can only link sources to your own chats';
  end if;
  if not exists (
    select 1 from progress_sources s join progress_chats ch on ch.team_id = s.team_id
     where s.id = source and ch.id = chat and s.redacted_at is null) then
    raise exception 'That source isn''t on your team''s record';
  end if;
end $$;

/** Say a chat of the caller's own used one of the team's sources. Linking twice is fine. */
create or replace function link_progress_source(chat uuid, source uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform progress_check_link(chat, source);
  insert into progress_chat_sources (chat_id, source_id) values (chat, source) on conflict do nothing;
end $$;

/** Take back that a chat of the caller's own used a source. The source stays on the record. */
create or replace function unlink_progress_source(chat uuid, source uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from progress_chats ch
     where ch.id = chat and ch.decision = 'include' and progress_is_me(ch.student_id)) then
    raise exception 'You can only link sources to your own chats';
  end if;
  delete from progress_chat_sources where chat_id = chat and source_id = source;
end $$;

revoke all on function progress_member_of(uuid), progress_check_link(uuid, uuid),
  add_progress_source(uuid, jsonb, uuid[]), link_progress_source(uuid, uuid), unlink_progress_source(uuid, uuid)
  from public, anon, authenticated;
grant execute on function add_progress_source(uuid, jsonb, uuid[]), link_progress_source(uuid, uuid),
  unlink_progress_source(uuid, uuid) to authenticated;

-- --------------------------------------------------------- the project

-- 0064 granted insert and update on progress_projects; until now only the
-- course owner had a policy to use them. A team names its own project.
drop policy if exists "member names progress_projects" on progress_projects;
create policy "member names progress_projects" on progress_projects
  for insert to authenticated with check (progress_on_team(team_id));
drop policy if exists "member renames progress_projects" on progress_projects;
create policy "member renames progress_projects" on progress_projects
  for update to authenticated using (progress_on_team(team_id)) with check (progress_on_team(team_id));

/** When the project was last named, set by the database. */
create or replace function stamp_progress_project() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_stamp_progress_project on progress_projects;
create trigger trg_stamp_progress_project before insert or update on progress_projects
  for each row execute function stamp_progress_project();
