-- 0068: Collage Capture, the browser extension, for Trace (dev only).
--
-- Collage Capture runs in the student's own browser. It reads their chats from
-- claude.ai with the session that browser is already signed in with, about
-- every 5 hours or when someone presses "Scan now", and talks to Collage with
-- a device token. The extension itself lives in collage-trace (extension/);
-- this is the Collage side of it, ported from collage-trace's 0008.
--
-- What it may record (the same rule as every capture path):
--   * a chat the student included: its new messages, append-only;
--   * a new chat only if the student switched on "record new chats in this
--     Claude Project" in the extension and it is in that project (the server
--     also holds back chats that look personal: app/api/capture/commit);
--   * nothing else. New chats wait in the student's browser until they tick
--     or untick them on "Add chats from claude.ai", which saves through
--     record_progress_export / exclude_progress_conversations as before.
--
-- No service-role key is involved. The extension's token is checked here, in
-- security-definer functions that anyone may call but that do nothing without
-- a live token. Only its sha256 is stored. The extension reaches them through
-- app/api/link and app/api/capture/*, which keep collage-trace's API.
--
--   capture_link_codes   one-time codes (10 minutes) a student makes to link the extension
--   capture_devices      linked extensions: token hash, revoked when unlinked or replaced
--   capture_status       one row per student account: which enrolment it records for,
--                        the standing auto-record choice, the last scan (counts only)
--                        and the latest "Scan now" request
--
-- Signed-in student:  capture_new_link_code(sid)  capture_unlink()
-- Student or staff:   capture_request_scan(sid)   capture_status_of(sids)
-- Extension (token):  capture_link(code, …)  capture_device_state / _poll / _report /
--                     _settings / _unlink / _chat / _record
--
-- record_progress_export's body moves into progress_record_chats_as(me, team,
-- via, chats), unchanged, so the extension's writes and the upload screen's
-- are recorded by the same code. record_progress_export now calls it.
--
-- LOCAL / DEV DATABASE ONLY: never applied to the live project. Safe to re-run.

-- ------------------------------------------------------------------ tables

create table if not exists capture_link_codes (
  code       text primary key check (code ~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  user_id    uuid not null references auth.users(id) on delete cascade,
  /** The enrolment the extension will record for. */
  student_id uuid not null references students(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at    timestamptz
);
create index if not exists capture_link_codes_user_idx on capture_link_codes (user_id);

create table if not exists capture_devices (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  /** sha256 of the token; the token itself is shown to the extension once and never stored. */
  token_sha256 text not null unique,
  label        text check (label is null or length(label) <= 200),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists capture_devices_user_idx on capture_devices (user_id);

create table if not exists capture_status (
  user_id              uuid primary key references auth.users(id) on delete cascade,
  student_id           uuid references students(id) on delete set null,
  device_id            uuid references capture_devices(id) on delete set null,
  extension_version    text check (extension_version is null or length(extension_version) <= 40),
  linked_at            timestamptz not null default now(),
  unlinked_at          timestamptz,
  /** Standing choice made in the extension. Off by default; needs a chosen project. */
  auto_include_project boolean not null default false,
  claude_project_id    text check (claude_project_id is null or length(claude_project_id) <= 200),
  claude_project_name  text check (claude_project_name is null or length(claude_project_name) <= 300),
  scan_requested_at    timestamptz,
  scan_requested_by    uuid references auth.users(id) on delete set null,
  last_scan_at         timestamptz,
  /** Counts only (chats seen, recorded, waiting, …) and a generic problem line. Never titles or text. */
  last_scan            jsonb not null default '{}'::jsonb,
  updated_at           timestamptz not null default now(),
  check (not auto_include_project or claude_project_id is not null)
);
create index if not exists capture_status_student_idx on capture_status (student_id);

-- Nobody reads or writes these directly: the functions below are the only way in.
alter table capture_link_codes enable row level security;
alter table capture_devices enable row level security;
alter table capture_status enable row level security;
revoke all on capture_link_codes, capture_devices, capture_status from anon, authenticated;

create or replace function capture_status_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_capture_status_touch on capture_status;
create trigger trg_capture_status_touch before update on capture_status
  for each row execute function capture_status_touch();

-- ------------------------------------------------------------------ helpers

/** The enrolment's team in its course's current team set: the team the Progress tab shows. */
create or replace function capture_team_of(sid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id
    from students s
    join courses c on c.id = s.course_id
    join teams t on t.team_set_id = c.current_team_set_id
    join team_members m on m.team_id = t.id and m.student_id = s.id
   where s.id = sid
   order by t.position, t.id
   limit 1;
$$;

/** The linked extension behind a token, or an error the API turns into 401. */
create or replace function capture_device(token text) returns capture_status
language plpgsql security definer set search_path = public as $$
declare
  dev capture_devices;
  st  capture_status;
begin
  select * into dev from capture_devices
   where token_sha256 = progress_sha256(coalesce(token, '')) and revoked_at is null;
  if not found then
    raise exception 'Collage Capture is not linked' using errcode = '28000';
  end if;
  select * into st from capture_status
   where user_id = dev.user_id and device_id = dev.id and unlinked_at is null;
  if not found or st.student_id is null then
    raise exception 'Collage Capture is not linked' using errcode = '28000';
  end if;
  update capture_devices set last_used_at = now()
   where id = dev.id and (last_used_at is null or last_used_at < now() - interval '5 minutes');
  return st;
end $$;

/** A fresh device token: 256 random bits, as hex. */
create or replace function capture_new_token() returns text
language sql volatile set search_path = public, extensions as $$
  select 'cc_' || encode(extensions.gen_random_bytes(32), 'hex');
$$;

/** A link code like K7QD-3XPA, from an alphabet without 0/O or 1/I. */
create or replace function capture_new_code() returns text
language plpgsql volatile set search_path = public, extensions as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea := extensions.gen_random_bytes(8);
  drawn text := '';
begin
  for i in 0..7 loop
    drawn := drawn || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
    if i = 3 then drawn := drawn || '-'; end if;
  end loop;
  return drawn;
end $$;

-- ------------------------------------------------------------------ the record (moved from 0066)

/**
 * record_progress_export's body, for a given roster row `me` on `team`. Not
 * callable by anyone but the functions here: record_progress_export (the
 * signed-in student) and capture_device_record (a linked extension). See 0066
 * for what it does and what it returns.
 */
create or replace function progress_record_chats_as(me uuid, team uuid, via text, chats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  stamp    timestamptz := now();
  c        jsonb;
  m        jsonb;
  conv     text;
  mid      text;
  cid      uuid;
  chat_tm  uuid;
  was      text;
  upl      uuid;
  pos      int;
  hash     text;
  seen     text[];
  fresh    jsonb[];
  differs  text[];
  missing  text[];
  noted    text[];
  is_new   boolean;
  result   jsonb := '[]'::jsonb;
begin
  if me is null or team is null then
    raise exception 'You can only add chats to your own team';
  end if;
  if via is null or via not in ('export_upload', 'capture_extension', 'claude_code') then
    raise exception 'Chats arrive from a claude.ai export, Collage Capture or Claude Code';
  end if;
  if chats is null or jsonb_typeof(chats) <> 'array' then
    raise exception 'Expected a list of chats';
  end if;
  if jsonb_array_length(chats) > 500 then
    raise exception 'Add at most 500 chats at a time';
  end if;

  for c in select value from jsonb_array_elements(chats) loop
    conv := nullif(btrim(c->>'claude_conversation_id'), '');
    if conv is null then
      raise exception 'Each chat needs its claude.ai id';
    end if;
    if jsonb_typeof(c->'messages') is distinct from 'array' then
      raise exception 'Each chat needs its messages';
    end if;

    select id, team_id, decision into cid, chat_tm, was
      from progress_chats where student_id = me and claude_conversation_id = conv for update;
    is_new := not found;
    if is_new then
      if jsonb_array_length(c->'messages') = 0 then
        raise exception 'A chat needs at least one message';
      end if;
      insert into progress_chats (team_id, student_id, claude_conversation_id, title, claude_url,
                                  decision, decided_at, started_at)
      values (team, me, conv,
              left(coalesce(nullif(btrim(c->>'title'), ''), 'Untitled chat'), 300),
              'https://claude.ai/chat/' || conv,
              'include', stamp, (c->>'started_at')::timestamptz)
      returning id into cid;
    else
      if chat_tm <> team then
        raise exception 'That chat is on your record for another team';
      end if;
      if was <> 'include' then
        update progress_chats set decision = 'include', decided_at = stamp where id = cid;
      end if;
    end if;
    delete from progress_excluded_conversations where student_id = me and claude_conversation_id = conv;

    -- Sort the capture's messages against the record: new, the same, or reading differently.
    seen := '{}';
    fresh := '{}';
    differs := '{}';
    for m in select value from jsonb_array_elements(c->'messages') loop
      mid := nullif(btrim(m->>'claude_message_id'), '');
      if mid is null then
        raise exception 'Each message needs its claude.ai id';
      end if;
      if mid = any(seen) then
        continue;
      end if;
      seen := seen || mid;
      select content_hash into hash from progress_messages where chat_id = cid and claude_message_id = mid;
      if not found then
        fresh := fresh || m;
      elsif hash <> progress_sha256(coalesce(m->>'text', '')) then
        differs := differs || mid;
      end if;
    end loop;
    select coalesce(array_agg(claude_message_id order by position), '{}') into missing from progress_messages
     where chat_id = cid and claude_message_id is not null and not (claude_message_id = any(seen));

    -- What differs, already noted on an earlier capture of this chat, isn't noted again.
    select coalesce(array_agg(x), '{}') into noted
      from progress_uploads u, unnest(u.changed_message_ids || u.missing_message_ids) x
     where u.chat_id = cid;

    -- One upload for this capture, if it found anything: the new messages, and what differs.
    if cardinality(fresh) > 0 or not (differs <@ noted and missing <@ noted) then
      insert into progress_uploads (chat_id, captured_at, via, changed_message_ids, missing_message_ids)
      values (cid, stamp, via, differs, missing)
      returning id into upl;
      select coalesce(max(position), 0) into pos from progress_messages where chat_id = cid;
      foreach m in array fresh loop
        pos := pos + 1;
        insert into progress_messages (chat_id, upload_id, position, role, sent_at, body, claude_message_id)
        values (cid, upl, pos, m->>'role', (m->>'sent_at')::timestamptz, coalesce(m->>'text', ''), m->>'claude_message_id');
      end loop;
    end if;

    result := result || jsonb_build_object(
      'claude_conversation_id', conv,
      'chat_id', cid,
      'outcome', case when is_new then 'new'
                      when cardinality(differs) > 0 or cardinality(missing) > 0 then 'changed'
                      when cardinality(fresh) > 0 then 'grew'
                      else 'unchanged' end,
      'added', cardinality(fresh),
      'changed', cardinality(differs),
      'missing', cardinality(missing));
  end loop;
  return result;
end $$;

/** As in 0066: the signed-in student's own chats, for their own team. Same signature, same grants. */
create or replace function record_progress_export(team uuid, via text, chats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return progress_record_chats_as(progress_me_on_team(team), team, via, chats);
end $$;

-- ------------------------------------------------------------------ the student's side

/** A one-time code (10 minutes) to link Collage Capture to this enrolment. Earlier unused codes stop working. */
create or replace function capture_new_link_code(sid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  new_code text;
  expires timestamptz := now() + interval '10 minutes';
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not exists (select 1 from students where id = sid and user_id = uid) then
    raise exception 'Only students link Collage Capture' using errcode = '42501';
  end if;
  if capture_team_of(sid) is null then
    raise exception 'You''re not on a team yet';
  end if;
  delete from capture_link_codes where user_id = uid and (used_at is null or expires_at < now() - interval '1 day');
  loop
    new_code := capture_new_code();
    begin
      insert into capture_link_codes (code, user_id, student_id, expires_at) values (new_code, uid, sid, expires);
      exit;
    exception when unique_violation then
      -- vanishingly rare: draw again
    end;
  end loop;
  return jsonb_build_object('code', new_code, 'expires_at', expires);
end $$;

/**
 * "Scan now". The student may ask for their own scan; the course's staff
 * (owner, TFs) may ask for any student on it. Returns the request time, or
 * raises if not allowed or the extension isn't linked. A scan records only
 * what the student has already agreed to.
 */
create or replace function capture_request_scan(sid uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  t timestamptz := now();
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not progress_is_me(sid) and not progress_staff((select course_id from students where id = sid)) then
    raise exception 'You can''t ask for this scan' using errcode = '42501';
  end if;
  update capture_status set scan_requested_at = t, scan_requested_by = uid
   where student_id = sid and unlinked_at is null and device_id is not null;
  if not found then
    raise exception 'Collage Capture isn''t linked for this student' using errcode = 'P0002';
  end if;
  return t;
end $$;

/** The signed-in student unlinks the extension: its token stops working at once. */
create or replace function capture_unlink() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  update capture_devices set revoked_at = now() where user_id = uid and revoked_at is null;
  update capture_status set unlinked_at = now(), device_id = null, auto_include_project = false
   where user_id = uid and unlinked_at is null;
end $$;

/**
 * Collage Capture's status for these enrolments: the caller's own, and, for
 * the course's staff, their students'. Others are left out. Counts only.
 */
create or replace function capture_status_of(sids uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'student_id', st.student_id,
           'linked', st.unlinked_at is null and st.device_id is not null,
           'linked_at', st.linked_at,
           'unlinked_at', st.unlinked_at,
           'extension_version', st.extension_version,
           'auto_include_project', st.auto_include_project,
           'claude_project_name', st.claude_project_name,
           'scan_requested_at', st.scan_requested_at,
           'last_scan_at', st.last_scan_at,
           'last_scan', st.last_scan) order by st.linked_at), '[]'::jsonb)
    from capture_status st
    join students s on s.id = st.student_id
   where st.student_id = any(coalesce(sids, '{}'))
     and (s.user_id = auth.uid() or progress_staff(s.course_id));
$$;

-- ------------------------------------------------------------------ the extension's side (token)

/**
 * POST /api/link: exchange a one-time code for a device token. Linking again
 * revokes the earlier extension of the same account, so one browser at a time.
 */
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
  insert into capture_status (user_id, student_id, device_id, extension_version, linked_at, unlinked_at)
  values (claimed.user_id, claimed.student_id, dev, left(version, 40), now(), null)
  on conflict (user_id) do update
    set student_id = excluded.student_id, device_id = excluded.device_id,
        extension_version = excluded.extension_version, linked_at = excluded.linked_at, unlinked_at = null,
        scan_requested_at = null, scan_requested_by = null, last_scan_at = null, last_scan = default;
  select u.email into email from auth.users u where u.id = claimed.user_id;
  return jsonb_build_object('token', token, 'user_id', claimed.user_id, 'user_email', coalesce(email, ''),
                            'student_id', claimed.student_id);
end $$;

/**
 * GET /api/capture/state: who the extension records for, the standing
 * choices, and the decision on every chat the student decided on before
 * (claude.ai id, decision, message count: no titles or text), so the
 * extension never fetches a chat the student left out.
 */
create or replace function capture_device_state(token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  team uuid := capture_team_of(st.student_id);
  me jsonb;
  tm jsonb;
  convs jsonb;
begin
  select jsonb_build_object('id', st.user_id, 'email', coalesce(u.email, ''), 'name', s.name)
    into me
    from students s left join auth.users u on u.id = st.user_id
   where s.id = st.student_id;
  select jsonb_build_object('id', t.id, 'name', t.name, 'course_code', coalesce(c.code, ''),
                            'course_title', c.name, 'term_starts_on', pt.week1_starts_on)
    into tm
    from teams t
    join team_sets ts on ts.id = t.team_set_id
    join courses c on c.id = ts.course_id
    left join progress_terms pt on pt.course_id = c.id
   where t.id = team;
  select coalesce(jsonb_agg(x order by x->>'claude_conversation_id'), '[]'::jsonb) into convs from (
    select jsonb_build_object('claude_conversation_id', pc.claude_conversation_id, 'decision', 'include',
                              'message_count', (select count(*) from progress_messages pm
                                                 where pm.chat_id = pc.id and pm.claude_message_id is not null)) x
      from progress_chats pc
     where pc.student_id = st.student_id and pc.decision = 'include' and pc.claude_conversation_id is not null
    union all
    select jsonb_build_object('claude_conversation_id', e.claude_conversation_id, 'decision', 'exclude', 'message_count', 0)
      from progress_excluded_conversations e
     where e.student_id = st.student_id
  ) q;
  return jsonb_build_object(
    'user', me,
    'team', tm,
    'settings', jsonb_build_object('auto_include_project', st.auto_include_project,
                                   'claude_project_id', st.claude_project_id,
                                   'claude_project_name', st.claude_project_name),
    'scan_requested_at', st.scan_requested_at,
    'last_scan_at', st.last_scan_at,
    'conversations', convs);
end $$;

/** GET /api/capture/poll (every minute): has anyone pressed "Scan now" since the last scan? */
create or replace function capture_device_poll(token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st capture_status := capture_device(token);
begin
  return jsonb_build_object(
    'scan_requested_at', st.scan_requested_at,
    'last_scan_at', st.last_scan_at,
    'scan_due', st.scan_requested_at is not null and (st.last_scan_at is null or st.scan_requested_at > st.last_scan_at));
end $$;

/** POST /api/capture/report: a scan's outcome, counts only. Stamps last_scan_at with the database's time. */
create or replace function capture_device_report(token text, counts jsonb, problem text default null, version text default null) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  t timestamptz := now();
  k text;
begin
  if counts is null or jsonb_typeof(counts) <> 'object' then
    raise exception 'Expected counts' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(counts) loop
    if jsonb_typeof(counts->k) <> 'number' then
      raise exception 'Counts are numbers' using errcode = '22023';
    end if;
  end loop;
  update capture_status
     set last_scan_at = t,
         last_scan = counts || jsonb_build_object('problem', left(problem, 300)),
         extension_version = coalesce(left(version, 40), extension_version)
   where user_id = st.user_id;
  return t;
end $$;

/** POST /api/capture/settings: the standing choices made in the extension. Auto-recording needs a project. */
create or replace function capture_device_settings(token text, project_id text, project_name text, auto boolean, version text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  pid text := nullif(btrim(coalesce(project_id, '')), '');
begin
  update capture_status
     set claude_project_id = left(pid, 200),
         claude_project_name = case when pid is null then null else left(project_name, 300) end,
         auto_include_project = coalesce(auto, false) and pid is not null,
         extension_version = coalesce(left(version, 40), extension_version)
   where user_id = st.user_id
  returning * into st;
  return jsonb_build_object('auto_include_project', st.auto_include_project,
                            'claude_project_id', st.claude_project_id,
                            'claude_project_name', st.claude_project_name);
end $$;

/** POST /api/capture/unlink: the student pressed "Unlink" in the extension. */
create or replace function capture_device_unlink(token text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  t timestamptz := now();
begin
  update capture_devices set revoked_at = t where id = st.device_id;
  update capture_status set unlinked_at = t, device_id = null, auto_include_project = false where user_id = st.user_id;
  return t;
end $$;

/**
 * Before a commit: what the record holds for one chat (the student's decision,
 * and each recorded message's claude.ai id and text hash), so the server can
 * run the capture guard. Ids and hashes only.
 */
create or replace function capture_device_chat(token text, conversation_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  conv text := btrim(coalesce(conversation_id, ''));
  cid uuid;
  msgs jsonb;
begin
  if exists (select 1 from progress_excluded_conversations
              where student_id = st.student_id and claude_conversation_id = conv) then
    return jsonb_build_object('decision', 'exclude', 'chat_id', null, 'messages', '[]'::jsonb, 'settings', null);
  end if;
  select id into cid from progress_chats
   where student_id = st.student_id and claude_conversation_id = conv and decision = 'include';
  if cid is not null then
    select coalesce(jsonb_agg(jsonb_build_object('claude_message_id', claude_message_id, 'content_hash', content_hash)
                              order by position), '[]'::jsonb)
      into msgs from progress_messages where chat_id = cid and claude_message_id is not null;
  end if;
  return jsonb_build_object(
    'decision', case when cid is null then null else 'include' end,
    'chat_id', cid,
    'messages', coalesce(msgs, '[]'::jsonb),
    'settings', jsonb_build_object('auto_include_project', st.auto_include_project,
                                   'claude_project_id', st.claude_project_id));
end $$;

/**
 * POST /api/capture/commit: record one chat the extension read, as a capture
 * via Collage Capture. Allowed only for a chat the student included, or, with
 * `auto`, a new chat in the Claude Project the student chose for automatic
 * recording. Everything else raises and nothing is written. The server holds
 * back chats that look personal and runs the capture guard before calling
 * this; a token only ever writes its own student's record.
 * `chat` is one chat in record_progress_export's shape.
 */
create or replace function capture_device_record(token text, chat jsonb, auto boolean default false, project_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  team uuid := capture_team_of(st.student_id);
  conv text := nullif(btrim(coalesce(chat->>'claude_conversation_id', '')), '');
  recorded jsonb;
begin
  if team is null then
    raise exception 'You''re not on a team in Collage yet' using errcode = '42501';
  end if;
  if conv is null then
    raise exception 'Each chat needs its claude.ai id' using errcode = '22023';
  end if;
  if exists (select 1 from progress_excluded_conversations
              where student_id = st.student_id and claude_conversation_id = conv) then
    raise exception 'skip_excluded: You left this chat out, so it is not recorded.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from progress_chats
                  where student_id = st.student_id and claude_conversation_id = conv and decision = 'include') then
    if not (coalesce(auto, false) and st.auto_include_project and st.claude_project_id is not null
            and st.claude_project_id = project_id) then
      raise exception 'wait: This chat is new: it waits for you to decide in Collage.' using errcode = 'P0001';
    end if;
  end if;
  recorded := progress_record_chats_as(st.student_id, team, 'capture_extension', jsonb_build_array(chat));
  return recorded->0;
end $$;

-- ------------------------------------------------------------------ grants

revoke all on function capture_team_of(uuid), capture_device(text), capture_new_token(), capture_new_code(),
  progress_record_chats_as(uuid, uuid, text, jsonb) from public, anon, authenticated;

revoke all on function capture_new_link_code(uuid), capture_request_scan(uuid), capture_unlink(),
  capture_status_of(uuid[]) from public, anon;
grant execute on function capture_new_link_code(uuid), capture_request_scan(uuid), capture_unlink(),
  capture_status_of(uuid[]) to authenticated;

-- The token is the credential: these do nothing without a live one.
revoke all on function capture_link(text, text, text), capture_device_state(text), capture_device_poll(text),
  capture_device_report(text, jsonb, text, text), capture_device_settings(text, text, text, boolean, text),
  capture_device_unlink(text), capture_device_chat(text, text), capture_device_record(text, jsonb, boolean, text)
  from public;
grant execute on function capture_link(text, text, text), capture_device_state(text), capture_device_poll(text),
  capture_device_report(text, jsonb, text, text), capture_device_settings(text, text, text, boolean, text),
  capture_device_unlink(text), capture_device_chat(text, text), capture_device_record(text, jsonb, boolean, text)
  to anon, authenticated;
