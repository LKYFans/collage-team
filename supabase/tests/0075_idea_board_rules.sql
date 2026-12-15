-- What 0075 promises: a team's members add steps to their own team's idea
-- board, as themselves, now; the team and its course's staff read them; nobody
-- else does; and nobody, staff included, changes or removes a step.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0075_idea_board_rules.sql
--
-- LOCAL DATABASE ONLY, after every migration through 0075. Everything runs in
-- one transaction that is rolled back, and each check runs as the
-- `authenticated` role with that person's JWT claims.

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
  if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
  execute q;
  perform pg_temp.as_admin();
  raise notice 'ok    %', label;
exception when others then
  perform pg_temp.as_admin();
  raise exception 'FAIL  % — unexpected error: %', label, sqlerrm;
end $$;

/** Refused, for this person (null: the database owner, which RLS doesn't apply to). */
create function pg_temp.refused(uid uuid, q text, label text, want text default null) returns void
language plpgsql as $$
declare got text;
begin
  begin
    if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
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

/** A scalar query's answer, as this person (null: the database owner). */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  if uid is null then perform pg_temp.as_admin(); else perform pg_temp.as_user(uid); end if;
  execute q into r;
  perform pg_temp.as_admin();
  return r;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C1 and has T as a TF. S1 and S2 are on Team 1, S3 on Team 2. Z is on
-- no course.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'o@rules.test'),
  ('a0000000-0000-4000-8000-000000000002', 't@rules.test'),
  ('a0000000-0000-4000-8000-000000000005', 's1@rules.test'),
  ('a0000000-0000-4000-8000-000000000006', 's2@rules.test'),
  ('a0000000-0000-4000-8000-000000000007', 's3@rules.test'),
  ('a0000000-0000-4000-8000-000000000009', 'z@rules.test');

insert into courses (id, name, owner_id) values
  ('c0000000-0000-4000-8000-000000000001', 'C1', 'a0000000-0000-4000-8000-000000000001');
insert into course_tfs (course_id, name, email, user_id) values
  ('c0000000-0000-4000-8000-000000000001', 'T', 't@rules.test', 'a0000000-0000-4000-8000-000000000002');
insert into students (id, course_id, name, email, user_id, position) values
  ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'S1', 's1@rules.test',
   'a0000000-0000-4000-8000-000000000005', 1),
  ('b0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001', 'S2', 's2@rules.test',
   'a0000000-0000-4000-8000-000000000006', 2),
  ('b0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000001', 'S3', 's3@rules.test',
   'a0000000-0000-4000-8000-000000000007', 3);
insert into team_sets (id, course_id, name, created_at) values
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001', 'Now', now());
insert into teams (id, team_set_id, name, position) values
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Team 1', 0),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', 'Team 2', 1);
insert into team_members (team_id, student_id) values
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
  ('e0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002'),
  ('e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003');
update courses set current_team_set_id = 'd0000000-0000-4000-8000-000000000001'
 where id = 'c0000000-0000-4000-8000-000000000001';


do $$
declare
  o  uuid := 'a0000000-0000-4000-8000-000000000001';
  t  uuid := 'a0000000-0000-4000-8000-000000000002';
  s1 uuid := 'a0000000-0000-4000-8000-000000000005';
  s2 uuid := 'a0000000-0000-4000-8000-000000000006';
  s3 uuid := 'a0000000-0000-4000-8000-000000000007';
  z  uuid := 'a0000000-0000-4000-8000-000000000009';
  team1 text := 'e0000000-0000-4000-8000-000000000001';
  team2 text := 'e0000000-0000-4000-8000-000000000002';
  add_note text := $f$insert into idea_board_events (team_id, kind, body) values (%L, 'add', '{"note":"n1","col":"ideas","text":"Ask sales"}')$f$;
begin
  -- Adding
  perform pg_temp.ok(s1, format(add_note, team1), 'S1 adds a note to Team 1''s board');
  perform pg_temp.ok(s2, format($f$insert into idea_board_events (team_id, kind, body) values (%L, 'vote', '{"note":"n1","on":true}')$f$, team1),
    'S2, a teammate, votes on it');
  perform pg_temp.refused(s3, format(add_note, team1), 'S3 adds to Team 1''s board, not theirs');
  perform pg_temp.refused(o, format(add_note, team1), 'the owner adds to a team''s board');
  perform pg_temp.refused(t, format(add_note, team1), 'a TF adds to a team''s board');
  perform pg_temp.refused(z, format(add_note, team1), 'someone on no course adds');
  perform pg_temp.refused(s1, format($f$insert into idea_board_events (team_id, kind, body) values (%L, 'shout', '{}')$f$, team1),
    'a step of a kind the board doesn''t have', 'check');
  perform pg_temp.refused(s1, format($f$insert into idea_board_events (team_id, kind, body) values (%L, 'add', '[1,2]')$f$, team1),
    'a body that isn''t an object', 'check');
  perform pg_temp.refused(s1, format($f$insert into idea_board_events (team_id, kind, body) values (%L, 'add', jsonb_build_object('text', repeat('x', 5000)))$f$, team1),
    'a body too big for a note', 'check');
  perform pg_temp.refused(s1, format($f$insert into idea_board_events (team_id, kind, body, student_id) values (%L, 'add', '{}', 'b0000000-0000-4000-8000-000000000002')$f$, team1),
    'S1 says the step is S2''s', 'permission');
  perform pg_temp.refused(s1, format($f$insert into idea_board_events (team_id, kind, body, at) values (%L, 'add', '{}', '2020-01-01')$f$, team1),
    'S1 backdates a step', 'permission');

  -- Who and when are the database's
  perform pg_temp.eq(pg_temp.val(null, $q$select student_id::text from idea_board_events where kind = 'add'$q$),
    'b0000000-0000-4000-8000-000000000001', 'the note is S1''s roster row');
  perform pg_temp.eq(pg_temp.val(null, $q$select student_id::text from idea_board_events where kind = 'vote'$q$),
    'b0000000-0000-4000-8000-000000000002', 'the vote is S2''s');
  perform pg_temp.eq(pg_temp.val(null, $q$select (max(seq) > min(seq))::text from idea_board_events$q$), 'true', 'steps are in order');

  -- Reading
  perform pg_temp.sees(s1, 'select * from idea_board_events', 2, 'S1 reads their team''s board');
  perform pg_temp.sees(s2, 'select * from idea_board_events', 2, 'S2 reads it too');
  perform pg_temp.sees(s3, 'select * from idea_board_events', 0, 'S3, on Team 2, reads none of it');
  perform pg_temp.sees(o, 'select * from idea_board_events', 2, 'the owner reads it');
  perform pg_temp.sees(t, 'select * from idea_board_events', 2, 'a TF reads it');
  perform pg_temp.sees(z, 'select * from idea_board_events', 0, 'someone on no course reads none');

  -- Never changed or removed
  perform pg_temp.refused(s1, $q$update idea_board_events set body = '{"note":"n1","col":"ideas","text":"Changed"}' where kind = 'add'$q$,
    'S1 rewrites their own step');
  perform pg_temp.refused(s1, $q$delete from idea_board_events where kind = 'add'$q$, 'S1 deletes their own step');
  perform pg_temp.refused(o, $q$delete from idea_board_events$q$, 'the owner deletes steps');
  perform pg_temp.refused(null, $q$update idea_board_events set kind = 'edit'$q$, 'even the service role rewrites a step', 'can''t be changed');
  perform pg_temp.refused(null, $q$delete from idea_board_events$q$, 'even the service role deletes a step', 'can''t be changed');
  perform pg_temp.eq(pg_temp.val(null, $q$select body->>'text' from idea_board_events where kind = 'add'$q$), 'Ask sales', 'the words are as added');

  -- A student who leaves keeps their steps on the board, by nobody
  perform pg_temp.ok(null, $q$delete from students where id = 'b0000000-0000-4000-8000-000000000002'$q$, 'S2 leaves the course');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*)::text from idea_board_events where student_id is null$q$), '1', 'their vote stays, by nobody');

  -- A step goes only with its whole team
  perform pg_temp.ok(null, format($q$delete from teams where id = %L$q$, team1), 'Team 1 is deleted');
  perform pg_temp.eq(pg_temp.val(null, $q$select count(*)::text from idea_board_events$q$), '0', 'its board goes with it');
end $$;

rollback;
