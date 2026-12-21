-- What 0071 promises: Combo, Challenge, Skills and Amplify exist only in a
-- course marked as an AP 50 course; any course that already held one was
-- marked by the backfill; only the owner can tick or untick the box, and not
-- untick it while the course holds one of the four; and an existing Combo
-- stays editable.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0071_ap50_types.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0071. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.
--
-- N is a new, ordinary course; L an AP 50 course. O owns both, T is a TF on
-- both with check-in permission (the one TF who may write to a course row at
-- all), S a student in N.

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

/** An activity of this type in this course, as the owner would make one in one insert. */
create function pg_temp.make(cid uuid, kind text) returns text language sql as $$
  select format('insert into activities (course_id, title, week, type) values (%L, %L, 1, %L)',
                cid, kind || ' here', kind);
$$;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000071a1', 'o@ap.test'),
  ('00000000-0000-4000-8000-0000000071a2', 't@ap.test'),
  ('00000000-0000-4000-8000-0000000071a5', 's@ap.test');

insert into courses (id, name, owner_id, tf_can_checkin) values
  ('20000000-0000-4000-8000-0000000071c1', 'N', '00000000-0000-4000-8000-0000000071a1', true),
  ('20000000-0000-4000-8000-0000000071c2', 'L', '00000000-0000-4000-8000-0000000071a1', true);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000071c1', 'T', 't@ap.test', '00000000-0000-4000-8000-0000000071a2'),
  ('20000000-0000-4000-8000-0000000071c2', 'T', 't@ap.test', '00000000-0000-4000-8000-0000000071a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000071b1', '20000000-0000-4000-8000-0000000071c1', 'S', 's@ap.test',
   '00000000-0000-4000-8000-0000000071a5', 1);

do $$
declare
  o  uuid := '00000000-0000-4000-8000-0000000071a1';
  t  uuid := '00000000-0000-4000-8000-0000000071a2';
  s  uuid := '00000000-0000-4000-8000-0000000071a5';
  n  uuid := '20000000-0000-4000-8000-0000000071c1';
  l  uuid := '20000000-0000-4000-8000-0000000071c2';
  kind text;
  k  uuid;
  u  uuid;
begin
  -- ---- a new course is an ordinary one
  perform pg_temp.eq((select legacy_types::text from courses where id = n), 'false',
    'a new course is not an AP 50 course');

  foreach kind in array array['combo', 'challenge', 'skills', 'amplify'] loop
    perform pg_temp.refused(o, pg_temp.make(n, kind),
      'an ordinary course cannot hold a ' || kind, 'for AP 50 courses');
  end loop;
  foreach kind in array array['upload', 'live', 'teameval', 'video'] loop
    perform pg_temp.ok(o, pg_temp.make(n, kind), 'an ordinary course holds a ' || kind);
  end loop;

  -- The app's own two steps: insert with no type, then set it. The insert
  -- takes the default, which has to be one every course may hold.
  perform pg_temp.ok(o, format(
    'insert into activities (course_id, title, week) values (%L, %L, 1)', n, 'Untitled activity'),
    'an activity made with no type is made');
  u := (select id from activities where course_id = n and title = 'Untitled activity');
  perform pg_temp.eq((select type from activities where id = u), 'upload', 'and is an Assignment');
  perform pg_temp.refused(o, format('update activities set type = %L where id = %L', 'combo', u),
    'nor can one be turned into a Combo there', 'for AP 50 courses');

  -- ---- ticking the box
  perform pg_temp.ok(t, format('update courses set live_week = 2 where id = %L', n),
    '(a TF with check-in permission does write this row: the live week)');
  perform pg_temp.refused(t, format('update courses set legacy_types = true where id = %L', n),
    'but a TF cannot tick the box', 'not the course settings');
  perform pg_temp.ok(s, format('update courses set legacy_types = true where id = %L', n),
    '(a student''s update reaches no row)');
  perform pg_temp.eq((select legacy_types::text from courses where id = n), 'false',
    'and the course is still not an AP 50 course');

  perform pg_temp.ok(o, format('update courses set legacy_types = true where id = %L', n),
    'the owner ticks it');
  perform pg_temp.ok(o, pg_temp.make(n, 'combo'), 'and a Combo can be made there now');
  perform pg_temp.refused(o, format('update courses set legacy_types = false where id = %L', n),
    'the box cannot be unticked while it holds one', 'stays an AP 50 course');
  perform pg_temp.ok(o, format('delete from activities where course_id = %L and type = %L', n, 'combo'),
    'the Combo deleted');
  perform pg_temp.ok(o, format('update courses set legacy_types = false where id = %L', n),
    'the owner can untick it again');

  -- ---- an AP 50 course goes on as it was
  update courses set legacy_types = true where id = l;
  foreach kind in array array['combo', 'challenge', 'skills', 'amplify', 'upload'] loop
    perform pg_temp.ok(o, pg_temp.make(l, kind), 'an AP 50 course holds a ' || kind);
  end loop;
  k := (select id from activities where course_id = l and type = 'combo');
  perform pg_temp.ok(o, format('update activities set title = %L, points_total = 12 where id = %L', 'Combo 1', k),
    'its Combo stays editable');
  perform pg_temp.ok(o, format('update activities set type = %L where id = %L', 'challenge', k),
    'and can change between the four');
  -- Refused twice over here (the course holds the four), so no one reason.
  perform pg_temp.refused(t, format('update courses set legacy_types = false where id = %L', l),
    'a TF cannot untick it either');
end $$;

-- ---------------------------------------------------------------- backfill
-- The backfill as the migration runs it, over courses made before it: one per
-- type of the four, and one holding only types every course may. The guard is
-- set aside to make them — they are the rows 0071 found, not ones it allows.
alter table activities disable trigger trg_guard_ap50_type;
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000071d1', 'Had a Combo', '00000000-0000-4000-8000-0000000071a1'),
  ('20000000-0000-4000-8000-0000000071d2', 'Had a Challenge', '00000000-0000-4000-8000-0000000071a1'),
  ('20000000-0000-4000-8000-0000000071d3', 'Had Skills', '00000000-0000-4000-8000-0000000071a1'),
  ('20000000-0000-4000-8000-0000000071d4', 'Had Amplify', '00000000-0000-4000-8000-0000000071a1'),
  ('20000000-0000-4000-8000-0000000071d5', 'Had none of them', '00000000-0000-4000-8000-0000000071a1');
insert into activities (course_id, title, week, type) values
  ('20000000-0000-4000-8000-0000000071d1', 'C', 1, 'combo'),
  ('20000000-0000-4000-8000-0000000071d2', 'C', 1, 'challenge'),
  ('20000000-0000-4000-8000-0000000071d3', 'S', 1, 'skills'),
  ('20000000-0000-4000-8000-0000000071d4', 'A', 1, 'amplify'),
  ('20000000-0000-4000-8000-0000000071d5', 'U', 1, 'upload'),
  ('20000000-0000-4000-8000-0000000071d5', 'L', 1, 'live');
alter table activities enable trigger trg_guard_ap50_type;

\ir ../migrations/0071_ap50_types.sql

do $$
begin
  perform pg_temp.eq(
    (select string_agg(name || '=' || legacy_types, ', ' order by name)
       from courses where name like 'Had %'),
    'Had a Challenge=true, Had a Combo=true, Had Amplify=true, Had none of them=false, Had Skills=true',
    'the backfill marks every course holding one of the four, and only those');
  perform pg_temp.eq(
    (select legacy_types::text from courses where id = '20000000-0000-4000-8000-0000000071c1'),
    'false', 'and a re-run leaves an owner''s own unticked course alone');
end $$;

\echo 'All AP 50 type checks passed.'
rollback;
