-- What 0074 promises: Formative checks adds a bucket that changes nothing
-- until it is switched on, and quizzes that mark themselves, keep every
-- attempt, hide the right answers until the quiz says, and reach the
-- gradebook only through staff.
--
--   npm run test:sql -- 0074
--
-- 1. The bucket needs nothing, is off for every class, and owns 'quiz'.
-- 2. A quiz gets its settings; it is out of its marked questions' points;
--    each kind is marked as the migration says.
-- 3. Only the instructor writes questions, keys and settings.
-- 4. Students read the questions of a quiz open to them, never the keys;
--    staff read both; nobody else reads anything.
-- 5. submit_quiz marks every answer, keeps it as written, and shows the quiz
--    as turned in.
-- 6. The right answers reach a student once they've handed it in, and after
--    the due date when the quiz says so.
-- 7. A student reads their own attempts; nobody writes them but submit_quiz.
-- 8. Retakes when allowed; closed at the due date where hand-ins close, and
--    open again where reopened; bad answers refused whole.
-- 9. With the bucket off, nothing can be handed in and nothing is lost.
-- 10. Once taken, questions stay; a key or points changing re-marks
--     everyone and moves the total.
-- 11. score_quiz: complete or best score, for review or released, never over
--     an excused row; a quiz score is never recomputed from a rubric.
-- 12. Running the file again changes nothing.
-- 13. Deleting the quiz takes everything in it.
--
-- LOCAL DATABASE ONLY. Everything runs in one transaction that is rolled
-- back, and each check runs as the `authenticated` role with that person's
-- JWT claims.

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

create function pg_temp.sees(uid uuid, q text, want int, label text) returns void language plpgsql as $$
declare got int;
begin
  perform pg_temp.as_user(uid);
  execute 'select count(*) from (' || q || ') x' into got;
  perform pg_temp.as_admin();
  if got is distinct from want then
    raise exception 'FAIL  % — saw % rows, expected %', label, got, want;
  end if;
  raise notice 'ok    % (% rows)', label, got;
end $$;

create function pg_temp.eq(got text, want text, label text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FAIL  % — got %, expected %', label, coalesce(got, 'null'), coalesce(want, 'null');
  end if;
  raise notice 'ok    % (%)', label, coalesce(got, 'null');
end $$;

/** The first column of q's first row, as text, run as uid. */
create function pg_temp.val(uid uuid, q text) returns text language plpgsql as $$
declare got text;
begin
  perform pg_temp.as_user(uid);
  execute q into got;
  perform pg_temp.as_admin();
  return got;
exception when others then
  perform pg_temp.as_admin();
  raise exception 'FAIL  running % — unexpected error: %', q, sqlerrm;
end $$;

/** Switch a bucket in class C, as the admin page would (0067 tests the RPC). */
create function pg_temp.switch(b text, turn_on boolean) returns void language plpgsql as $$
begin
  insert into course_buckets (course_id, bucket_id, enabled)
  values ('20000000-0000-4000-8000-000000000001', b, turn_on)
  on conflict (course_id, bucket_id) do update set enabled = excluded.enabled;
end $$;


/** The people, classes, activities and questions below, by name. */
create function pg_temp.u(n text) returns uuid language sql immutable as $$
  select (case n
    when 'O'  then '00000000-0000-4000-8000-000000000001'
    when 'T'  then '00000000-0000-4000-8000-000000000002'
    when 'OD' then '00000000-0000-4000-8000-000000000003'
    when 'P'  then '00000000-0000-4000-8000-000000000004'
    when 'A1' then '00000000-0000-4000-8000-000000000011'
    when 'A2' then '00000000-0000-4000-8000-000000000012'
    when 'A3' then '00000000-0000-4000-8000-000000000013'
    when 'Z'  then '00000000-0000-4000-8000-000000000031'
    when 's1' then '10000000-0000-4000-8000-000000000011'
    when 's2' then '10000000-0000-4000-8000-000000000012'
    when 's3' then '10000000-0000-4000-8000-000000000013'
    when 'sz' then '10000000-0000-4000-8000-000000000031'
    when 'C'  then '20000000-0000-4000-8000-000000000001'
    when 'D'  then '20000000-0000-4000-8000-000000000002'
    when 'Q'  then '50000000-0000-4000-8000-000000000001'
    when 'QH' then '50000000-0000-4000-8000-000000000002'
    when 'H'  then '50000000-0000-4000-8000-000000000003'
    when 'QE' then '50000000-0000-4000-8000-000000000004'
    when 'QD' then '50000000-0000-4000-8000-000000000005'
    when 'q1' then '70000000-0000-4000-8000-000000000001'
    when 'q2' then '70000000-0000-4000-8000-000000000002'
    when 'q3' then '70000000-0000-4000-8000-000000000003'
    when 'q4' then '70000000-0000-4000-8000-000000000004'
    when 'q5' then '70000000-0000-4000-8000-000000000005'
    when 'q6' then '70000000-0000-4000-8000-000000000006'
    when 'q7' then '70000000-0000-4000-8000-000000000007'
    when 'q8' then '70000000-0000-4000-8000-000000000008'
  end)::uuid;
$$;

/** The print of a constant (an expression with no variables): v at every point. */
create function pg_temp.print(v numeric) returns jsonb language sql immutable as $$
  select jsonb_build_object('vars', '[]'::jsonb, 'values', (select jsonb_agg(v) from generate_series(1, 20)));
$$;

-- -------------------------------------------------------------- 1. bucket
do $$
begin
  perform pg_temp.eq((select requires::text || ' ' || on_for_new_classes::text || ' ' || activity_types::text
                        from buckets where id = 'formative_checks'), '{} false {quiz}',
    'Formative checks needs nothing, is off for new classes, and quizzes are its kind');
  perform pg_temp.eq((select count(*)::text from course_buckets where bucket_id = 'formative_checks'), '0',
    'no class had it switched on by the migration');
end $$;

-- ------------------------------------------------------------- fixtures
-- O owns C, T is its TF (who may grade, not release), A1–A3 are its
-- students. OD owns D, where Z is a student. P is a platform admin.
insert into auth.users (id, email) values
  (pg_temp.u('O'),  'o@quiz.test'),
  (pg_temp.u('T'),  't@quiz.test'),
  (pg_temp.u('OD'), 'od@quiz.test'),
  (pg_temp.u('P'),  'p@quiz.test'),
  (pg_temp.u('A1'), 'a1@quiz.test'),
  (pg_temp.u('A2'), 'a2@quiz.test'),
  (pg_temp.u('A3'), 'a3@quiz.test'),
  (pg_temp.u('Z'),  'z@quiz.test');
insert into platform_admins (user_id) values (pg_temp.u('P'));
insert into courses (id, name, owner_id) values
  (pg_temp.u('C'), 'Class C', pg_temp.u('O')),
  (pg_temp.u('D'), 'Class D', pg_temp.u('OD'));
update courses set tf_can_grade = true, tf_can_release = false where id = pg_temp.u('C');
insert into course_tfs (course_id, name, email, user_id) values
  (pg_temp.u('C'), 'T', 't@quiz.test', pg_temp.u('T'));
insert into students (id, course_id, name, email, user_id) values
  (pg_temp.u('s1'), pg_temp.u('C'), 'A1', 'a1@quiz.test', pg_temp.u('A1')),
  (pg_temp.u('s2'), pg_temp.u('C'), 'A2', 'a2@quiz.test', pg_temp.u('A2')),
  (pg_temp.u('s3'), pg_temp.u('C'), 'A3', 'a3@quiz.test', pg_temp.u('A3')),
  (pg_temp.u('sz'), pg_temp.u('D'), 'Z',  'z@quiz.test',  pg_temp.u('Z'));

-- Q: the quiz. QH: a quiz not open yet. H: an assignment. QE: a quiz with no
-- questions. QD: a quiz in class D.
insert into activities (id, course_id, title, type) values
  (pg_temp.u('Q'),  pg_temp.u('C'), 'Quiz',  'quiz'),
  (pg_temp.u('H'),  pg_temp.u('C'), 'H',     'assignment'),
  (pg_temp.u('QE'), pg_temp.u('C'), 'Empty', 'quiz'),
  (pg_temp.u('QD'), pg_temp.u('D'), 'QD',    'quiz');
insert into activities (id, course_id, title, type, opens_at) values
  (pg_temp.u('QH'), pg_temp.u('C'), 'Hidden', 'quiz', now() + interval '7 days');
-- Counted for completion, as the app makes a new quiz.
update activities set completion = true where id = pg_temp.u('Q');

-- One of each kind. q1–q5 have keys and are marked; q6 (a paragraph), q7 (a
-- scale) and q8 (a short answer with no accepted answers) aren't.
insert into quiz_questions (id, activity_id, position, kind, prompt, options, points) values
  (pg_temp.u('q1'), pg_temp.u('Q'), 1, 'mc',         'Which?',         '{Ay,Bee,Cee}',          2),
  (pg_temp.u('q2'), pg_temp.u('Q'), 2, 'multi',      'Tick both',      '{a,b,c,d}',             1),
  (pg_temp.u('q3'), pg_temp.u('Q'), 3, 'number',     'g?',             '{}',                    1),
  (pg_temp.u('q4'), pg_temp.u('Q'), 4, 'expression', 'One plus one',   '{}',                    1),
  (pg_temp.u('q5'), pg_temp.u('Q'), 5, 'short',      'Who?',           '{}',                    1),
  (pg_temp.u('q6'), pg_temp.u('Q'), 6, 'paragraph',  'Explain',        '{}',                    1),
  (pg_temp.u('q7'), pg_temp.u('Q'), 7, 'scale',      'How sure?',      '{Not sure,Very sure}',  1),
  (pg_temp.u('q8'), pg_temp.u('Q'), 8, 'short',      'Anything else?', '{}',                    1);
insert into quiz_keys (question_id, activity_id, correct, answer, tolerance, accept, prints, explanation) values
  (pg_temp.u('q1'), pg_temp.u('Q'), '{1}',   null, null, '{}',                    '[]', 'Bee, because.'),
  (pg_temp.u('q2'), pg_temp.u('Q'), '{0,2}', null, null, '{}',                    '[]', ''),
  (pg_temp.u('q3'), pg_temp.u('Q'), '{}',    9.8,  0.1,  '{}',                    '[]', ''),
  (pg_temp.u('q4'), pg_temp.u('Q'), '{}',    null, null, '{2}',  jsonb_build_array(pg_temp.print(2)), ''),
  (pg_temp.u('q5'), pg_temp.u('Q'), '{}',    null, null, '{Newton,Isaac Newton}', '[]', '');

select pg_temp.switch('formative_checks', true);

/** quiz_mark for one question of Q, as text, null as '-'. */
create function pg_temp.mark(q text, ans text, prt jsonb default null) returns text language sql as $$
  select coalesce(quiz_mark(x.kind, k, ans, prt)::text, '-')
    from quiz_questions x left join quiz_keys k on k.question_id = x.id
   where x.id = pg_temp.u(q);
$$;

/** Hand Q (or another quiz) in as uid; what submit_quiz returns. */
create function pg_temp.submit(uid text, answers jsonb, prints jsonb default '{}', quiz text default 'Q')
returns text language sql as $$
  select pg_temp.val(pg_temp.u(uid), format('select submit_quiz(%L, %L::jsonb, %L::jsonb)::text',
                                            pg_temp.u(quiz), answers, prints));
$$;

/** A student's attempt n: its marks in question order (Y right, N wrong, - unmarked) and score/out_of. */
create function pg_temp.attempt(sid text, num int) returns text language sql as $$
  select string_agg(case x.correct when true then 'Y' when false then 'N' else '-' end, '' order by q.position)
         || ' ' || t.score::text || '/' || t.out_of::text
    from quiz_attempts t
    join quiz_answers x on x.attempt_id = t.id
    join quiz_questions q on q.id = x.question_id
   where t.activity_id = pg_temp.u('Q') and t.student_id = pg_temp.u(sid) and t.n = num
   group by t.score, t.out_of;
$$;

/** A student's gradebook row for Q: status, score, complete-or-points. */
create function pg_temp.grade(sid text) returns text language sql as $$
  select coalesce((
    select r.status || ' ' || coalesce(r.score::text, '-') || ' ' || case when r.is_ci then 'ci' else 'pts' end
      from check_in_results r join check_ins ci on ci.id = r.check_in_id
     where ci.activity_id = pg_temp.u('Q') and ci.kind = 'individual' and r.student_id = pg_temp.u(sid)), 'none');
$$;

-- ------------------------------------------------- 2. settings and marking
do $$
begin
  perform pg_temp.eq((select show_answers || ' ' || retakes::text from quiz_settings where activity_id = pg_temp.u('Q')),
    'submit true', 'a new quiz has its settings: answers shown on handing in, retakes allowed');
  perform pg_temp.eq((select count(*)::text from quiz_settings
                       where activity_id in (pg_temp.u('QH'), pg_temp.u('QE'), pg_temp.u('QD'))), '3',
    'every quiz gets a settings row');
  perform pg_temp.eq((select count(*)::text from quiz_settings where activity_id = pg_temp.u('H')), '0',
    'an assignment doesn''t');
  perform pg_temp.eq((select points_total::text from activities where id = pg_temp.u('Q')), '6',
    'the quiz is out of the marked questions'' points: 2 + 1 + 1 + 1 + 1');

  perform pg_temp.eq(pg_temp.mark('q1', 'b'), 'true', 'multiple choice: the right letter, any case');
  perform pg_temp.eq(pg_temp.mark('q1', 'A'), 'false', 'multiple choice: another letter');
  perform pg_temp.eq(pg_temp.mark('q1', ''), 'false', 'multiple choice: blank is wrong');
  perform pg_temp.eq(pg_temp.mark('q2', 'AC'), 'true', 'checkboxes: exactly the key''s set');
  perform pg_temp.eq(pg_temp.mark('q2', 'A'), 'false', 'checkboxes: part of the set is wrong');
  perform pg_temp.eq(pg_temp.mark('q2', 'ACD'), 'false', 'checkboxes: more than the set is wrong');
  perform pg_temp.eq(pg_temp.mark('q3', '9.9'), 'true', 'a number: within the tolerance');
  perform pg_temp.eq(pg_temp.mark('q3', '9.91'), 'false', 'a number: just outside it');
  perform pg_temp.eq(pg_temp.mark('q3', 'nine'), 'false', 'a number: not a number is wrong, not an error');
  perform pg_temp.eq(pg_temp.mark('q3', '1e999999'), 'false', 'a number: too big to read is wrong, not an error');
  perform pg_temp.eq(pg_temp.mark('q4', '1+1', pg_temp.print(2)), 'true', 'an expression: the same print');
  perform pg_temp.eq(pg_temp.mark('q4', '1+2', pg_temp.print(3)), 'false', 'an expression: another print');
  perform pg_temp.eq(pg_temp.mark('q4', '1+1', null), 'false', 'an expression: no print is wrong');
  perform pg_temp.eq(pg_temp.mark('q4', '1+1', '{"vars": "x"}'), 'false', 'an expression: a broken print is wrong');
  perform pg_temp.eq(pg_temp.mark('q5', '  isaac   NEWTON '), 'true', 'a short answer: ignoring case and spacing');
  perform pg_temp.eq(pg_temp.mark('q5', 'Newtonian'), 'false', 'a short answer: something else');
  perform pg_temp.eq(pg_temp.mark('q6', 'Because'), '-', 'a paragraph isn''t marked');
  perform pg_temp.eq(pg_temp.mark('q7', '4'), '-', 'a scale isn''t marked');
  perform pg_temp.eq(pg_temp.mark('q8', 'anything'), '-', 'a short answer with no accepted answers isn''t marked');
end $$;

-- ------------------------------------------------- 3. writing the questions
do $$
begin
  perform pg_temp.ok(pg_temp.u('O'), format('update quiz_questions set prompt = %L where id = %L', 'Which one?', pg_temp.u('q1')),
    'the instructor edits a question');
  perform pg_temp.ok(pg_temp.u('O'), format('update quiz_keys set explanation = %L where question_id = %L', 'Bee.', pg_temp.u('q1')),
    'and its key');
  perform pg_temp.refused(pg_temp.u('T'), format('insert into quiz_questions (activity_id, kind) values (%L, %L)', pg_temp.u('Q'), 'paragraph'),
    'a TF can''t add a question');
  perform pg_temp.ok(pg_temp.u('T'), format('update quiz_questions set prompt = %L where id = %L', 'hacked', pg_temp.u('q1')),
    'a TF''s edit runs');
  perform pg_temp.eq((select prompt from quiz_questions where id = pg_temp.u('q1')), 'Which one?', '... and changes nothing');
  perform pg_temp.refused(pg_temp.u('T'), format('insert into quiz_keys (question_id, activity_id) values (%L, %L)', pg_temp.u('q6'), pg_temp.u('Q')),
    'a TF can''t write a key');
  perform pg_temp.refused(pg_temp.u('A1'), format('insert into quiz_questions (activity_id, kind) values (%L, %L)', pg_temp.u('Q'), 'paragraph'),
    'a student can''t add a question');
  perform pg_temp.ok(pg_temp.u('A1'), format('update quiz_settings set retakes = false where activity_id = %L', pg_temp.u('Q')),
    'a student''s change to the settings runs');
  perform pg_temp.eq((select retakes::text from quiz_settings where activity_id = pg_temp.u('Q')), 'true', '... and changes nothing');
  perform pg_temp.refused(pg_temp.u('O'), format('update quiz_settings set scored_at = now() where activity_id = %L', pg_temp.u('Q')),
    'nobody sets when it was put in the gradebook but score_quiz');
  perform pg_temp.refused(pg_temp.u('OD'), format('insert into quiz_questions (activity_id, kind) values (%L, %L)', pg_temp.u('Q'), 'paragraph'),
    'another class''s instructor can''t add one');
  perform pg_temp.ok(pg_temp.u('O'),
    format('update quiz_questions set unit = %L, figure_path = %L where id = %L', 'm/s', pg_temp.u('Q') || '/live-fig.png', pg_temp.u('q1')),
    'the instructor gives a question a unit and a picture');
  perform pg_temp.eq((select unit || ' ' || figure_path from quiz_questions where id = pg_temp.u('q1')),
    'm/s ' || pg_temp.u('Q') || '/live-fig.png', '... which are kept');
  perform pg_temp.refused(pg_temp.u('O'), format('update quiz_questions set unit = repeat(%L, 41) where id = %L', 'x', pg_temp.u('q1')),
    'a unit is at most 40 characters');
  perform pg_temp.ok(pg_temp.u('O'), format('update quiz_questions set unit = null, figure_path = null where id = %L', pg_temp.u('q1')),
    'and both can be taken off');
end $$;

-- -------------------------------------------------- 4. reading, before
do $$
declare
  qs text := format('select 1 from quiz_questions where activity_id = %L', pg_temp.u('Q'));
  ks text := format('select 1 from quiz_keys where activity_id = %L', pg_temp.u('Q'));
  ak text := format('select 1 from quiz_answer_key(%L)', pg_temp.u('Q'));
begin
  perform pg_temp.sees(pg_temp.u('A1'), qs, 8, 'a student reads the questions of a quiz open to them');
  perform pg_temp.sees(pg_temp.u('A1'), format('select 1 from quiz_questions where activity_id = %L', pg_temp.u('QH')), 0,
    'but none of one not open yet');
  perform pg_temp.sees(pg_temp.u('A1'), format('select 1 from quiz_settings where activity_id = %L', pg_temp.u('Q')), 1,
    'and its settings');
  perform pg_temp.sees(pg_temp.u('T'), qs, 8, 'the TF reads them');
  perform pg_temp.sees(pg_temp.u('Z'), qs, 0, 'a student of another class doesn''t');
  perform pg_temp.sees(pg_temp.u('OD'), qs, 0, 'nor another class''s instructor');
  perform pg_temp.sees(pg_temp.u('P'), qs, 0, 'nor a platform admin');

  perform pg_temp.sees(pg_temp.u('A1'), ks, 0, 'a student never reads the keys');
  perform pg_temp.sees(pg_temp.u('T'), ks, 5, 'the TF does');
  perform pg_temp.sees(pg_temp.u('P'), ks, 0, 'a platform admin doesn''t');
  perform pg_temp.sees(pg_temp.u('A1'), ak, 0, 'nor gets them from quiz_answer_key before handing it in');
  perform pg_temp.sees(pg_temp.u('O'), ak, 5, 'the instructor gets them there');
  perform pg_temp.sees(pg_temp.u('Z'), ak, 0, 'another class''s student doesn''t');
end $$;

-- ------------------------------------------------------------ 5. handing in
do $$
begin
  perform pg_temp.eq(pg_temp.submit('A1',
      jsonb_build_object(pg_temp.u('q1'), 'B', pg_temp.u('q2'), 'AC', pg_temp.u('q3'), '9.85', pg_temp.u('q4'), '1+1',
                         pg_temp.u('q5'), ' isaac  NEWTON ', pg_temp.u('q6'), 'Because.', pg_temp.u('q7'), '4'),
      jsonb_build_object(pg_temp.u('q4'), pg_temp.print(2))),
    '{"n": 1, "score": 6, "out_of": 6}', 'A1 hands it in, all right: 6 out of 6');
  perform pg_temp.eq(pg_temp.attempt('s1', 1), 'YYYYY--- 6/6', 'marked question by question, the unmarked ones left unmarked');
  perform pg_temp.eq(pg_temp.submit('A2',
      jsonb_build_object(pg_temp.u('q1'), 'A', pg_temp.u('q2'), 'A', pg_temp.u('q3'), '10', pg_temp.u('q4'), '1+2',
                         pg_temp.u('q5'), 'Einstein'),
      jsonb_build_object(pg_temp.u('q4'), pg_temp.print(3))),
    '{"n": 1, "score": 0, "out_of": 6}', 'A2 hands it in, all wrong: 0 out of 6');
  perform pg_temp.eq(pg_temp.attempt('s2', 1), 'NNNNN--- 0/6', 'and what A2 left out is kept blank');
  perform pg_temp.eq((select string_agg(x.answer, '|' order by q.position) from quiz_answers x
                        join quiz_attempts t on t.id = x.attempt_id join quiz_questions q on q.id = x.question_id
                       where t.student_id = pg_temp.u('s2')), 'A|A|10|1+2|Einstein|||', 'what they wrote is kept as written');
  perform pg_temp.eq(pg_temp.grade('s1'), 'submitted - pts', 'the gradebook shows A1''s as turned in, unscored');
  perform pg_temp.eq(pg_temp.grade('s2'), 'submitted - pts', 'and A2''s');
  perform pg_temp.eq(pg_temp.grade('s3'), 'none', 'and nothing for A3, who hasn''t');
  perform pg_temp.eq((select max_points::text || ' ' || scale from check_ins
                       where activity_id = pg_temp.u('Q') and kind = 'individual'), '6 points',
    'its gradebook column is out of what the quiz is');
end $$;

-- ------------------------------------------------- 6. the answers, after
do $$
declare ak text := format('select 1 from quiz_answer_key(%L)', pg_temp.u('Q'));
begin
  perform pg_temp.sees(pg_temp.u('A1'), ak, 5, 'having handed it in, A1 gets the right answers');
  perform pg_temp.eq(pg_temp.val(pg_temp.u('A1'), format('select explanation from quiz_answer_key(%L) where question_id = %L',
                                                         pg_temp.u('Q'), pg_temp.u('q1'))),
    'Bee.', 'with the explanations');
  perform pg_temp.sees(pg_temp.u('A3'), ak, 0, 'A3, who hasn''t handed it in, doesn''t');
end $$;

update activities set due_at = now() + interval '1 day' where id = pg_temp.u('Q');
select pg_temp.ok(pg_temp.u('O'), format('update quiz_settings set show_answers = %L where activity_id = %L', 'due', pg_temp.u('Q')),
  'the instructor shows answers only after the due date');
do $$
declare ak text := format('select 1 from quiz_answer_key(%L)', pg_temp.u('Q'));
begin
  perform pg_temp.sees(pg_temp.u('A1'), ak, 0, 'before the due date A1 doesn''t get them');
  perform pg_temp.sees(pg_temp.u('O'), ak, 5, 'the instructor still does');
end $$;
update activities set due_at = now() - interval '1 hour' where id = pg_temp.u('Q');
select pg_temp.sees(pg_temp.u('A1'), format('select 1 from quiz_answer_key(%L)', pg_temp.u('Q')), 5,
  'after it, A1 does');
update activities set due_at = null where id = pg_temp.u('Q');
select pg_temp.sees(pg_temp.u('A1'), format('select 1 from quiz_answer_key(%L)', pg_temp.u('Q')), 5,
  'and with no due date, straight away');
update quiz_settings set show_answers = 'submit' where activity_id = pg_temp.u('Q');

-- --------------------------------------------------- 7. who reads attempts
do $$
declare
  ts text := format('select 1 from quiz_attempts where activity_id = %L', pg_temp.u('Q'));
  xs text := format('select 1 from quiz_answers where activity_id = %L', pg_temp.u('Q'));
begin
  perform pg_temp.sees(pg_temp.u('A1'), ts, 1, 'a student reads their own attempt');
  perform pg_temp.sees(pg_temp.u('A1'), xs, 8, 'and its answers, not A2''s');
  perform pg_temp.sees(pg_temp.u('T'), ts, 2, 'the TF reads everyone''s attempts');
  perform pg_temp.sees(pg_temp.u('T'), xs, 16, 'and answers');
  perform pg_temp.sees(pg_temp.u('Z'), ts, 0, 'a student of another class reads none');
  perform pg_temp.sees(pg_temp.u('OD'), xs, 0, 'nor does another class''s instructor');
  perform pg_temp.sees(pg_temp.u('P'), ts, 0, 'nor a platform admin');

  perform pg_temp.refused(pg_temp.u('A1'),
    format('insert into quiz_attempts (activity_id, student_id, n, score, out_of) values (%L, %L, 9, 6, 6)', pg_temp.u('Q'), pg_temp.u('s1')),
    'a student can''t write an attempt of their own', 'permission denied');
  perform pg_temp.refused(pg_temp.u('A2'), format('update quiz_answers set correct = true, points = 2 where activity_id = %L', pg_temp.u('Q')),
    'nor mark their own answers right', 'permission denied');
  perform pg_temp.refused(pg_temp.u('O'), format('delete from quiz_attempts where activity_id = %L', pg_temp.u('Q')),
    'nor does the instructor delete an attempt', 'permission denied');
end $$;

-- ---------------------------------------------- 8. retakes and closing
do $$
begin
  perform pg_temp.eq(pg_temp.submit('A1', '{}'), '{"n": 2, "score": 0, "out_of": 6}', 'A1 takes it again, blank this time: attempt 2');
  perform pg_temp.eq(pg_temp.attempt('s1', 1), 'YYYYY--- 6/6', 'the first attempt is kept as it was');
end $$;
select pg_temp.ok(pg_temp.u('O'), format('update quiz_settings set retakes = false where activity_id = %L', pg_temp.u('Q')),
  'the instructor allows one go');
do $$
begin
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('Q')),
    'then A1 can''t take it again', 'only be taken once');
  perform pg_temp.eq(pg_temp.submit('A3', '{}'), '{"n": 1, "score": 0, "out_of": 6}', 'but A3 can take it for the first time');
end $$;
update quiz_settings set retakes = true where activity_id = pg_temp.u('Q');

-- Hand-ins close at the due date in class C; A2 is reopened.
insert into course_rules (course_id, rule_id, enabled) values (pg_temp.u('C'), 'common.handins_close', true)
on conflict (course_id, rule_id) do update set enabled = true;
update activities set due_at = now() - interval '1 hour' where id = pg_temp.u('Q');
do $$
begin
  perform pg_temp.refused(pg_temp.u('A2'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('Q')),
    'after the due date, where hand-ins close then, A2 can''t hand it in', 'closed at its due date');
end $$;
insert into hand_in_reopens (activity_id, student_id) values (pg_temp.u('Q'), pg_temp.u('s2'));
select pg_temp.eq(pg_temp.submit('A2', jsonb_build_object(pg_temp.u('q1'), 'B', pg_temp.u('q3'), '9.8')),
  '{"n": 2, "score": 3, "out_of": 6}', 'reopened for A2, A2 can: attempt 2');
select pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('Q')),
  'A1, not reopened, still can''t', 'closed at its due date');
update activities set due_at = null where id = pg_temp.u('Q');
update course_rules set enabled = false where course_id = pg_temp.u('C') and rule_id = 'common.handins_close';

do $$
begin
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('QH')),
    'a quiz not open yet can''t be handed in', 'isn''t a quiz open to you');
  perform pg_temp.refused(pg_temp.u('Z'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('Q')),
    'nor another class''s quiz', 'isn''t a quiz open to you');
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('QD')),
    'from either side', 'isn''t a quiz open to you');
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('H')),
    'nor an assignment', 'isn''t a quiz open to you');
  perform pg_temp.refused(pg_temp.u('O'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('Q')),
    'nor by the instructor, who isn''t a student', 'isn''t a quiz open to you');
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('QE')),
    'a quiz with no questions yet can''t be handed in', 'no questions yet');
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, %L)', pg_temp.u('Q'),
                                                  jsonb_build_object(gen_random_uuid(), 'x')),
    'an answer to a question the quiz doesn''t have is refused', 'doesn''t have');
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, %L)', pg_temp.u('Q'),
                                                  jsonb_build_object(pg_temp.u('q1'), 1)),
    'an answer that isn''t text is refused', 'is text');
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, %L)', pg_temp.u('Q'),
                                                  jsonb_build_object(pg_temp.u('q6'), repeat('x', 10001))),
    'and one past 10,000 characters', 'is text');
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''[]'')', pg_temp.u('Q')),
    'answers that aren''t a set by question are refused', 'one set');
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''{}'', %L)', pg_temp.u('Q'),
                                                  jsonb_build_object(pg_temp.u('q4'), 'x')),
    'and so is a print that isn''t one', 'is text');
  perform pg_temp.eq((select count(*)::text from quiz_attempts where activity_id = pg_temp.u('Q')), '5',
    'and nothing refused left an attempt behind');
end $$;

-- ---------------------------------------------------------- 9. bucket off
select pg_temp.switch('formative_checks', false);
do $$
begin
  perform pg_temp.refused(pg_temp.u('A1'), format('select submit_quiz(%L, ''{}'')', pg_temp.u('Q')),
    'with the bucket off a student can''t hand a quiz in', 'switched off');
  perform pg_temp.sees(pg_temp.u('A1'), format('select 1 from quiz_attempts where activity_id = %L', pg_temp.u('Q')), 2,
    'but still reads their attempts');
  perform pg_temp.ok(pg_temp.u('O'), format('update quiz_questions set prompt = %L where id = %L', 'Which one, then?', pg_temp.u('q1')),
    'and the instructor can still change the quiz');
  perform pg_temp.eq((select count(*)::text from quiz_attempts where activity_id = pg_temp.u('Q')), '5',
    'nothing was lost');
end $$;
select pg_temp.switch('formative_checks', true);

-- ------------------------------------------- 10. its shape stays, marks move
do $$
begin
  perform pg_temp.refused(pg_temp.u('O'), format('insert into quiz_questions (activity_id, kind) values (%L, %L)', pg_temp.u('Q'), 'paragraph'),
    'once taken, no question can be added', 'Students have taken this quiz');
  perform pg_temp.refused(pg_temp.u('O'), format('delete from quiz_questions where id = %L', pg_temp.u('q8')),
    'nor removed', 'Students have taken this quiz');
  perform pg_temp.refused(pg_temp.u('O'), format('update quiz_questions set kind = %L where id = %L', 'short', pg_temp.u('q6')),
    'nor turned into another kind', 'Students have taken this quiz');
  perform pg_temp.refused(pg_temp.u('O'), format('update quiz_questions set options = %L where id = %L', '{Ay,Bee,Cee,Dee}', pg_temp.u('q1')),
    'nor given another option', 'Students have taken this quiz');
  perform pg_temp.ok(pg_temp.u('O'), format('update quiz_questions set options = %L, position = 9 where id = %L', '{A,B,C}', pg_temp.u('q1')),
    'its options'' wording and its order can change');
  perform pg_temp.ok(pg_temp.u('O'), format('update quiz_questions set position = 1 where id = %L', pg_temp.u('q1')), 'and back');
  perform pg_temp.ok(pg_temp.u('O'), format('update quiz_questions set options = %L where id = %L', '{}', pg_temp.u('q7')),
    'a scale''s end words can go: no answer refers to them');
  perform pg_temp.ok(pg_temp.u('O'), format('update quiz_questions set options = %L where id = %L', '{Not sure,Very sure}', pg_temp.u('q7')),
    'and come back');
  perform pg_temp.refused(pg_temp.u('O'), format('update activities set type = %L where id = %L', 'assignment', pg_temp.u('Q')),
    'and it stays a quiz', 'has to stay a quiz');
  perform pg_temp.ok(pg_temp.u('O'), format('update activities set type = %L where id = %L', 'assignment', pg_temp.u('QE')),
    'a quiz nobody has taken can become something else');
end $$;

-- Before: A1 1 YYYYY--- 6/6, 2 blank; A2 1 NNNNN--- 0/6, 2 q1 B and q3 9.8.
select pg_temp.ok(pg_temp.u('O'), format('update quiz_keys set correct = %L where question_id = %L', '{0}', pg_temp.u('q1')),
  'the instructor corrects the key: A, not B');
do $$
begin
  perform pg_temp.eq(pg_temp.attempt('s1', 1), 'NYYYY--- 4/6', 'A1''s B is now wrong');
  perform pg_temp.eq(pg_temp.attempt('s2', 1), 'YNNNN--- 2/6', 'A2''s A is now right');
  perform pg_temp.eq(pg_temp.attempt('s2', 2), 'NNYNN--- 1/6', 'every attempt is marked again');
end $$;
select pg_temp.ok(pg_temp.u('O'), format('update quiz_questions set points = 3 where id = %L', pg_temp.u('q1')),
  'the instructor makes it worth 3');
do $$
begin
  perform pg_temp.eq(pg_temp.attempt('s2', 1), 'YNNNN--- 3/7', 'right answers earn the new points');
  perform pg_temp.eq(pg_temp.attempt('s1', 1), 'NYYYY--- 4/7', 'and every attempt is out of the new total');
  perform pg_temp.eq((select points_total::text from activities where id = pg_temp.u('Q')), '7', 'the quiz is out of 7');
  perform pg_temp.eq((select max_points::text from check_ins where activity_id = pg_temp.u('Q') and kind = 'individual'), '7',
    'and so is its gradebook column');
end $$;
select pg_temp.ok(pg_temp.u('O'), format('delete from quiz_keys where question_id = %L', pg_temp.u('q5')),
  'the instructor takes the key off the short answer');
do $$
begin
  perform pg_temp.eq(pg_temp.attempt('s1', 1), 'NYYY---- 3/6', 'it isn''t marked any more');
  perform pg_temp.eq((select points_total::text from activities where id = pg_temp.u('Q')), '6', 'nor counted in the total');
end $$;
select pg_temp.ok(pg_temp.u('O'),
  format('insert into quiz_keys (question_id, activity_id, accept) values (%L, %L, %L)', pg_temp.u('q5'), pg_temp.u('Q'), '{Newton,Isaac Newton}'),
  'and puts it back');
select pg_temp.eq(pg_temp.attempt('s1', 1), 'NYYYY--- 4/7', 'marked again');

-- ------------------------------------------------------- 11. the gradebook
-- Best attempts: A1 4 (of 4 and 0), A2 3 (of 3 and 1), A3 0.
do $$
declare sq text := format('select score_quiz(%L)::text', pg_temp.u('Q'));
begin
  perform pg_temp.refused(pg_temp.u('A1'), sq, 'a student can''t put the quiz in the gradebook', 'Only someone who can grade');
  perform pg_temp.refused(pg_temp.u('OD'), sq, 'nor another class''s instructor', 'Only someone who can grade');
  perform pg_temp.eq(pg_temp.val(pg_temp.u('T'), sq), '{"counts": "completion", "status": "needs_review", "students": 3}',
    'the TF puts it in, counted for completion, for review');
  perform pg_temp.eq(pg_temp.grade('s1'), 'needs_review - ci', 'A1: complete, waiting for review');
  perform pg_temp.eq(pg_temp.grade('s3'), 'needs_review - ci', 'A3 too');
  perform pg_temp.eq(pg_temp.val(pg_temp.u('O'), sq), '{"counts": "completion", "status": "scored", "students": 3}',
    'the instructor puts it in, released');
  perform pg_temp.eq(pg_temp.grade('s2'), 'scored - ci', 'A2: complete, released');
  perform pg_temp.refused(pg_temp.u('T'), sq, 'the TF can''t put it in again over released grades', 'Already released');
  perform pg_temp.eq((select (scored_at is not null)::text from quiz_settings where activity_id = pg_temp.u('Q')), 'true',
    'when it was put in is kept');
end $$;

update activities set completion = false where id = pg_temp.u('Q');
select pg_temp.ok(pg_temp.u('O'), format(
  'update check_in_results r set status = %L from check_ins ci
    where ci.id = r.check_in_id and ci.activity_id = %L and r.student_id = %L', 'excused', pg_temp.u('Q'), pg_temp.u('s3')),
  'the instructor excuses A3');
do $$
declare sq text := format('select score_quiz(%L)::text', pg_temp.u('Q'));
begin
  perform pg_temp.eq(pg_temp.val(pg_temp.u('O'), sq), '{"counts": "score", "status": "scored", "students": 2}',
    'counted for its score, the instructor puts it in again');
  perform pg_temp.eq(pg_temp.grade('s1'), 'scored 4 pts', 'A1: the best of 4 and 0');
  perform pg_temp.eq(pg_temp.grade('s2'), 'scored 3 pts', 'A2: the best of 3 and 1');
  perform pg_temp.eq(pg_temp.grade('s3'), 'excused - ci', 'A3, excused, is left alone');
  perform pg_temp.eq(pg_temp.submit('A1', jsonb_build_object(pg_temp.u('q1'), 'A')), '{"n": 3, "score": 3, "out_of": 7}',
    'A1 takes it again after it was put in');
  perform pg_temp.eq(pg_temp.grade('s1'), 'scored 4 pts', 'which doesn''t touch the released grade');
end $$;

-- The activity's points moving re-scores rubric-marked work (0014); it must
-- leave a quiz's scores alone.
update activities set points_total = 50 where id = pg_temp.u('Q');
select pg_temp.eq(pg_temp.grade('s1'), 'scored 4 pts', 'a quiz''s score isn''t recomputed from rubric deductions');
update activities set points_total = 7 where id = pg_temp.u('Q');

-- ------------------------------------------------------------- 12. run again
update buckets set on_for_new_classes = true where id = 'formative_checks';
update quiz_settings set show_answers = 'due', retakes = false where activity_id = pg_temp.u('Q');
\ir ../migrations/0074_formative_checks.sql
do $$
begin
  perform pg_temp.eq((select count(*)::text from buckets where id = 'formative_checks'), '1', 'the file run again: one bucket');
  perform pg_temp.eq((select on_for_new_classes::text || ' ' || activity_types::text from buckets where id = 'formative_checks'),
    'true {quiz}', 'a choice made since about new classes stands, and quizzes are still its kind');
  perform pg_temp.eq((select enabled::text from course_buckets
                       where course_id = pg_temp.u('C') and bucket_id = 'formative_checks'), 'true', 'no switch moved');
  perform pg_temp.eq((select show_answers || ' ' || retakes::text from quiz_settings where activity_id = pg_temp.u('Q')),
    'due false', 'the quiz''s settings stand');
  perform pg_temp.eq((select count(*)::text from quiz_attempts where activity_id = pg_temp.u('Q')), '6', 'every attempt stands');
  perform pg_temp.eq(pg_temp.attempt('s1', 1), 'NYYYY--- 4/7', 'marked as before');
  perform pg_temp.eq(pg_temp.grade('s1'), 'scored 4 pts', 'and the gradebook as before');
end $$;

-- ------------------------------------------------------------ privileges
do $$
declare f text;
begin
  foreach f in array array['submit_quiz(uuid,jsonb,jsonb)', 'quiz_answer_key(uuid)', 'score_quiz(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') then
      raise exception 'FAIL  someone signed out can call %', f;
    end if;
    if not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FAIL  people signed in can''t call %', f;
    end if;
  end loop;
  foreach f in array array['quiz_remark(uuid)', 'quiz_check_in(uuid)', 'quiz_total(uuid)', 'quiz_sync_total(uuid)',
                           'quiz_still_open(uuid,uuid)'] loop
    if has_function_privilege('authenticated', f, 'execute') then
      raise exception 'FAIL  people signed in can call %, which only the functions above use', f;
    end if;
  end loop;
  raise notice 'ok    signed out, nothing; signed in, hand in, read the key and score, and no more';
end $$;

-- ------------------------------------------------------- 13. deleting it
select pg_temp.ok(pg_temp.u('O'), format('delete from activities where id = %L', pg_temp.u('Q')),
  'the instructor deletes the quiz');
do $$
begin
  perform pg_temp.eq((select (select count(*) from quiz_settings where activity_id = pg_temp.u('Q'))
                           + (select count(*) from quiz_questions where activity_id = pg_temp.u('Q'))
                           + (select count(*) from quiz_keys where activity_id = pg_temp.u('Q'))
                           + (select count(*) from quiz_attempts where activity_id = pg_temp.u('Q'))
                           + (select count(*) from quiz_answers where activity_id = pg_temp.u('Q')))::text, '0',
    'and everything in it goes with it');
end $$;

rollback;
