-- What 0070 promises: an activity can be an Assignment ('upload'); a student
-- hands one in as any file but a web page, and the row and the stored object
-- both say what kind of file it is; every other type still takes a PDF and
-- nothing else, now that the bucket no longer says so; and a .pdf is stored as
-- a PDF whatever the activity.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0070_file_uploads.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0070. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.
--
-- One course: its owner O and a student S. U is an Assignment, K a Combo.

\set ON_ERROR_STOP 1
begin;

create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.ok(uid uuid, q text, label text) returns void language plpgsql as $$
begin
  perform pg_temp.as_user(uid);
  execute q;
  perform pg_temp.as_admin();
  raise notice 'ok    %', label;
exception when others then
  perform pg_temp.as_admin();
  raise exception 'FAIL  % — unexpected error: %', label, sqlerrm;
end $$;

create function pg_temp.refused(uid uuid, q text, label text, want text default null) returns void
language plpgsql as $$
declare got text;
begin
  begin
    perform pg_temp.as_user(uid);
    execute q;
    got := null;
  exception when others then
    got := sqlerrm;
  end;
  perform pg_temp.as_admin();
  if got is null then
    raise exception 'FAIL  % — it was allowed', label;
  end if;
  if want is not null and got not ilike '%' || want || '%' then
    raise exception 'FAIL  % — refused, but for the wrong reason: %', label, got;
  end if;
  raise notice 'ok    % (refused: %)', label, got;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

/** A submission_files row, as the app writes one. */
create function pg_temp.file_row(rid uuid, path text, pages int, fname text, ftype text) returns text
language sql as $$
  select format(
    'insert into submission_files (result_id, path, page_count, name, mime, size_bytes) values (%L, %L, %L, %L, %L, 1024)',
    rid, path, pages, fname, ftype);
$$;

/** A storage object in the submissions bucket, as the storage server inserts one. */
create function pg_temp.object_row(path text, ftype text) returns text language sql as $$
  select format(
    'insert into storage.objects (bucket_id, name, metadata) values (%L, %L, %L::jsonb)',
    'submissions', path, json_build_object('mimetype', ftype)::text);
$$;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000070a1', 'o@fu.test'),
  ('00000000-0000-4000-8000-0000000070a5', 's@fu.test');

insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000070c1', 'C', '00000000-0000-4000-8000-0000000070a1');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000070b1', '20000000-0000-4000-8000-0000000070c1', 'S', 's@fu.test',
   '00000000-0000-4000-8000-0000000070a5', 1);

do $$
declare
  o  uuid := '00000000-0000-4000-8000-0000000070a1';
  s  uuid := '00000000-0000-4000-8000-0000000070a5';
  c  uuid := '20000000-0000-4000-8000-0000000070c1';
  st uuid := '10000000-0000-4000-8000-0000000070b1';
  u  uuid := '50000000-0000-4000-8000-0000000070e1';
  k  uuid := '50000000-0000-4000-8000-0000000070e2';
  u_ci uuid := '60000000-0000-4000-8000-0000000070f1';
  k_ci uuid := '60000000-0000-4000-8000-0000000070f2';
  u_r  uuid := '70000000-0000-4000-8000-0000000070d1';
  k_r  uuid := '70000000-0000-4000-8000-0000000070d2';
  u_path text;
  k_path text;
begin
  -- ---- the type
  perform pg_temp.ok(o, format(
    'insert into activities (id, course_id, title, type) values (%L, %L, %L, %L)', u, c, 'Essay', 'upload'),
    'the owner makes an Assignment');
  -- A Combo exists here because the course is an AP 50 course (0071); which
  -- courses may make them is 0071's test, and this file is about what they take.
  update courses set legacy_types = true where id = c;
  insert into activities (id, course_id, title, type) values (k, c, 'Combo 1', 'combo');
  perform pg_temp.refused(o, format(
    'insert into activities (course_id, title, type) values (%L, %L, %L)', c, 'Nope', 'essay'),
    'a type nobody defined is still refused', 'activities_type_check');

  insert into check_ins (id, activity_id, label, kind) values
    (u_ci, u, 'Essay', 'individual'),
    (k_ci, k, 'Combo 1', 'individual');
  insert into check_in_results (id, check_in_id, subject_type, student_id, status) values
    (u_r, u_ci, 'student', st, 'draft'),
    (k_r, k_ci, 'student', st, 'draft');

  u_path := format('%s/%s/%s/', c, u, u_r);
  k_path := format('%s/%s/%s/', c, k, k_r);

  -- ---- an Assignment takes any file but a web page
  perform pg_temp.ok(s, pg_temp.object_row(u_path || 'x.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    'the student stores a .docx for the Assignment');
  perform pg_temp.ok(s, pg_temp.file_row(u_r, u_path || 'x.docx', null, 'essay.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    'and the row naming it, with no page count');
  perform pg_temp.eq((select name || ' ' || coalesce(page_count::text, 'no pages') from submission_files where result_id = u_r),
    'essay.docx no pages', 'the row keeps the file''s own name');
  perform pg_temp.ok(s, pg_temp.object_row(u_path || 'y.csv', 'text/csv'),
    'a .csv is stored as well');

  perform pg_temp.refused(s, pg_temp.object_row(u_path || 'x.html', 'text/html'),
    'an .html page is not stored for the Assignment', 'row-level security');
  perform pg_temp.refused(s, pg_temp.object_row(u_path || 'x.bin', 'text/html; charset=utf-8'),
    'nor anything declared as a page, whatever it is called', 'row-level security');
  perform pg_temp.refused(s, pg_temp.object_row(u_path || 'x.svg', 'image/svg+xml'),
    'nor an .svg', 'row-level security');
  perform pg_temp.refused(s, pg_temp.object_row(u_path || 'z.pdf', 'text/html'),
    'nor a .pdf that is not sent as a PDF', 'row-level security');

  delete from submission_files where result_id = u_r;
  perform pg_temp.refused(s, pg_temp.file_row(u_r, u_path || 'x.html', null, 'x.html', 'text/html'),
    'a row naming an .html page is refused for the Assignment', 'web page');
  perform pg_temp.refused(s, pg_temp.file_row(u_r, u_path || 'x.bin', null, 'notes.htm', null),
    'and one whose own name is a page', 'web page');
  perform pg_temp.ok(s, pg_temp.file_row(u_r, u_path || 'x.pdf', 3, 'essay.pdf', 'application/pdf'),
    'a PDF is handed in to an Assignment with its pages');

  -- ---- every other type still takes a PDF and nothing else
  perform pg_temp.refused(s, pg_temp.object_row(k_path || 'x.docx', 'application/octet-stream'),
    'a .docx is not stored for the Combo', 'row-level security');
  perform pg_temp.refused(s, pg_temp.object_row(k_path || 'x.pdf', 'text/html'),
    'nor a .pdf sent as a page', 'row-level security');
  perform pg_temp.ok(s, pg_temp.object_row(k_path || 'x.pdf', 'application/pdf'),
    'a PDF is stored for the Combo');

  perform pg_temp.refused(s, pg_temp.file_row(k_r, k_path || 'x.docx', null, 'essay.docx', null),
    'a row naming a .docx is refused for the Combo', 'Only a PDF');
  perform pg_temp.refused(s, pg_temp.file_row(k_r, k_path || 'x.pdf', null, null, null),
    'and a PDF row with no page count', 'Only a PDF');
  perform pg_temp.ok(s, pg_temp.file_row(k_r, k_path || 'x.pdf', 2, null, null),
    'a PDF with its page count is handed in to the Combo, as before');

  -- ---- the bucket
  perform pg_temp.eq((select format('%s %s %s', public, file_size_limit, coalesce(allowed_mime_types::text, 'any'))
                        from storage.buckets where id = 'submissions'),
    'f 52428800 any', 'the bucket is private, 50 MB, any type');
end $$;

\echo 'All file upload checks passed.'
rollback;
