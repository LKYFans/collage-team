--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0068_activity_teams.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0068. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.
--
-- The class's teams: Team 1 (A, B) and Team 2 (C, D). "Lab teams", made for
-- one activity: Pair 1 (A, C) and Pair 2 (B); D is on no pair.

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

/** An activity's frozen teams, as "Team:Student" pairs. */
create function pg_temp.frozen(aid uuid) returns text language sql as $$
  select coalesce(string_agg(t.name || ':' || s.name, ' ' order by t.name, s.name), '')
    from activity_rosters r
    join teams t on t.id = r.team_id
    join students s on s.id = r.student_id
   where r.activity_id = aid;
$$;

/** The name of the team te_team_of gives this student on this activity. */
create function pg_temp.team_of(aid uuid, sid uuid) returns text language sql as $$
  select t.name from teams t where t.id = te_team_of(aid, sid);
$$;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000066a1', 'o@at.test'),
  ('00000000-0000-4000-8000-0000000066a5', 'a@at.test');

insert into courses (id, name, owner_id) values
  ('20000000-0000-4000-8000-0000000066c1', 'C', '00000000-0000-4000-8000-0000000066a1'),
  ('20000000-0000-4000-8000-0000000066c2', 'No class teams yet', '00000000-0000-4000-8000-0000000066a1');
insert into students (id, course_id, name, email, user_id, position) values
  ('10000000-0000-4000-8000-0000000066b1', '20000000-0000-4000-8000-0000000066c1', 'A', 'a@at.test',
   '00000000-0000-4000-8000-0000000066a5', 1),
  ('10000000-0000-4000-8000-0000000066b2', '20000000-0000-4000-8000-0000000066c1', 'B', null, null, 2),
  ('10000000-0000-4000-8000-0000000066b3', '20000000-0000-4000-8000-0000000066c1', 'C', null, null, 3),
  ('10000000-0000-4000-8000-0000000066b4', '20000000-0000-4000-8000-0000000066c1', 'D', null, null, 4);

-- Both AP 50 courses (0071): K and F below are Challenges.
update courses set legacy_types = true
 where id in ('20000000-0000-4000-8000-0000000066c1', '20000000-0000-4000-8000-0000000066c2');

-- E, E3: evaluations with their own teams. E2: one with the class's. E4: one
-- whose own set is deleted. L, L2: live sessions, own and class. K: a
-- check-in sheet with its own teams. F: on the course with no class teams.
insert into activities (id, course_id, title, type) values
  ('50000000-0000-4000-8000-0000000066e1', '20000000-0000-4000-8000-0000000066c1', 'E',  'teameval'),
  ('50000000-0000-4000-8000-0000000066e2', '20000000-0000-4000-8000-0000000066c1', 'E2', 'teameval'),
  ('50000000-0000-4000-8000-0000000066e3', '20000000-0000-4000-8000-0000000066c1', 'E3', 'teameval'),
  ('50000000-0000-4000-8000-0000000066e4', '20000000-0000-4000-8000-0000000066c1', 'E4', 'teameval'),
  ('50000000-0000-4000-8000-0000000066f1', '20000000-0000-4000-8000-0000000066c1', 'L',  'live'),
  ('50000000-0000-4000-8000-0000000066f2', '20000000-0000-4000-8000-0000000066c1', 'L2', 'live'),
  ('50000000-0000-4000-8000-0000000066f3', '20000000-0000-4000-8000-0000000066c1', 'K',  'challenge'),
  ('50000000-0000-4000-8000-0000000066f9', '20000000-0000-4000-8000-0000000066c2', 'F',  'challenge');

insert into team_sets (id, course_id, activity_id, name) values
  ('30000000-0000-4000-8000-0000000066d1', '20000000-0000-4000-8000-0000000066c1', null, 'Class'),
  ('30000000-0000-4000-8000-0000000066d2', '20000000-0000-4000-8000-0000000066c1',
   '50000000-0000-4000-8000-0000000066e1', 'Lab teams'),
  ('30000000-0000-4000-8000-0000000066d3', '20000000-0000-4000-8000-0000000066c1',
   '50000000-0000-4000-8000-0000000066e4', 'Spare');
insert into teams (id, team_set_id, name, position) values
  ('40000000-0000-4000-8000-0000000066e1', '30000000-0000-4000-8000-0000000066d1', 'Team 1', 0),
  ('40000000-0000-4000-8000-0000000066e2', '30000000-0000-4000-8000-0000000066d1', 'Team 2', 1),
  ('40000000-0000-4000-8000-0000000066f1', '30000000-0000-4000-8000-0000000066d2', 'Pair 1', 0),
  ('40000000-0000-4000-8000-0000000066f2', '30000000-0000-4000-8000-0000000066d2', 'Pair 2', 1),
  ('40000000-0000-4000-8000-0000000066f3', '30000000-0000-4000-8000-0000000066d3', 'Spare 1', 0);
insert into team_members (team_id, student_id) values
  ('40000000-0000-4000-8000-0000000066e1', '10000000-0000-4000-8000-0000000066b1'),
  ('40000000-0000-4000-8000-0000000066e1', '10000000-0000-4000-8000-0000000066b2'),
  ('40000000-0000-4000-8000-0000000066e2', '10000000-0000-4000-8000-0000000066b3'),
  ('40000000-0000-4000-8000-0000000066e2', '10000000-0000-4000-8000-0000000066b4'),
  ('40000000-0000-4000-8000-0000000066f1', '10000000-0000-4000-8000-0000000066b1'),
  ('40000000-0000-4000-8000-0000000066f1', '10000000-0000-4000-8000-0000000066b3'),
  ('40000000-0000-4000-8000-0000000066f2', '10000000-0000-4000-8000-0000000066b2'),
  ('40000000-0000-4000-8000-0000000066f3', '10000000-0000-4000-8000-0000000066b4');
insert into te_categories (activity_id, position, name, levels) values
  ('50000000-0000-4000-8000-0000000066e3', 0, 'Effort', '["a","b","c","d","e"]');

do $$
declare
  o   uuid := '00000000-0000-4000-8000-0000000066a1';
  sa  uuid := '00000000-0000-4000-8000-0000000066a5';
  c   uuid := '20000000-0000-4000-8000-0000000066c1';
  c2  uuid := '20000000-0000-4000-8000-0000000066c2';
  a   uuid := '10000000-0000-4000-8000-0000000066b1';
  d   uuid := '10000000-0000-4000-8000-0000000066b4';
  e   uuid := '50000000-0000-4000-8000-0000000066e1';
  e2  uuid := '50000000-0000-4000-8000-0000000066e2';
  e3  uuid := '50000000-0000-4000-8000-0000000066e3';
  e4  uuid := '50000000-0000-4000-8000-0000000066e4';
  l   uuid := '50000000-0000-4000-8000-0000000066f1';
  l2  uuid := '50000000-0000-4000-8000-0000000066f2';
  k   uuid := '50000000-0000-4000-8000-0000000066f3';
  f   uuid := '50000000-0000-4000-8000-0000000066f9';
  class_set uuid := '30000000-0000-4000-8000-0000000066d1';
  lab   uuid := '30000000-0000-4000-8000-0000000066d2';
  spare uuid := '30000000-0000-4000-8000-0000000066d3';
  pair1 uuid := '40000000-0000-4000-8000-0000000066f1';
  f_set   uuid := '30000000-0000-4000-8000-0000000066d8';
  c2_set  uuid := '30000000-0000-4000-8000-0000000066d9';
begin
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c), class_set::text,
    'the class is on its own set');
  perform pg_temp.eq((select count(*)::text from team_stints where set_id in (lab, spare)), '0',
    'a set made for an activity logs no stints');

  perform pg_temp.ok(o, format('update activities set team_set_id = %L where id in (%L, %L, %L, %L)', lab, e, e3, l, k),
    'the owner gives E, E3, L and K the lab teams');
  perform pg_temp.ok(o, format('update activities set team_set_id = %L where id = %L', spare, e4),
    'and E4 the spare set');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c), class_set::text,
    'the class''s teams do not change');
  perform pg_temp.eq(pg_temp.team_of(e, a), 'Pair 1', 'te_team_of gives A their own pair on E');
  perform pg_temp.eq(pg_temp.team_of(e2, a), 'Team 1', 'and their class team on E2');
  perform pg_temp.eq(pg_temp.team_of(e, d), null, 'D, on no pair, has no team on E');

  -- ---- freezing from the activity's own teams
  perform pg_temp.ok(sa, format($q$select save_team_eval(%L, '[]', '[]', false)$q$, e), 'A saves a draft on E');
  perform pg_temp.eq(pg_temp.frozen(e), 'Pair 1:A Pair 1:C Pair 2:B', 'which freezes E''s own teams');
  perform pg_temp.ok(sa, format($q$select save_team_eval(%L, '[]', '[]', false)$q$, e2), 'A saves a draft on E2');
  perform pg_temp.eq(pg_temp.frozen(e2), 'Team 1:A Team 1:B Team 2:C Team 2:D', 'which freezes the class''s');

  perform pg_temp.ok(o, format('select start_live_team(%L)', l), 'the owner starts team mode on L');
  perform pg_temp.eq(pg_temp.frozen(l), 'Pair 1:A Pair 1:C Pair 2:B', 'L runs with its own teams');
  perform pg_temp.ok(o, format('select start_live_team(%L)', l2), 'and on L2');
  perform pg_temp.eq(pg_temp.frozen(l2), 'Team 1:A Team 1:B Team 2:C Team 2:D', 'L2 with the class''s');

  perform pg_temp.ok(o, format('insert into tutorial_marks (activity_id, team_id, slot, accuracy) values (%L, %L, 1, 4)', k, pair1),
    'the owner marks Pair 1 on K''s sheet');
  perform pg_temp.eq(pg_temp.frozen(k), 'Pair 1:A Pair 1:C Pair 2:B', 'which freezes K''s own teams');

  perform pg_temp.eq(pg_temp.val(o, format('select score_team_eval(%L)->>''students''', e3)), '3',
    'scoring E3, nobody saved, grades the three on its own teams');
  perform pg_temp.eq(pg_temp.frozen(e3), '', 'and freezes nothing');

  -- ---- frozen wins
  perform pg_temp.ok(o, format('update activities set team_set_id = null where id = %L', e), 'the owner hands E back to the class''s teams');
  perform pg_temp.eq(pg_temp.team_of(e, a), 'Pair 1', 'E is frozen, so A still evaluates Pair 1');

  -- ---- the set has to be the course's
  insert into team_sets (id, course_id, activity_id, name) values (f_set, c2, f, 'For F');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c2), null,
    'a set made for an activity is not adopted as the class''s, on a course with none');
  insert into team_sets (id, course_id, name) values (c2_set, c2, 'Whole class');
  perform pg_temp.eq((select current_team_set_id::text from courses where id = c2), c2_set::text,
    'a whole-session set is');
  perform pg_temp.refused(o, format('update activities set team_set_id = %L where id = %L', c2_set, e2),
    'an activity can''t use another course''s set', 'another course');
  perform pg_temp.refused(o, format($q$insert into activities (course_id, title, team_set_id) values (%L, 'X', %L)$q$, c, c2_set),
    'nor be made with one', 'another course');

  -- ---- deleting the own set
  perform pg_temp.eq(pg_temp.team_of(e4, d), 'Spare 1', 'D is on Spare 1 for E4');
  perform pg_temp.ok(o, format('delete from team_sets where id = %L', spare), 'the owner deletes the spare set');
  perform pg_temp.eq((select team_set_id::text from activities where id = e4), null, 'E4 loses its own set');
  perform pg_temp.eq(pg_temp.team_of(e4, d), 'Team 2', 'and goes back to the class''s teams');

  perform pg_temp.eq((select count(*)::text from team_stints where set_id in (lab, spare)), '0',
    'nothing on an activity''s own set was logged');
  perform pg_temp.refused(o, format('select activity_team_set(%L)', e), 'the helper isn''t callable');
end $$;

\echo 'All activity team checks passed.'
rollback;
