-- 0070: the Assignment — one file of any kind, handed in and graded.
--
-- Run in Supabase → SQL Editor, after 0069. Safe to re-run.
--
-- THE NEED. Every hand-in this app took was a PDF, because every course it ran
-- was AP 50, where a Combo or a Challenge is written work scanned to a PDF and
-- its pages filed under questions. A course that is not AP 50 sets ordinary
-- assignments: an essay as a .docx, a spreadsheet, a notebook, a zip of code.
-- Asking for those as a PDF asks the student to throw away the thing being
-- graded.
--
-- THE SHAPE.
--
--   activities.type 'upload'    an Assignment (the app's label; types.ts says
--                               why the id differs). Individual, rubric-graded,
--                               handed in as one file of any kind.
--   submission_files            gains the file's own name, type and size, which
--                               a PDF never needed and anything else does: a
--                               marker downloads "essay.docx", not a uuid.
--                               page_count becomes nullable; null means the
--                               file is not a PDF. 0015's check (page_count >
--                               0) already passes a null, so it stays as it is.
--   bucket 'submissions'        any type, still private, still 50 MB.
--
-- WHAT THE BUCKET USED TO HOLD, HELD HERE NOW. The bucket's mime list was what
-- made every other type PDF-only, and it was also what kept a file a browser
-- would run as a page off the Supabase project's own origin. Opening the
-- bucket gives up both, so both move into the database:
--
--   - every type but 'upload' still takes a PDF and nothing else: the row must
--     name a .pdf with a page count, and the object must be a .pdf sent as
--     application/pdf;
--   - an Assignment takes any file except a web page (the same list
--     src/checkins/fileSafety.ts refuses before anything is sent);
--   - anything named .pdf is stored as application/pdf whatever the activity,
--     because the grading screen opens a PDF in a tab and a tab renders what
--     the stored type says.
--
-- The storage policy reads the activity from the path's second segment, which
-- recording_path_matches (0013) already pins to the result's own activity.

do $$
begin
  if to_regclass('public.submission_files') is null
     or to_regprocedure('public.can_change_submission(uuid)') is null
     or to_regprocedure('public.can_remove_submission(uuid)') is null
     or to_regprocedure('public.recording_path_matches(text)') is null
     or to_regprocedure('public.recording_result_id(text)') is null then
    raise exception 'Missing submission_files or the 0044 hand-in functions -- run every migration through 0069 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------ the new type
-- Find whichever check on activities lists the types and replace it, by what
-- it says rather than by name (0047 explains why).
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.activities'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ~* '\mtype\M'
       and pg_get_constraintdef(oid) ilike '%''challenge''%'
       and pg_get_constraintdef(oid) ilike '%''amplify''%'
  loop
    execute format('alter table public.activities drop constraint %I', c.conname);
  end loop;
end $$;

alter table activities
  add constraint activities_type_check
  check (type in ('challenge', 'combo', 'skills', 'amplify', 'upload', 'live', 'teameval', 'video'));

-- ---------------------------------------------------------------- the file
alter table submission_files add column if not exists name text;
alter table submission_files add column if not exists mime text;
alter table submission_files add column if not exists size_bytes bigint;
alter table submission_files alter column page_count drop not null;

-- ---------------------------------------------------------------- the bucket
-- Restated whole, as 0015 does: a bucket someone changed by hand must still
-- come out private and capped.
update storage.buckets
   set public = false,
       file_size_limit = 52428800,
       allowed_mime_types = null
 where id = 'submissions';

-- ------------------------------------------------------------- the rules
/**
 * Would a browser run this as a page?
 *
 * By name or by declared type, either one. The pair mirrors
 * isExecutableDocument in src/checkins/fileSafety.ts: change the two together.
 * A type may carry parameters ("text/html; charset=utf-8"), and a type with
 * parameters is the same type.
 */
create or replace function executable_document(fname text, ftype text) returns boolean
language sql immutable as $$
  select coalesce(fname, '') ~* '\.(html?|xhtml|shtml|svgz?|mht|mhtml|xml)$'
      or coalesce(ftype, '') ~* '^\s*(text/html|application/xhtml\+xml|image/svg\+xml|text/xml|application/xml)\s*(;.*)?$';
$$;

/**
 * May an object go into the submissions bucket under this name, sent as this
 * type?
 *
 * Null — which every policy reads as no — when the path names no activity.
 *
 * The type is coalesced to a PDF's because a storage server may ask this
 * before it knows the type (a permission check made ahead of the upload), and
 * refusing there would refuse every upload. The storage this was written
 * against asks once, with the type, and a .pdf sent as text/html is refused.
 */
create or replace function submission_object_allowed(oname text, otype text) returns boolean
language sql stable security definer set search_path = public as $$
  select (case
            when a.type = 'upload' then not executable_document(oname, otype)
            else oname ~* '\.pdf$'
          end)
     and (oname !~* '\.pdf$' or coalesce(otype, 'application/pdf') ~* '^\s*application/pdf\s*(;.*)?$')
    from activities a
   where a.id::text = split_part(oname, '/', 2);
$$;

grant execute on function executable_document(text, text), submission_object_allowed(text, text)
  to authenticated;

/**
 * The row that names a handed-in file says what kind of file it is.
 *
 * For every type but 'upload', a PDF with its page count, as it always was.
 * For an Assignment, anything but a web page, judged by its path, its own
 * name and its declared type alike: the name is what a download is saved
 * under, so it is checked as well as the path.
 */
create or replace function guard_submission_file() returns trigger
language plpgsql security definer set search_path = public as $$
declare kind text;
begin
  select a.type into kind
    from check_in_results r
    join check_ins ci on ci.id = r.check_in_id
    join activities a on a.id = ci.activity_id
   where r.id = new.result_id;

  if kind = 'upload' then
    if executable_document(new.path, new.mime) or executable_document(new.name, null) then
      raise exception 'A web page can''t be handed in: it would run in the browser of whoever opens it';
    end if;
  elsif new.path !~* '\.pdf$' or new.page_count is null then
    raise exception 'Only a PDF can be handed in for this activity';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_submission_file on submission_files;
create trigger trg_guard_submission_file
  before insert or update on submission_files
  for each row execute function guard_submission_file();

-- 0044's policy, with the object's name and type added to what it asks.
drop policy if exists "write submission objects" on storage.objects;
create policy "write submission objects" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'submissions'
    and can_change_submission(recording_result_id(name))
    and recording_path_matches(name)
    and submission_object_allowed(name, metadata->>'mimetype')
  );
