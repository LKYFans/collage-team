-- What 0067 promises: requirements, notes, weights, staff-only, and the cap.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f supabase/tests/0067_project_panel_rubric.sql
--
-- LOCAL DATABASE ONLY (scripts/local-db.sh). Everything runs inside one
-- transaction that is rolled back at the end, so it leaves nothing behind —
-- but it inserts auth users, and it has no business near the live project.
--
-- The instructor builds a panel rubric (two criteria, a requirement that caps
-- grounding at 2 when not met, a staff-only note and a note for the team), a
-- judge grades a team, and the student reads the released results. A failed
-- check stops the script with what it expected.

\set ON_ERROR_STOP 1
begin;
-- Setup as the superuser (no signed-in user).
create or replace function pg_temp.expect_error(stmt text, pattern text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    if sqlerrm !~* pattern then raise exception 'wrong error for [%]: % (wanted /%/)', stmt, sqlerrm, pattern; end if;
    raise notice 'ok    refused: %', sqlerrm; return;
  end;
  raise exception 'expected an error for: %', stmt;
end $$;
grant execute on function pg_temp.expect_error(text, text) to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'prof@lse.test'),
  ('00000000-0000-0000-0000-00000000000b', 'student@lse.test');
insert into courses (id, name, code, owner_id) values ('c0000000-0000-0000-0000-000000000001', 'MG486', 'MG486', '00000000-0000-0000-0000-00000000000a');
insert into team_sets (id, course_id, name) values ('d0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Teams');
update courses set current_team_set_id = 'd0000000-0000-0000-0000-000000000001' where id = 'c0000000-0000-0000-0000-000000000001';
insert into teams (id, team_set_id, name) values ('e0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'Team 1');
insert into students (id, course_id, name, email, user_id) values ('f0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Ada', 'student@lse.test', '00000000-0000-0000-0000-00000000000b');
insert into team_members values ('e0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001');

-- The instructor builds a panel rubric.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into projects (id, course_id, title, graders_per_team) values ('a0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'Demo Day panel', 3);
insert into project_categories (id, project_id, position, name, kind, weight, guidance, staff_only, caps_category, cap_score) values
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 0, 'Grounding and provenance', 'scale', 20, 'Cites the dossier', false, null, null),
  ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 1, 'Framework application', 'scale', 20, '', false, null, null),
  -- a check capping a category inserted in the same statement
  ('b0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000001', 2, 'No fabricated citation', 'check', null, '', false, 'b0000000-0000-0000-0000-000000000001', 2),
  ('b0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000001', 3, 'Who answered what', 'note', null, '', true, null, null),
  ('b0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000001', 4, 'Comments for the team', 'note', null, '', false, null, null);

select pg_temp.expect_error($$insert into project_categories (project_id, name, kind, caps_category, cap_score) values ('a0000000-0000-0000-0000-000000000001', 'bad', 'scale', 'b0000000-0000-0000-0000-000000000001', 2)$$, 'cap_on_check');
select pg_temp.expect_error($$update project_categories set caps_category = id where id = 'b0000000-0000-0000-0000-000000000003'$$, 'cap_on_check');
select pg_temp.expect_error($$update project_categories set cap_score = 5 where id = 'b0000000-0000-0000-0000-000000000003'$$, 'cap_score');
select pg_temp.expect_error($$update project_categories set weight = 101 where id = 'b0000000-0000-0000-0000-000000000001'$$, 'weight');

-- A judge grades.
insert into project_gradings (project_id, team_id, slot, grader_name) values ('a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 1, 'Judge Rock');
insert into project_scores (project_id, team_id, slot, category_id, score, reason) values
  ('a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 1, 'b0000000-0000-0000-0000-000000000001', 4, 'Every answer cited'),
  ('a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 1, 'b0000000-0000-0000-0000-000000000002', 3, 'Uses the flips');
-- notes need nothing; the check has no verdict yet
select pg_temp.expect_error($$update project_gradings set done_at = now() where slot = 1$$, 'every requirement is met.*"No fabricated citation" isn''t finished');
insert into project_scores (project_id, team_id, slot, category_id, met, reason) values
  ('a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 1, 'b0000000-0000-0000-0000-000000000003', false, '');
select pg_temp.expect_error($$update project_gradings set done_at = now() where slot = 1$$, 'and why if it isn''t.*"No fabricated citation"');
update project_scores set reason = 'Q7 cited a paper that is not in the dossier' where category_id = 'b0000000-0000-0000-0000-000000000003';
select pg_temp.expect_error($$update project_gradings set done_at = now() where slot = 1$$, '"Grounding and provenance" can be at most 2 while "No fabricated citation"');
update project_scores set score = 2 where category_id = 'b0000000-0000-0000-0000-000000000001';
insert into project_scores (project_id, team_id, slot, category_id, reason) values
  ('a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 1, 'b0000000-0000-0000-0000-000000000004', 'Ada took Q1 and the news item: strong.'),
  ('a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 1, 'b0000000-0000-0000-0000-000000000005', 'Good claim; tighten citations.');
update project_gradings set done_at = now() where slot = 1;
do $$ begin assert (select done_at is not null from project_gradings where slot = 1), 'should be done'; end $$;

-- While done: the cap holds from both sides.
select pg_temp.expect_error($$update project_scores set score = 3 where category_id = 'b0000000-0000-0000-0000-000000000001'$$, 'can be at most 2');
update project_scores set met = true where category_id = 'b0000000-0000-0000-0000-000000000003';
update project_scores set score = 4 where category_id = 'b0000000-0000-0000-0000-000000000001';
select pg_temp.expect_error($$update project_scores set met = false where category_id = 'b0000000-0000-0000-0000-000000000003'$$, 'can be at most 2 while');
select pg_temp.expect_error($$update project_scores set met = null where category_id = 'b0000000-0000-0000-0000-000000000003'$$, 'needs a verdict');
-- a note can be blanked while done
update project_scores set reason = '' where category_id = 'b0000000-0000-0000-0000-000000000005';

-- A note added keeps it done; a check added reopens it.
insert into project_categories (project_id, position, name, kind) values ('a0000000-0000-0000-0000-000000000001', 5, 'Prize?', 'note');
do $$ begin assert (select done_at is not null from project_gradings where slot = 1), 'a note must not reopen'; end $$;
insert into project_categories (id, project_id, position, name, kind) values ('b0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000001', 6, 'Own evidence >= 25%', 'check');
do $$ begin assert (select done_at is null from project_gradings where slot = 1), 'a check must reopen'; end $$;
insert into project_scores (project_id, team_id, slot, category_id, met) values ('a0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 1, 'b0000000-0000-0000-0000-000000000006', true);
update project_gradings set done_at = now() where slot = 1;

-- Turning the check back to "not met" needs a reopen; a tighter cap reopens by itself.
update project_gradings set done_at = null where slot = 1;
update project_scores set met = false, reason = 'fabricated', score = null where category_id = 'b0000000-0000-0000-0000-000000000003';
update project_scores set score = 2 where category_id = 'b0000000-0000-0000-0000-000000000001';
update project_gradings set done_at = now() where slot = 1;
update project_categories set cap_score = 1 where id = 'b0000000-0000-0000-0000-000000000003';
do $$ begin assert (select done_at is null from project_gradings where slot = 1), 'a tighter cap must reopen'; end $$;
update project_scores set score = 1 where category_id = 'b0000000-0000-0000-0000-000000000001';
update project_gradings set done_at = now() where slot = 1;
-- A scored category turned into a note leaves it done; a note turned into a check reopens.
update project_categories set kind = 'note' where id = 'b0000000-0000-0000-0000-000000000002';
do $$ begin assert (select done_at is not null from project_gradings where slot = 1), 'scale->note keeps done'; end $$;
update project_categories set kind = 'check' where id = 'b0000000-0000-0000-0000-000000000005';
do $$ begin assert (select done_at is null from project_gradings where slot = 1), 'note->check reopens'; end $$;
update project_categories set kind = 'note' where id = 'b0000000-0000-0000-0000-000000000005';
update project_gradings set done_at = now() where slot = 1;

-- Deleting the capped category drops the cap, not the check.
-- (Kept for the student read below: do it on a copy.)
insert into project_categories (id, project_id, position, name, kind) values ('b0000000-0000-0000-0000-000000000007', 'a0000000-0000-0000-0000-000000000001', 7, 'tmp', 'scale');
update project_gradings set done_at = null where slot = 1;
update project_categories set caps_category = 'b0000000-0000-0000-0000-000000000007' where id = 'b0000000-0000-0000-0000-000000000006';
update project_categories set cap_score = 2 where id = 'b0000000-0000-0000-0000-000000000006';
delete from project_categories where id = 'b0000000-0000-0000-0000-000000000007';
do $$ begin assert (select caps_category is null and cap_score = 2 from project_categories where id = 'b0000000-0000-0000-0000-000000000006'), 'cap target cleared'; end $$;
update project_gradings set done_at = now() where slot = 1;

update projects set released_at = now();
reset role;

-- The student, once released.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$
declare r jsonb; n int;
begin
  select count(*) into n from project_categories where staff_only;
  assert n = 0, 'student must not read staff-only categories';
  select count(*) into n from project_categories;
  assert n = 6, format('student reads the other 6 categories, got %s', n);
  select count(*) into n from project_scores;
  assert n = 0, 'student must not read project_scores';
  r := project_results('a0000000-0000-0000-0000-000000000001');
  assert (r->>'graders')::int = 1, 'one done grading';
  assert not exists (select 1 from jsonb_array_elements(r->'scores') e where e->>'category_id' = 'b0000000-0000-0000-0000-000000000004'), 'no staff-only notes in results';
  assert exists (select 1 from jsonb_array_elements(r->'scores') e where e->>'category_id' = 'b0000000-0000-0000-0000-000000000003' and (e->>'met')::boolean = false), 'check verdict in results';
  raise notice 'ok    the student reads % released scores: no judges-only note, no other team''s, no raw rows', jsonb_array_length(r->'scores');
end $$;
do $$ declare n int; begin
  update project_scores set met = true; get diagnostics n = row_count;
  assert n = 0, 'a student must not write scores';
  raise notice 'ok    a student can''t write scores';
end $$;
reset role;
select 'ALL 0067 CHECKS PASSED' as result;
rollback;
