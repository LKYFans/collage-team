-- 0066: claude.ai export upload for Trace (dev only).
--
-- A student uploads the export claude.ai emails them (Settings → Privacy →
-- Export data). The zip is read in the browser and never sent anywhere; the
-- student sees which chats look like group-project work, ticks the ones to put
-- on their record, and only those reach the database, here, as included chats
-- captured via `export_upload`.
--
-- Nothing recorded is ever edited. A later export is a full export, not a
-- delta: uploading a chat again adds one new upload holding only the messages
-- not recorded yet (by claude.ai's message id). A message whose text now reads
-- differently, or that is gone from the export, is listed on that upload
-- (changed_message_ids, missing_message_ids), so the thread shows it changed;
-- the record keeps what was captured first, and a redacted message stays
-- redacted. Which chats look suspicious enough to refuse outright (collage-
-- trace's capture guard) is decided before anything is sent.
--
-- A chat the student says no to is remembered by claude.ai's id alone, so
-- later uploads leave it unticked. Nobody but that student can read the list.
--
-- Students never write these tables directly. Two functions act for the
-- signed-in student only:
--   record_progress_export(team, via, chats)   put chats on the record, add new messages
--   exclude_progress_conversations(team, ids)  remember a no
--
-- LOCAL DATABASE ONLY: never applied to the live project.

-- ------------------------------------------------------------ claude.ai ids

alter table progress_messages add column if not exists claude_message_id text
  check (claude_message_id is null or length(claude_message_id) between 1 and 200);
create unique index if not exists progress_messages_claude_id_idx
  on progress_messages (chat_id, claude_message_id) where claude_message_id is not null;

/** A recorded message keeps the claude.ai id it was captured with. */
create or replace function guard_progress_message_claude_id() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.claude_message_id is distinct from old.claude_message_id then
    raise exception 'A message can be redacted, not changed';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_progress_message_claude_id on progress_messages;
create trigger trg_guard_progress_message_claude_id before update on progress_messages
  for each row execute function guard_progress_message_claude_id();

/** What a later capture found that differs from the record: claude.ai message ids. */
alter table progress_uploads add column if not exists changed_message_ids text[] not null default '{}';
alter table progress_uploads add column if not exists missing_message_ids text[] not null default '{}';

-- ------------------------------------------------------------ remembered noes

create table if not exists progress_excluded_conversations (
  student_id             uuid not null references students(id) on delete cascade,
  claude_conversation_id text not null check (length(claude_conversation_id) between 1 and 200),
  excluded_at            timestamptz not null default now(),
  primary key (student_id, claude_conversation_id)
);

alter table progress_excluded_conversations enable row level security;
revoke all on progress_excluded_conversations from anon, authenticated;
grant select on progress_excluded_conversations to authenticated;

drop policy if exists "student reads own exclusions" on progress_excluded_conversations;
create policy "student reads own exclusions" on progress_excluded_conversations
  for select to authenticated using (progress_is_me(student_id));

-- ------------------------------------------------------------ the writes

/** The caller's roster row on this team, or an error: a student only ever writes for their own team. */
create or replace function progress_me_on_team(team uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare me uuid;
begin
  select s.id into me
    from team_members m join students s on s.id = m.student_id
   where m.team_id = team and s.user_id = auth.uid();
  if me is null then
    raise exception 'You can only add chats to your own team';
  end if;
  return me;
end $$;

/**
 * Put the signed-in student's chats on their record, from a capture they made
 * themselves (`via`: export_upload, capture_extension or claude_code; the
 * Compliance API is recorded by the server, not through here). `chats` is a
 * JSON array of
 *   { claude_conversation_id, title, started_at,
 *     messages: [{ claude_message_id, role: "student" | "claude", sent_at, text }] }
 * with each message's text as the parser normalized it, in claude.ai's order.
 * Returns, per chat, what happened:
 *   { claude_conversation_id, chat_id, outcome: new | grew | unchanged | changed,
 *     added, changed, missing }
 *
 * Trust: the guard that refuses a chat (no readable text, re-keyed, mass
 * change; guardMessage in the browser) runs before this is called, and a
 * refused chat is simply never sent. The database does not re-run it. That is
 * acceptable because a student can only ever write their own record here
 * (own team, append-only, claude_message_id immutable); revisit it if anyone
 * but the student ever calls this.
 */
create or replace function record_progress_export(team uuid, via text, chats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me       uuid := progress_me_on_team(team);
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

    -- Sort the export's messages against the record: new, the same, or reading differently.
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

    -- What differs, already noted on an earlier upload of this chat, isn't noted again:
    -- the record never changes, so the same export would otherwise add an
    -- empty upload every time.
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

/**
 * Remember that the signed-in student said no to these chats, so later
 * uploads leave them unticked. Stores claude.ai's id only. A chat already on
 * the record can't be taken back this way (redact its messages instead); one
 * captured but not yet decided is removed, as decide_progress_chat does.
 */
create or replace function exclude_progress_conversations(team uuid, ids text[]) returns int
language plpgsql security definer set search_path = public as $$
declare
  me   uuid := progress_me_on_team(team);
  conv text;
  n    int := 0;
begin
  if ids is null or cardinality(ids) > 2000 then
    raise exception 'Expected at most 2000 chats';
  end if;
  foreach conv in array ids loop
    conv := nullif(btrim(conv), '');
    if conv is null then
      raise exception 'Each chat needs its claude.ai id';
    end if;
    if exists (select 1 from progress_chats
                where student_id = me and claude_conversation_id = conv and decision = 'include') then
      raise exception 'That chat is already on your record. Redact messages in it instead.';
    end if;
    delete from progress_chats where student_id = me and claude_conversation_id = conv and decision <> 'include';
    insert into progress_excluded_conversations (student_id, claude_conversation_id) values (me, conv)
    on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function progress_me_on_team(uuid), record_progress_export(uuid, text, jsonb),
  exclude_progress_conversations(uuid, text[]) from public, anon;
grant execute on function record_progress_export(uuid, text, jsonb), exclude_progress_conversations(uuid, text[])
  to authenticated;
