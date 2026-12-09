-- 0072: only the student can ask Collage Capture to scan (Trace, dev only).
--
-- Decided by the user on 9 Dec: the teaching team can't scan on a student's
-- behalf. Until now (0068) the course's staff could press "Scan now" for any
-- linked student on their course. Now a scan is the student's own act: their
-- browser scans on its own while it is open, or they ask from Add chats.
-- Staff still see each member's link status and last scan counts
-- (capture_status_of, unchanged), and nothing else about it.
--
-- scan_requested_by stays: it is always the student now, and old rows keep
-- whoever asked.
--
-- LOCAL DATABASE ONLY until it merges into trace-dev and the user says to apply
-- it to collage-team-dev. Run after 0068. Safe to re-run.

create or replace function capture_request_scan(sid uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  t timestamptz := now();
begin
  if uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not progress_is_me(sid) then
    raise exception 'Only the student can ask for their own scan' using errcode = '42501';
  end if;
  update capture_status set scan_requested_at = t, scan_requested_by = uid
   where student_id = sid and unlinked_at is null and device_id is not null;
  if not found then
    raise exception 'Collage Capture isn''t linked for this student' using errcode = 'P0002';
  end if;
  return t;
end $$;

revoke all on function capture_request_scan(uuid) from public, anon;
grant execute on function capture_request_scan(uuid) to authenticated;
