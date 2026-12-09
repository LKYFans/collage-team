-- 0069: a student deletes a chat of their own from the record (Trace, dev only).
--
-- Decided by the user on 9 Dec. Until now an included chat stayed on the record
-- for good, and the only way to keep something back was to redact messages in
-- it. Now its author, and only its author, can take the whole chat off again.
--
-- Deleting is excluding after the fact. The chat goes with everything captured
-- for it, in one statement: its uploads, its messages, which sources it drew
-- on, and the milestones that built on it (the foreign keys' cascades). Nothing
-- it said is kept anywhere. Unlike a redaction it leaves no marker: teammates
-- and the teaching team read what the student chose to keep, and nothing shows
-- that this chat was ever there.
--
-- Its claude.ai id is remembered as a no (progress_excluded_conversations,
-- 0066), exactly as if the student had left it unticked. So Collage Capture
-- (capture_device_record refuses an excluded chat, 0068) and later export
-- uploads leave it out. If the student ticks it again, it comes back as a new
-- chat with whatever claude.ai has by then, and the no is cleared.
--
-- Students never delete rows directly: no delete is granted on progress_chats,
-- and its guard still refuses deleting an included chat, the service role
-- included, unless delete_progress_chat names that chat while it deletes it.
--
-- LOCAL DATABASE ONLY until it merges into trace-dev and the user says to apply
-- it to collage-team-dev. Run after 0068. Safe to re-run.

/**
 * An included chat is on the record: its decision and author never change, and
 * it isn't deleted on its own. The one exception is its author deleting it
 * through delete_progress_chat, which names the chat in a setting that lasts
 * only for its transaction (progress.deleting_chat).
 */
create or replace function guard_progress_chat() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.decision = 'include' and pg_trigger_depth() <= 1
       and current_setting('progress.deleting_chat', true) is distinct from old.id::text then
      raise exception 'An included chat stays on the record unless its author deletes it.';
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

/**
 * Delete a chat of your own, with everything captured for it, and remember its
 * claude.ai id as a no. Only the student whose chat it is can do it: not a
 * teammate, not the teaching team. Returns when it was deleted.
 */
create or replace function delete_progress_chat(cid uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  owner_user uuid;
  author     uuid;
  conv       text;
  stamp      timestamptz := now();
begin
  select s.user_id, c.student_id, c.claude_conversation_id into owner_user, author, conv
    from progress_chats c join students s on s.id = c.student_id
   where c.id = cid
   for update of c;
  if not found then
    raise exception 'That chat isn''t there any more';
  end if;
  if owner_user is null or owner_user is distinct from auth.uid() then
    raise exception 'Only the person whose chat it is can delete it';
  end if;
  if conv is not null then
    insert into progress_excluded_conversations (student_id, claude_conversation_id, excluded_at)
    values (author, conv, stamp)
    on conflict (student_id, claude_conversation_id) do nothing;
  end if;
  perform set_config('progress.deleting_chat', cid::text, true);
  delete from progress_chats where id = cid;
  perform set_config('progress.deleting_chat', '', true);
  return stamp;
end $$;

revoke all on function delete_progress_chat(uuid) from public, anon;
grant execute on function delete_progress_chat(uuid) to authenticated;
