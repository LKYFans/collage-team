-- 0074: Collage Capture records the team's Claude Project on its own by default.
--
-- Run in Supabase → SQL Editor, after 0068 (it does not need 0069–0073). Safe to re-run.
--
-- DECIDED by the user (9 Dec, and again 10 Dec): the extension's "Auto-record
-- project chats" is on unless the student switches it off. A new chat in the
-- team's Claude Project then reaches the record at the next scan with nothing
-- for the student to do, except one that looks personal (held in their
-- browser) or one the capture guard flags.
--
-- BEFORE: automatic recording started off. The student had to pick the team's
-- project in the extension and switch it on, and unlinking switched it off
-- again, so every new chat waited for the student to open Add chats.
--
-- NOW:
--
--   choices_saved_at            when the student last saved their choices in the
--                               extension. Until then the defaults hold.
--   capture_device_settings     gains `guess`. With it, the extension fills in the
--     (..., guess)              team's Claude Project it picked out by name, with
--                               automatic recording on, but only while the student
--                               has saved nothing and no project is set. A guess
--                               never overrides a choice. Without it (Save in the
--                               extension) the choice is recorded as before, and its
--                               time. The answer says whether a choice was made.
--   unlinking                   keeps the choice, so linking again for the same
--                               enrolment picks up where it was.
--   linking for another         (the same account in another course) starts from the
--     enrolment                 defaults: a project chosen for one course never
--                               records into another. Before, linking for another
--                               course without unlinking carried the choice over.
--   backfill                    a row that already has a project counts as chosen:
--                               it was picked in the extension, so nothing already
--                               set changes.
--
-- NOT CHANGED: what may be recorded without the student. capture_device_record
-- still takes a new chat only when it is sent with `auto`, automatic recording
-- is on, and the chat is in the project on file; the server's personal-chat
-- check and capture guard still run first (src/trace/supabase/captureDevice.ts).
-- capture_device_state is not touched (0073 replaces it).

alter table capture_status add column if not exists choices_saved_at timestamptz;

comment on column capture_status.choices_saved_at is
  'When the student last saved their choices in Collage Capture (0074). Null: the defaults hold, and the extension may fill in the team''s project.';

update capture_status
   set choices_saved_at = updated_at
 where choices_saved_at is null and claude_project_id is not null;

-- ------------------------------------------------------------ the choice
-- A new argument with a default would sit beside the old function as a second
-- one, so the old one goes first.
drop function if exists capture_device_settings(text, text, text, boolean, text);

/**
 * POST /api/capture/settings: the standing choices made in the extension, or,
 * with `guess`, the team's Claude Project the extension picked out while the
 * student has chosen nothing. Automatic recording needs a project.
 */
create or replace function capture_device_settings(token text, project_id text, project_name text, auto boolean,
                                                   version text default null, guess boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  pid text := nullif(btrim(coalesce(project_id, '')), '');
begin
  if coalesce(guess, false) then
    -- Only fills a gap: never replaces a project on file, never undoes a choice.
    if st.choices_saved_at is null and st.claude_project_id is null and pid is not null then
      update capture_status
         set claude_project_id = left(pid, 200),
             claude_project_name = left(project_name, 300),
             auto_include_project = true,
             extension_version = coalesce(left(version, 40), extension_version)
       where user_id = st.user_id
      returning * into st;
    end if;
  else
    update capture_status
       set claude_project_id = left(pid, 200),
           claude_project_name = case when pid is null then null else left(project_name, 300) end,
           auto_include_project = coalesce(auto, false) and pid is not null,
           choices_saved_at = now(),
           extension_version = coalesce(left(version, 40), extension_version)
     where user_id = st.user_id
    returning * into st;
  end if;
  return jsonb_build_object('auto_include_project', st.auto_include_project,
                            'claude_project_id', st.claude_project_id,
                            'claude_project_name', st.claude_project_name,
                            'chosen', st.choices_saved_at is not null);
end $$;

revoke all on function capture_device_settings(text, text, text, boolean, text, boolean) from public;
grant execute on function capture_device_settings(text, text, text, boolean, text, boolean) to anon, authenticated;

-- ------------------------------------------------------------ linking
-- As 0068, except that the standing choice is kept only for the same enrolment.
create or replace function capture_link(code text, version text default null, label text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  claimed capture_link_codes;
  token text := capture_new_token();
  dev uuid;
  email text;
begin
  update capture_link_codes l set used_at = now()
   where l.code = upper(btrim(coalesce(capture_link.code, ''))) and l.used_at is null and l.expires_at > now()
  returning l.* into claimed;
  if not found then
    raise exception 'code expired or already used' using errcode = 'P0002';
  end if;
  update capture_devices set revoked_at = now() where user_id = claimed.user_id and revoked_at is null;
  insert into capture_devices (user_id, token_sha256, label)
  values (claimed.user_id, progress_sha256(token), left(coalesce(nullif(btrim(label), ''), 'Collage Capture (browser)'), 200))
  returning id into dev;
  -- A new link is a new extension: it starts with a scan of its own, so an
  -- earlier extension's last scan and any "Scan now" asked of it are cleared.
  -- The standing choice carries over for the same enrolment; for another one
  -- (the same account in another course) it starts from the defaults.
  insert into capture_status (user_id, student_id, device_id, extension_version, linked_at, unlinked_at)
  values (claimed.user_id, claimed.student_id, dev, left(version, 40), now(), null)
  on conflict (user_id) do update
    set student_id = excluded.student_id, device_id = excluded.device_id,
        extension_version = excluded.extension_version, linked_at = excluded.linked_at, unlinked_at = null,
        scan_requested_at = null, scan_requested_by = null, last_scan_at = null, last_scan = default,
        claude_project_id = case when capture_status.student_id is not distinct from excluded.student_id
                                 then capture_status.claude_project_id end,
        claude_project_name = case when capture_status.student_id is not distinct from excluded.student_id
                                   then capture_status.claude_project_name end,
        auto_include_project = capture_status.auto_include_project
                               and capture_status.student_id is not distinct from excluded.student_id,
        choices_saved_at = case when capture_status.student_id is not distinct from excluded.student_id
                                then capture_status.choices_saved_at end;
  select u.email into email from auth.users u where u.id = claimed.user_id;
  return jsonb_build_object('token', token, 'user_id', claimed.user_id, 'user_email', coalesce(email, ''),
                            'student_id', claimed.student_id);
end $$;

-- ------------------------------------------------------------ unlinking
-- As 0068, except that the standing choice is kept: the token stops working at
-- once, so nothing is recorded while unlinked either way.

/** The signed-in student unlinks the extension: its token stops working at once. */
create or replace function capture_unlink() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  update capture_devices set revoked_at = now() where user_id = uid and revoked_at is null;
  update capture_status set unlinked_at = now(), device_id = null
   where user_id = uid and unlinked_at is null;
end $$;

/** POST /api/capture/unlink: the student pressed "Unlink" in the extension. */
create or replace function capture_device_unlink(token text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  t timestamptz := now();
begin
  update capture_devices set revoked_at = t where id = st.device_id;
  update capture_status set unlinked_at = t, device_id = null where user_id = st.user_id;
  return t;
end $$;
