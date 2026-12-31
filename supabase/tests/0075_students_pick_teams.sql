-- What 0075 promises: an instructor opens a set of teams, students join,
-- switch and leave it themselves until it closes, a team never takes more than
-- its seats however many ask at once, nobody moves once the teams have work
-- recorded, and the team history follows every choice. Only join_team and
-- leave_team write a student's team, and only a student of that course.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0075_students_pick_teams.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0075. Two parts. The
-- first runs in one transaction that is rolled back, each check as the
-- `authenticated` role with that person's JWT claims. The second needs several
-- sessions at once, which can't see an uncommitted fixture: it commits a
-- course of its own, uses dblink for the sessions, and deletes both again. A
-- run that stopped halfway is cleaned up by the next one.
--
-- On course C (no sections): A, B, C, D, E. "Picks" is the class's set, three
-- teams of two. "Project picks" is the project Fair's own set, two teams of two.
-- On course S (two sections): section X has X1, X2, X3; section Y has Y1, Y2.

\set ON_ERROR_STOP 1
\set QUIET 1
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

/** What `q` returns as `uid`, as text. */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(uid);
  execute q into v;
  perform pg_temp.as_admin();
  return v;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

/** A person's user id: 'a' is 00000000-…-0000000075a1 and so on, by the table below. */
create temp table who (k text primary key, uid uuid, sid uuid);
grant select on who to authenticated;
create function pg_temp.u(k text) returns uuid language sql as $$ select uid from who where who.k = u.k $$;

/** Who is on which team of a set: "Team 1: A B, Team 2: C". Empty teams left out. */
create function pg_temp.seats(set_id uuid) returns text language sql as $$
  select string_agg(line, ', ' order by position) from (
    select t.position, t.name || ': ' || string_agg(s.name, ' ' order by s.name) as line
      from teams t join team_members m on m.team_id = t.id join students s on s.id = m.student_id
     where t.team_set_id = set_id group by t.id) x;
$$;

/** A student's stretches on the class's teams, oldest first; "…" is still there. */
create function pg_temp.stints(stu uuid) returns text language sql as $$
  select string_agg(team_name || case when left_at is null then '…' else '' end, ', '
                    order by (left_at is null), id)
    from team_stints where student_id = stu;
$$;

/** Why a student can't take a seat on a team, by what team_picks tells them. */
create function pg_temp.told(uid uuid, cid uuid, team text) returns text language sql as $$
  select t ->> 'refusal'
    from jsonb_array_elements(pg_temp.val(uid, format('select team_picks(%L)', cid))::jsonb) s,
         jsonb_array_elements(s -> 'teams') t
   where t ->> 'name' = team;
$$;

/** The teams a student is shown on their first set, with who is on them. */
create function pg_temp.shown(uid uuid, cid uuid) returns text language sql as $$
  select string_agg((t ->> 'name') || ':' ||
           coalesce((select string_agg(' ' || (m ->> 'name'), '') from jsonb_array_elements(t -> 'members') m), ''), ', ')
    from jsonb_array_elements(pg_temp.val(uid, format('select team_picks(%L)', cid))::jsonb -> 0 -> 'teams') t;
$$;

-- --------------------------------------------------------------- fixtures
insert into who
select k, ('00000000-0000-4000-8000-0000000075' || code)::uuid, ('10000000-0000-4000-8000-0000000075' || code)::uuid
  from (values ('owner','01'), ('tf','02'), ('a','a1'), ('b','a2'), ('c','a3'), ('d','a4'), ('e','a5'),
               ('x1','b1'), ('x2','b2'), ('x3','b3'), ('y1','b4'), ('y2','b5')) v(k, code);
insert into auth.users (id, email) select uid, k || '@picks.test' from who;

insert into courses (id, name, owner_id, tf_can_grade) values
  ('20000000-0000-4000-8000-0000000075c1', 'C', pg_temp.u('owner'), true),
  ('20000000-0000-4000-8000-0000000075c2', 'S', pg_temp.u('owner'), false);
insert into course_tfs (course_id, name, email, user_id) values
  ('20000000-0000-4000-8000-0000000075c1', 'T', 'tf@picks.test', pg_temp.u('tf'));
insert into course_sections (id, course_id, name) values
  ('30000000-0000-4000-8000-000000007501', '20000000-0000-4000-8000-0000000075c2', 'X'),
  ('30000000-0000-4000-8000-000000007502', '20000000-0000-4000-8000-0000000075c2', 'Y');
insert into students (id, course_id, name, email, user_id, position, section_id)
select sid,
       case when length(k) = 1 then '20000000-0000-4000-8000-0000000075c1' else '20000000-0000-4000-8000-0000000075c2' end::uuid,
       upper(k), k || '@picks.test', uid, row_number() over (order by k),
       case left(k, 1) when 'x' then '30000000-0000-4000-8000-000000007501'
                       when 'y' then '30000000-0000-4000-8000-000000007502' end::uuid
  from who where k not in ('owner', 'tf');
insert into projects (id, course_id, title, position) values
  ('60000000-0000-4000-8000-0000000075f1', '20000000-0000-4000-8000-0000000075c1', 'Fair', 0);
insert into activities (id, course_id, title, week) values
  ('50000000-0000-4000-8000-0000000075e1', '20000000-0000-4000-8000-0000000075c1', 'Lab', 1);

\set C '\'20000000-0000-4000-8000-0000000075c1\''
\set S '\'20000000-0000-4000-8000-0000000075c2\''
\set picks '\'40000000-0000-4000-8000-000000007501\''
\set own '\'40000000-0000-4000-8000-000000007502\''
\set secs '\'40000000-0000-4000-8000-000000007503\''

-- ------------------------------------------------- opening is the owner's
insert into team_sets (id, course_id, name, team_size) values (:picks, :C, 'Picks', null);
insert into teams (id, team_set_id, name, position)
select ('4100000' || n || '-0000-4000-8000-000000007501')::uuid, :picks, 'Team ' || n, n - 1 from generate_series(1, 3) n;

select pg_temp.eq((select picking from team_sets where id = :picks), 'staff', 'a set starts as the instructor''s');
select pg_temp.eq(pg_temp.val(pg_temp.u('a'), 'select team_picks(''20000000-0000-4000-8000-0000000075c1'')'), '[]',
  'and a student is offered no choice on it');
select pg_temp.refused(pg_temp.u('a'), 'select join_team(''41000001-0000-4000-8000-000000007501'')',
  'a student can''t join a team the instructor forms', 'closed');
select pg_temp.refused(pg_temp.u('owner'), 'update team_sets set picking = ''open'' where id = ''40000000-0000-4000-8000-000000007501''',
  'a set with no number of seats can''t be opened', 'picking_shape');
select pg_temp.ok(pg_temp.u('a'), 'update team_sets set picking = ''open'', team_size = 9 where id = ''40000000-0000-4000-8000-000000007501''',
  'a student asking to open it changes nothing');
select pg_temp.ok(pg_temp.u('tf'), 'update team_sets set picking = ''open'', team_size = 9 where id = ''40000000-0000-4000-8000-000000007501''',
  'and neither does a TF');
select pg_temp.eq((select picking || coalesce(team_size, 0) from team_sets where id = :picks), 'staff0', 'it is still the instructor''s');
select pg_temp.ok(pg_temp.u('owner'), 'update team_sets set picking = ''open'', team_size = 2 where id = ''40000000-0000-4000-8000-000000007501''',
  'the instructor opens it, two seats to a team');

-- ------------------------------------------------------- join, twice, full
select pg_temp.eq(pg_temp.shown(pg_temp.u('a'), :C), 'Team 1:, Team 2:, Team 3:', 'a student sees every team');
select pg_temp.ok(pg_temp.u('a'), 'select join_team(''41000001-0000-4000-8000-000000007501'')', 'A joins Team 1');
select pg_temp.eq(pg_temp.stints((select sid from who where k = 'a')), 'Team 1…', 'and the team history has them there');
select pg_temp.ok(pg_temp.u('a'), 'select join_team(''41000001-0000-4000-8000-000000007501'')', 'A joins it again');
select pg_temp.eq(pg_temp.seats(:picks), 'Team 1: A', 'which changes nothing');
select pg_temp.eq(pg_temp.stints((select sid from who where k = 'a')), 'Team 1…', 'in the history either');
select pg_temp.ok(pg_temp.u('b'), 'select join_team(''41000001-0000-4000-8000-000000007501'')', 'B joins Team 1');
select pg_temp.eq(pg_temp.shown(pg_temp.u('c'), :C), 'Team 1: A B, Team 2:, Team 3:', 'C, on no team, sees who is on it');
select pg_temp.eq(pg_temp.told(pg_temp.u('c'), :C, 'Team 1'), 'Team 1 is full.', 'and is told it is full');
select pg_temp.eq(pg_temp.told(pg_temp.u('c'), :C, 'Team 2'), null, 'and that Team 2 is not');
select pg_temp.refused(pg_temp.u('c'), 'select join_team(''41000001-0000-4000-8000-000000007501'')', 'C is refused it', 'Team 1 is full.');

-- ----------------------------------------------------- switching, leaving
select pg_temp.ok(pg_temp.u('c'), 'select join_team(''41000002-0000-4000-8000-000000007501'')', 'C joins Team 2');
select pg_temp.ok(pg_temp.u('b'), 'select join_team(''41000002-0000-4000-8000-000000007501'')', 'B switches to Team 2');
select pg_temp.eq(pg_temp.seats(:picks), 'Team 1: A, Team 2: B C', 'and is on that one only');
select pg_temp.eq(pg_temp.stints((select sid from who where k = 'b')), 'Team 1, Team 2…', 'the history has both, the first one ended');
select pg_temp.ok(pg_temp.u('b'), 'select leave_team(''41000002-0000-4000-8000-000000007501'')', 'B leaves');
select pg_temp.ok(pg_temp.u('b'), 'select leave_team(''41000002-0000-4000-8000-000000007501'')', 'and leaves again');
select pg_temp.eq(pg_temp.seats(:picks), 'Team 1: A, Team 2: C', 'which changes nothing');
select pg_temp.ok(pg_temp.u('b'), 'select leave_team(''41000001-0000-4000-8000-000000007501'')', 'leaving a team they aren''t on');
select pg_temp.eq(pg_temp.seats(:picks), 'Team 1: A, Team 2: C', 'takes nobody else off it');

-- ------------------------------------------------------ nobody else, no other way
select pg_temp.refused(pg_temp.u('x1'), 'select join_team(''41000003-0000-4000-8000-000000007501'')',
  'a student of another course can''t join', 'isn''t on one of your courses');
select pg_temp.eq(pg_temp.val(pg_temp.u('x1'), 'select team_picks(''20000000-0000-4000-8000-0000000075c1'')'), '[]', 'or see who is on the teams');
select pg_temp.refused(pg_temp.u('tf'), 'select join_team(''41000003-0000-4000-8000-000000007501'')', 'nor can a TF join', 'isn''t on one of your courses');
select pg_temp.refused(pg_temp.u('b'), format('insert into team_members values (''41000003-0000-4000-8000-000000007501'', %L)', (select sid from who where k = 'b')),
  'a student can''t write their own row', 'row-level security');
select pg_temp.ok(pg_temp.u('b'), 'delete from team_members', 'or delete anyone''s');
select pg_temp.eq(pg_temp.seats(:picks), 'Team 1: A, Team 2: C', 'everyone is where they were');
select pg_temp.refused(pg_temp.u('b'), format('select seat_refusal(''41000003-0000-4000-8000-000000007501'', %L)', (select sid from who where k = 'a')),
  'the rules can''t be asked about someone else', 'permission denied');
select pg_temp.eq(has_function_privilege('anon', 'join_team(uuid)', 'execute')::text, 'false', 'nobody signed out can join');

-- ---------------------------------------------------------------- closing
update team_sets set picks_close_at = now() + interval '1 hour' where id = :picks;
select pg_temp.ok(pg_temp.u('b'), 'select join_team(''41000001-0000-4000-8000-000000007501'')', 'before the closing time B joins');
update team_sets set picks_close_at = now() - interval '1 second' where id = :picks;
select pg_temp.refused(pg_temp.u('d'), 'select join_team(''41000003-0000-4000-8000-000000007501'')', 'after it D can''t', 'closed');
select pg_temp.refused(pg_temp.u('b'), 'select leave_team(''41000001-0000-4000-8000-000000007501'')', 'and B can''t leave', 'closed');
select pg_temp.ok(pg_temp.u('b'), 'select join_team(''41000001-0000-4000-8000-000000007501'')', 'joining the team they are on is still no change');
select pg_temp.eq(pg_temp.shown(pg_temp.u('b'), :C), 'Team 1: A B', 'B is shown their own team');
select pg_temp.eq(pg_temp.shown(pg_temp.u('d'), :C), null, 'and D, on none, no names at all');
update team_sets set picks_close_at = null where id = :picks;
select pg_temp.ok(pg_temp.u('owner'), 'update team_sets set picking = ''closed'' where id = ''40000000-0000-4000-8000-000000007501''', 'the instructor closes it himself');
select pg_temp.refused(pg_temp.u('d'), 'select join_team(''41000003-0000-4000-8000-000000007501'')', 'which closes it too', 'closed');
select pg_temp.ok(pg_temp.u('owner'), format('insert into team_members values (''41000003-0000-4000-8000-000000007501'', %L)', (select sid from who where k = 'd')),
  'and he can still place D');
select pg_temp.eq(pg_temp.stints((select sid from who where k = 'd')), 'Team 3…', 'which the history has');

-- ------------------------------------------------------- a set not in use
update team_sets set picking = 'open' where id = :picks;
insert into team_sets (id, course_id, name) values ('40000000-0000-4000-8000-000000007509', :C, 'Later');
update courses set current_team_set_id = '40000000-0000-4000-8000-000000007509' where id = :C;
select pg_temp.refused(pg_temp.u('e'), 'select join_team(''41000003-0000-4000-8000-000000007501'')', 'a set the class has moved on from takes nobody', 'closed');
select pg_temp.eq(pg_temp.val(pg_temp.u('e'), 'select team_picks(''20000000-0000-4000-8000-0000000075c1'')'), '[]', 'and is not offered');
update courses set current_team_set_id = :picks where id = :C;

-- ------------------------------------------------------- work recorded
insert into activity_rosters (activity_id, team_id, student_id)
select '50000000-0000-4000-8000-0000000075e1', '41000001-0000-4000-8000-000000007501', sid from who where k = 'a';
select pg_temp.refused(pg_temp.u('e'), 'select join_team(''41000003-0000-4000-8000-000000007501'')', 'one team''s work recorded fixes them all', 'work recorded');
select pg_temp.refused(pg_temp.u('d'), 'select leave_team(''41000003-0000-4000-8000-000000007501'')', 'for leaving too', 'work recorded');
delete from activity_rosters where activity_id = '50000000-0000-4000-8000-0000000075e1';
select pg_temp.ok(pg_temp.u('e'), 'select join_team(''41000003-0000-4000-8000-000000007501'')', 'with nothing recorded E joins');

-- ------------------------------------------------- a project's own teams
insert into team_sets (id, course_id, name, own, picking, team_size) values (:own, :C, 'Fair teams', true, 'open', 2);
insert into teams (id, team_set_id, name, position)
select ('4200000' || n || '-0000-4000-8000-000000007502')::uuid, :own, 'Team ' || n, n - 1 from generate_series(1, 3) n;
select pg_temp.refused(pg_temp.u('a'), 'select join_team(''42000001-0000-4000-8000-000000007502'')', 'an own set nothing uses is closed', 'closed');
update projects set team_set_id = :own where id = '60000000-0000-4000-8000-0000000075f1';
select pg_temp.ok(pg_temp.u('a'), 'select join_team(''42000001-0000-4000-8000-000000007502'')', 'once the project uses it A joins a team');
select pg_temp.ok(pg_temp.u('c'), 'select join_team(''42000001-0000-4000-8000-000000007502'')', 'and so does C');
select pg_temp.eq(pg_temp.val(pg_temp.u('c'), 'select my_project_team(''60000000-0000-4000-8000-0000000075f1'')'),
  '42000001-0000-4000-8000-000000007502', 'which is C''s team on the project at once');
select pg_temp.eq(pg_temp.seats(:picks), 'Team 1: A B, Team 2: C, Team 3: D E', 'their class teams are untouched');
-- Team 2 twice: the class went to "Later" and back above.
select pg_temp.eq(pg_temp.stints((select sid from who where k = 'c')), 'Team 2, Team 2…', 'and so is the class team history');
insert into project_gradings (project_id, team_id, slot)
values ('60000000-0000-4000-8000-0000000075f1', '42000001-0000-4000-8000-000000007502', 1);
select pg_temp.refused(pg_temp.u('b'), 'select join_team(''42000002-0000-4000-8000-000000007502'')', 'a grade on the project fixes its teams', 'work recorded');
select pg_temp.ok(pg_temp.u('e'), 'select leave_team(''41000003-0000-4000-8000-000000007501'')', 'and not the class''s');

-- ------------------------------------------------------------- sections
insert into team_sets (id, course_id, name, picking, team_size) values (:secs, :S, 'Section picks', 'open', 2);
insert into teams (id, team_set_id, name, position)
select ('4300000' || n || '-0000-4000-8000-000000007503')::uuid, :secs, 'Team ' || n, n - 1 from generate_series(1, 3) n;
select pg_temp.ok(pg_temp.u('x1'), 'select join_team(''43000001-0000-4000-8000-000000007503'')', 'X1 starts Team 1');
select pg_temp.eq(pg_temp.told(pg_temp.u('y1'), :S, 'Team 1'), 'Team 1 is in another section.', 'Y1 is told it is the other section''s');
select pg_temp.refused(pg_temp.u('y1'), 'select join_team(''43000001-0000-4000-8000-000000007503'')', 'and refused it', 'another section');
select pg_temp.ok(pg_temp.u('x2'), 'select join_team(''43000002-0000-4000-8000-000000007503'')', 'X2 starts Team 2');
select pg_temp.refused(pg_temp.u('x3'), 'select join_team(''43000003-0000-4000-8000-000000007503'')', 'X3 can''t start the team section Y needs', 'other sections');
select pg_temp.ok(pg_temp.u('x3'), 'select join_team(''43000001-0000-4000-8000-000000007503'')', 'but can join X1');
select pg_temp.ok(pg_temp.u('y1'), 'select join_team(''43000003-0000-4000-8000-000000007503'')', 'and Y1 starts Team 3');
insert into teams (id, team_set_id, name, position) values ('43000004-0000-4000-8000-000000007503', :secs, 'Team 4', 3);
select pg_temp.ok(pg_temp.u('x3'), 'select join_team(''43000004-0000-4000-8000-000000007503'')', 'a spare team is anyone''s: X3 starts it');

rollback;

-- ========================================================= several at once
-- Everything here is committed, so it is deleted first and last.
create temp table had_dblink as select count(*) > 0 as had from pg_extension where extname = 'dblink';
create extension if not exists dblink with schema extensions;
set search_path = public, extensions;

create function pg_temp.sweep() returns void language sql as $$
  delete from courses where id = '20000000-0000-4000-8000-0000000075d1';
  delete from auth.users where email like '%@race.test';
$$;
select pg_temp.sweep();

insert into auth.users (id, email)
select ('00000000-0000-4000-8000-0000007500' || lpad(n::text, 2, '0'))::uuid, 'n' || n || '@race.test' from generate_series(0, 12) n;
insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000075d1', 'Race', '00000000-0000-4000-8000-000000750000');
insert into students (id, course_id, name, email, user_id, position)
select ('10000000-0000-4000-8000-0000007500' || lpad(n::text, 2, '0'))::uuid, '20000000-0000-4000-8000-0000000075d1',
       'N' || n, 'n' || n || '@race.test', ('00000000-0000-4000-8000-0000007500' || lpad(n::text, 2, '0'))::uuid, n
  from generate_series(1, 12) n;
insert into projects (id, course_id, title, position) values
  ('60000000-0000-4000-8000-0000000075d1', '20000000-0000-4000-8000-0000000075d1', 'P', 0);
insert into team_sets (id, course_id, name, picking, team_size) values
  ('40000000-0000-4000-8000-0000000075d1', '20000000-0000-4000-8000-0000000075d1', 'Picks', 'open', 3);
insert into teams (id, team_set_id, name, position)
select ('4400000' || n || '-0000-4000-8000-0000000075d1')::uuid, '40000000-0000-4000-8000-0000000075d1', 'Team ' || n, n - 1
  from generate_series(1, 4) n;

/**
 * A session of its own, signed in as student n. By the address this session
 * came in on: dblink wants a password asked for, and loopback doesn't ask.
 */
create function pg_temp.dial(n int) returns void language plpgsql as $$
begin
  perform dblink_connect('s' || n, format('host=%s port=%s dbname=postgres user=postgres password=postgres',
    host(inet_server_addr()), inet_server_port()));
  perform dblink_exec('s' || n, 'set role authenticated');
  perform * from dblink('s' || n, format('select set_config(''request.jwt.claims'', %L, false)',
    json_build_object('sub', '00000000-0000-4000-8000-0000007500' || lpad(n::text, 2, '0'), 'role', 'authenticated'))) as x(v text);
end $$;

/** What the last thing asked of session n came to: 'done', or why not. Waits for it. */
create function pg_temp.answer(n int) returns text language plpgsql as $$
declare why text;
begin
  perform * from dblink_get_result('s' || n, false) as x(v text);
  why := dblink_error_message('s' || n);
  -- An empty result ends each asynchronous query; the session takes no other until it is read.
  perform * from dblink_get_result('s' || n, false) as x(v text);
  return case when why = 'OK' then 'done' else why end;
end $$;

create function pg_temp.join_q(team int) returns text language sql as $$
  select format('select join_team(%L)::text', '4400000' || team || '-0000-4000-8000-0000000075d1');
$$;
create function pg_temp.on_team(team int) returns text language sql as $$
  select count(*)::text from team_members where team_id = ('4400000' || team || '-0000-4000-8000-0000000075d1')::uuid;
$$;
create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want and got not like want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

select pg_temp.dial(n) from generate_series(1, 12) n;

-- Team 1 has one seat left. N3 is on the way into it, not yet committed, when
-- N4 asks for the same seat.
insert into team_members
select '44000001-0000-4000-8000-0000000075d1', ('10000000-0000-4000-8000-00000075000' || n)::uuid from generate_series(1, 2) n;
select dblink_exec('s3', 'begin') \g /dev/null
select * from dblink('s3', pg_temp.join_q(1)) as x(v text) \g /dev/null
select dblink_send_query('s4', pg_temp.join_q(1)) \g /dev/null
select pg_sleep(0.3) \g /dev/null
select pg_temp.eq(dblink_is_busy('s4')::text, '1', 'the second student for the last seat waits for the first');
select dblink_exec('s3', 'commit') \g /dev/null
select pg_temp.eq(pg_temp.answer(4), '%Team 1 is full.%', 'and is then told the team is full');
select pg_temp.eq(pg_temp.on_team(1), '3', 'three people are on a team of three');

-- Nine at once for the three seats of Team 2.
select dblink_send_query('s' || n, pg_temp.join_q(2)) from generate_series(4, 12) n \g /dev/null
create temp table answers as select pg_temp.answer(n) as a from generate_series(4, 12) n;
select pg_temp.eq((select count(*)::text from answers where a = 'done'), '3', 'nine at once for three seats: three get one');
select pg_temp.eq((select count(*)::text from answers where a like '%Team 2 is full.%'), '6', 'and six are told it is full');
select pg_temp.eq(pg_temp.on_team(2), '3', 'three people are on it');

-- Two switch at the same moment, N1 onto the team N4 is leaving.
insert into team_members values ('44000003-0000-4000-8000-0000000075d1', '10000000-0000-4000-8000-000000750004')
  on conflict do nothing;
delete from team_members where student_id = '10000000-0000-4000-8000-000000750004'
  and team_id <> '44000003-0000-4000-8000-0000000075d1';
select dblink_send_query('s1', pg_temp.join_q(3)) \g /dev/null
select dblink_send_query('s4', pg_temp.join_q(4)) \g /dev/null
select pg_temp.eq(pg_temp.answer(1) || ', ' || pg_temp.answer(4), 'done, done', 'two students switching at once both get there');

-- The instructor closes it while N2 is choosing: whichever comes first, nobody
-- gets on after it is closed.
begin;
update team_sets set picking = 'closed' where id = '40000000-0000-4000-8000-0000000075d1';
select dblink_send_query('s2', pg_temp.join_q(4)) \g /dev/null
select pg_sleep(0.3) \g /dev/null
select pg_temp.eq(dblink_is_busy('s2')::text, '1', 'a student choosing while it is being closed waits');
commit;
select pg_temp.eq(pg_temp.answer(2), '%closed.%', 'and is told it is closed');
update team_sets set picking = 'open' where id = '40000000-0000-4000-8000-0000000075d1';

-- A first grade lands while N2 is choosing.
update projects set team_set_id = null where id = '60000000-0000-4000-8000-0000000075d1';
begin;
insert into project_gradings (project_id, team_id, slot)
values ('60000000-0000-4000-8000-0000000075d1', '44000003-0000-4000-8000-0000000075d1', 1);
select dblink_send_query('s2', pg_temp.join_q(4)) \g /dev/null
select pg_sleep(0.3) \g /dev/null
select pg_temp.eq(dblink_is_busy('s2')::text, '1', 'a student choosing while a team is being graded waits');
commit;
select pg_temp.eq(pg_temp.answer(2), '%work recorded%', 'and is told the teams are fixed');

select dblink_disconnect('s' || n) from generate_series(1, 12) n \g /dev/null
select pg_temp.sweep();
select had from had_dblink \gset
\if :had
\else
drop extension dblink;
\endif
\echo 'every check passed'
