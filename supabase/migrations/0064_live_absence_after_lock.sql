-- Live questions, team mode: the "you're marked absent" check waits for the
-- team's lock (0064).
--
-- Run in Supabase → SQL Editor, after 0063. Safe to re-run.
--
-- vote_live_leader, confirm_live_leader, set_live_absences and
-- reopen_live_leader each call live_team_caller, which refuses a student
-- marked absent, and only then lock the team's live_team_setup row
-- (live_setup_for_update). An absence that commits between the two goes
-- unseen. The likely case: the leader taps A3 absent on the roll just as A3
-- presses Change leader. A3 passes the check, waits for the roll's lock, and
-- once the roll commits clears the team's leader, though A3 is now marked
-- absent. In either order one after the other A3 would have been refused.
--
-- So live_team_caller now takes the team's lock first and checks absence
-- after it, reading what the roll (or a sheet save) just committed. The four
-- RPCs are unchanged: their own live_setup_for_update call finds the row
-- already locked and returns it at once.
--
-- Nothing else changes: the same checks, the same messages, in the same
-- order for the caller. Locks are taken in the same order as before
-- (live_state, then live_team_setup), so no new deadlock.

-- ---------------------------------------------------------------- prereqs
do $$
declare missing text;
begin
  select string_agg(want.fn, ', ' order by want.fn)
    into missing
    from (values
      ('live_student_reads(uuid)'),
      ('live_my_student(uuid)'),
      ('live_my_team(uuid)'),
      ('live_absent(uuid, uuid)'),
      ('live_setup_for_update(uuid, uuid)'),
      ('live_team_caller(uuid)')
    ) as want(fn)
   where to_regprocedure('public.' || want.fn) is null;

  if missing is not null then
    raise exception 'Missing helper functions (%) -- run 0051 before this file.', missing;
  end if;
end $$;

-- ---------------------------------------------------------------- helpers
/**
 * The caller, as a member of a team in a running session who is there: their
 * student and team. Raises what cast_vote raises otherwise. FOR SHARE on the
 * state row, so a close can't land halfway through; then the team's setup row
 * FOR UPDATE, and only then the absence check, so an absence committed while
 * the caller waited for the team (the leader's roll, a sheet save) is seen.
 */
create or replace function live_team_caller(aid uuid, out sid uuid, out tid uuid)
language plpgsql security definer set search_path = public as $$
declare ph text;
begin
  if aid is null or not live_student_reads(aid) then
    raise exception 'That activity isn''t available';
  end if;
  select phase into ph from live_state where activity_id = aid for share;
  if ph is distinct from 'team' then
    raise exception 'Team mode isn''t running';
  end if;
  sid := live_my_student(aid);
  tid := live_my_team(aid);
  if sid is null or tid is null then
    raise exception 'You''re not on a team for this activity — ask your instructor to add you';
  end if;
  perform live_setup_for_update(aid, tid);
  if live_absent(aid, sid) then
    raise exception 'You''re marked absent for this session — tell your team''s leader if you''re here';
  end if;
end $$;

-- Who may call what (0047's note: revoke from all three first). An internal
-- helper, as in 0051: called only from inside the RPCs, as the owner.
revoke all on function live_team_caller(uuid) from public, anon, authenticated;
