-- What 0065 promises: a student put on a team of the set in use starts a stint
-- on it, and nothing is logged for any other set; taking them off ends it;
-- moving the class to another set ends the old set's stints and starts the
-- new set's; deleting a team or a set ends its stints and keeps them;
-- deleting a student deletes theirs. A course with sets always has one in
-- use, picked the way the app's currentSetOf picks it. Staff read the log,
-- students and strangers read none of it, and nobody writes it directly.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0065_team_stints.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0065. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims. now() is one instant in a
-- transaction, so this checks which stints are open and closed, not how long.

\set ON_ERROR_STOP 1
begin;

-- --------------------------------------------------------------- harness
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

create function pg_temp.sees(uid uuid, q text, n int, label text) returns void language plpgsql as $$
declare c int;
begin
  perform pg_temp.as_user(uid);
  execute format('select count(*) from (%s) t', q) into c;
  perform pg_temp.as_admin();
  if c <> n then
    raise exception 'FAIL  % — saw % rows, expected %', label, c, n;
  end if;
  raise notice 'ok    % (% rows)', label, c;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

/** "<team name>:<student name>" for each stint of the course, open or closed, sorted. */
create function pg_temp.stints(cid uuid, open boolean) returns text language sql as $$
  select coalesce(string_agg(st.team_name || ':' || s.name, ' ' order by st.team_name, s.name), '')
    from team_stints st join students s on s.id = st.student_id
   where st.course_id = cid and (st.left_at is null) = open;
$$;

-- ------------------------------------------------------------- fixtures
-- O owns C and has T as a TF. A, B and D are on C's roster; A signed in as S.
-- Z is nobody here.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000065a1', 'o@ts.test'),
  ('00000000-0000-4000-8000-0000000065a2', 't@ts.test'),
  ('00000000-0000-4000-8000-0000000065a5', 's@ts.test'),
  ('00000000-0000-4000-8000-0000000065a9', 'z@ts.test');

insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000065c1', 'C', '00000000-0000-4000-8000-0000000065a1'),
  ('20000000-0000-4000-8000-0000000065c2', 'Activity sets only', '00000000-0000-4000-8000-0000000065a1');
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000065c1', 'T', 't@ts.test', '00000000-0000-4000-8000-0000000065a2');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000065b1', '20000000-0000-4000-8000-0000000065c1', 'A', 's@ts.test',
   '00000000-0000-4000-8000-0000000065a5', 1),
  ('10000000-0000-4000-8000-0000000065b2', '20000000-0000-4000-8000-0000000065c1', 'B', null, null, 2),
  ('10000000-0000-4000-8000-0000000065b4', '20000000-0000-4000-8000-0000000065c1', 'D', null, null, 3);
insert into activities (id, course_id, title) values
  ('50000000-0000-4000-8000-0000000065f1', '20000000-0000-4000-8000-0000000065c2', 'Week 1');

-- ------------------------------------------------------------ the checks
do $$
declare
  o  uuid := '00000000-0000-4000-8000-0000000065a1';
  t  uuid := '00000000-0000-4000-8000-0000000065a2';
  s  uuid := '00000000-0000-4000-8000-0000000065a5';
  z  uuid := '00000000-0000-4000-8000-0000000065a9';
  c  uuid := '20000000-0000-4000-8000-0000000065c1';
  c2 uuid := '20000000-0000-4000-8000-0000000065c2';
  a  text := '10000000-0000-4000-8000-0000000065b1';
  b  text := '10000000-0000-4000-8000-0000000065b2';
  d  text := '10000000-0000-4000-8000-0000000065b4';
  now_set   text := '30000000-0000-4000-8000-0000000065d1';
  later_set text := '30000000-0000-4000-8000-0000000065d2';
  n1 text := '40000000-0000-4000-8000-0000000065e1';
  l1 text := '40000000-0000-4000-8000-0000000065e2';
  l2 text := '40000000-0000-4000-8000-0000000065e3';
begin
  -- Which set is in use.
  perform pg_temp.ok(o, format($q$insert into team_sets (id, course_id, name) values (%L, %L, 'Now')$q$,
    now_set, c), 'the owner makes the course''s first set');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c), now_set,
    'a course''s first set is the one in use');
  perform pg_temp.ok(o, format($q$insert into team_sets (id, course_id, name) values (%L, %L, 'Later')$q$,
    later_set, c), 'and a second');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c), now_set,
    'a second set is not');
  insert into team_sets (id, course_id, activity_id, name, created_at) values
    ('30000000-0000-4000-8000-0000000065d8', c2, '50000000-0000-4000-8000-0000000065f1', 'Older', now() - interval '2 days'),
    ('30000000-0000-4000-8000-0000000065d9', c2, '50000000-0000-4000-8000-0000000065f1', 'Newer', now() - interval '1 day');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c2),
    '30000000-0000-4000-8000-0000000065d9', 'with no whole-session set, the newest is in use');

  perform pg_temp.ok(o, format($q$insert into teams (id, team_set_id, name, position) values
    (%L, %L, 'Team 1', 0), (%L, %L, 'Team A', 0), (%L, %L, 'Team B', 1)$q$,
    n1, now_set, l1, later_set, l2, later_set), '(a team in each set, two in the second)');

  -- On a team of the set in use, and off it.
  perform pg_temp.ok(o, format($q$insert into team_members (team_id, student_id) values (%L, %L), (%L, %L)$q$,
    n1, a, n1, b), 'the owner puts A and B on a team of the set in use');
  perform pg_temp.eq(pg_temp.stints(c, true), 'Team 1:A Team 1:B', 'each starts a stint on it');
  perform pg_temp.eq((select string_agg(distinct set_name, ',') from team_stints where course_id = c), 'Now',
    'named for its set');
  perform pg_temp.ok(o, format($q$insert into team_members (team_id, student_id) values (%L, %L), (%L, %L)$q$,
    l1, a, l1, d), 'the owner puts A and D on a team of the other set');
  perform pg_temp.eq(pg_temp.stints(c, true), 'Team 1:A Team 1:B', 'which logs nothing');
  perform pg_temp.ok(o, format('delete from team_members where team_id = %L and student_id = %L', n1, b),
    'the owner takes B off Team 1');
  perform pg_temp.eq(pg_temp.stints(c, false), 'Team 1:B', 'B''s stint ends');
  perform pg_temp.eq(pg_temp.stints(c, true), 'Team 1:A', 'A''s goes on');

  -- Moving the class to another set.
  perform pg_temp.ok(o, format('update courses set current_team_set_id = %L where id = %L', later_set, c),
    'the owner moves the class onto the other set');
  perform pg_temp.eq(pg_temp.stints(c, false), 'Team 1:A Team 1:B', 'every stint on the old set ends');
  perform pg_temp.eq(pg_temp.stints(c, true), 'Team A:A Team A:D', 'and the new set''s members start theirs');
  perform pg_temp.ok(o, format($q$insert into team_members (team_id, student_id) values (%L, %L)$q$, n1, d),
    'the owner puts D on a team of the set no longer in use');
  perform pg_temp.eq(pg_temp.stints(c, true), 'Team A:A Team A:D', 'which logs nothing');

  -- A team deleted.
  perform pg_temp.ok(o, format('delete from teams where id = %L', l1), 'the owner deletes Team A');
  perform pg_temp.eq(pg_temp.stints(c, true), '', 'its stints end');
  perform pg_temp.eq((select count(*)::text from team_stints where team_id = l1::uuid), '2', 'and are kept');

  perform pg_temp.ok(o, format($q$insert into team_members (team_id, student_id) values (%L, %L), (%L, %L)$q$,
    l2, a, l2, b), 'the owner puts A and B on Team B, in the set in use');
  perform pg_temp.ok(o, format($q$update teams set name = 'Renamed' where id = %L$q$, l2), 'and renames it');
  perform pg_temp.eq(pg_temp.stints(c, true), 'Team B:A Team B:B', 'the stints keep the name they joined under');

  -- Back to the first set, then that set deleted while in use.
  perform pg_temp.ok(o, format('update courses set current_team_set_id = %L where id = %L', now_set, c),
    'the owner moves the class back');
  perform pg_temp.eq(pg_temp.stints(c, true), 'Team 1:A Team 1:D', 'the first set''s members start again');
  perform pg_temp.eq((select count(*)::text from team_stints where course_id = c and student_id = a::uuid and team_id = n1::uuid),
    '2', 'A has two stints on Team 1 now, one ended');
  perform pg_temp.ok(o, format('delete from team_sets where id = %L', now_set), 'the owner deletes the set in use');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c), later_set,
    'the class moves to the set the app would show: the first whole-session one left');
  perform pg_temp.eq((select count(*)::text from team_stints where set_id = now_set::uuid and left_at is not null),
    '4', 'the deleted set''s stints are kept, every one ended');
  perform pg_temp.eq(pg_temp.stints(c, true), 'Renamed:A Renamed:B',
    'and the set now in use starts its members'' stints, under the team''s name now');

  -- A student deleted.
  perform pg_temp.ok(o, format('delete from students where id = %L', b), 'the owner removes B from the roster');
  perform pg_temp.eq((select count(*)::text from team_stints where student_id = b::uuid), '0', 'B''s stints go');
  perform pg_temp.eq((select count(*)::text from team_stints where course_id = c), '7', 'nobody else''s');

  -- Who reads it.
  perform pg_temp.sees(o, 'select * from team_stints', 7, 'the owner reads the course''s log');
  perform pg_temp.sees(t, 'select * from team_stints', 7, 'so does the TF');
  perform pg_temp.sees(s, 'select * from team_stints', 0, 'a student reads none of it, their own included');
  perform pg_temp.sees(z, 'select * from team_stints', 0, 'nor does a stranger');

  -- Nobody writes it.
  perform pg_temp.refused(o, format($q$insert into team_stints (course_id, student_id, team_id, team_name, set_id)
    values (%L, %L, %L, 'Fake', %L)$q$, c, a, l2, later_set), 'the owner can''t add a stint');
  perform pg_temp.refused(o, 'update team_stints set left_at = now()', 'or end one');
  perform pg_temp.refused(o, 'delete from team_stints', 'or delete one');
  perform pg_temp.refused(t, 'delete from team_stints', 'nor can the TF');
  perform pg_temp.refused(s, 'delete from team_stints', 'nor a student');
  perform pg_temp.refused(o, format('select default_team_set(%L)', c), 'the helper isn''t callable');
  perform pg_temp.refused(o, 'select log_team_member()', 'nor the trigger functions');
end $$;

\echo 'All team stint checks passed.'
rollback;
