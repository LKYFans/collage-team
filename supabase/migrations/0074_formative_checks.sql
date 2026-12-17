-- Formative checks: short quizzes, like a Google Form, that mark themselves
-- and show students what they got right.
--
-- Run in Supabase → SQL Editor, after 0073. Safe to re-run.
--
-- What this adds (docs/buckets.md, "Formative checks"):
--   - The bucket formative_checks, and with it a new kind of activity,
--     'quiz'. It needs nothing, and it is off for every class until a
--     platform admin switches it on: no class changes when this runs.
--   - quiz_settings: per quiz, when students see the right answers and
--     whether they may take it again. Whether it counts for completion or
--     for its score is the activity's own completion switch (0019).
--   - quiz_questions: what students see. Seven kinds: multiple choice,
--     checkboxes, a number, a math expression, short answer, paragraph, and
--     a 1–5 scale.
--   - quiz_keys: the right answers and explanations. Never read by a student
--     directly; quiz_answer_key() hands them over once the quiz says so.
--   - quiz_attempts and quiz_answers: each time a student hands the quiz in,
--     and what they answered, marked. Kept. Nothing changes them except
--     re-marking when the instructor corrects a key or a question's points.
--   - submit_quiz(): the only way a student hands one in. It marks the
--     answers there and then, and shows the quiz as turned in in the
--     gradebook.
--   - score_quiz(): staff put the quiz in the gradebook: complete, or each
--     student's best score, as the quiz counts. Released if they may
--     release grades (0055), sent for review otherwise.
--   - The bucket guard from 0070 on all five tables: with the bucket off a
--     student can't hand a quiz in. Everyone keeps reading what's there.
--
-- Marking. Multiple choice, checkboxes and numbers exactly as live questions
-- mark them (0047, 0056). A math expression by its print, as team mode does
-- (0049): the student's browser sends the print of what they typed, the
-- instructor's the prints of the accepted forms, and live_prints_match
-- compares them. A short answer is right when it is one of the accepted
-- answers, ignoring case and spacing. Paragraphs, scales, and any question
-- without a key aren't marked: they are worth nothing, and the instructor
-- reads them. A blank answer to a marked question is wrong.
--
-- Once a student has handed it in, questions can't be added, removed or
-- turned into another kind, and multiple-choice options can't be added or
-- removed: their answers refer to them. Wording, points and keys can still
-- change, and changing points or a key re-marks everyone.
--
-- Who reads what: a student their own attempts and answers, and the
-- questions of a quiz open to them; the class's instructor and TFs all of
-- it. Only the instructor writes questions, keys and settings. Nobody else,
-- platform admins included.
--
-- supabase/tests/0074_formative_checks.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
declare missing text;
begin
  select string_agg(want.fn, ', ' order by want.fn)
    into missing
    from (values
      ('guard_bucket_write()'),
      ('activity_bucket(uuid)'),
      ('owns_activity(uuid)'),
      ('staff_of_activity(uuid)'),
      ('activity_course(uuid)'),
      ('activity_open(timestamp with time zone)'),
      ('my_course_ids()'),
      ('can_grade_course(uuid)'),
      ('can_release_check_in(uuid)'),
      ('course_rule_on(uuid,text)'),
      ('live_prints_match(jsonb,jsonb)'),
      ('recompute_result_score(uuid)')
    ) as want(fn)
   where to_regprocedure('public.' || want.fn) is null;

  if missing is not null then
    raise exception 'Missing helper functions (%) -- run every migration through 0073 before this file.', missing;
  end if;
end $$;

-- ------------------------------------------------------------- the bucket
insert into buckets (id, requires, on_for_new_classes) values
  ('formative_checks', '{}',                     false)
on conflict (id) do nothing;

-- Quizzes are its kind of activity (0070's activity_bucket reads this).
update buckets set activity_types = '{quiz}' where id = 'formative_checks';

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
  check (type in ('assignment', 'challenge', 'combo', 'skills', 'amplify', 'live', 'teameval', 'quiz'));

-- ------------------------------------------------------------------ tables
create table if not exists quiz_settings (
  activity_id  uuid primary key references activities(id) on delete cascade,
  -- When a student sees the right answers and the explanations: 'submit' as
  -- soon as they hand it in, 'due' once the due date has passed (straight
  -- away when there is none). Whether each of their answers was right they
  -- see as soon as they hand it in, either way.
  show_answers text not null default 'submit' check (show_answers in ('submit', 'due')),
  -- May a student take it again? Every go is kept, and the best one counts.
  retakes      boolean not null default true,
  -- When score_quiz last put it in the gradebook.
  scored_at    timestamptz
);

create table if not exists quiz_questions (
  id          uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  position    int  not null default 0,
  kind        text not null
              check (kind in ('mc', 'multi', 'number', 'expression', 'short', 'paragraph', 'scale')),
  prompt      text not null default '' check (char_length(prompt) <= 4000),
  -- Multiple choice and checkboxes: the options, A first. A scale: the words
  -- at its two ends, 1 then 5. Nothing for the other kinds.
  options     text[] not null default '{}'
              check (cardinality(options) <= 8 and char_length(array_to_string(options, '')) <= 4000),
  -- What a right answer earns.
  points      numeric not null default 1 check (points >= 0 and points <= 1000),
  -- A number question: shown beside the box ("m/s"). Not secret.
  unit        text check (unit is null or char_length(unit) <= 40),
  -- A picture for the question: an object in activity-files under
  -- <activity_id>/ (as live questions' figures, 0047), never a URL.
  figure_path text check (figure_path is null or char_length(figure_path) <= 300),
  created_at  timestamptz not null default now(),
  unique (id, activity_id)
);
create index if not exists quiz_questions_activity_idx on quiz_questions (activity_id, position);

create table if not exists quiz_keys (
  question_id uuid primary key,
  activity_id uuid not null,
  -- Multiple choice and checkboxes: the right options, 0 for A.
  correct     int[] not null default '{}' check (correct <@ '{0,1,2,3,4,5,6,7}'::int[]),
  -- A number: the answer, and how far off it may be and still be right.
  answer      numeric,
  tolerance   numeric check (tolerance is null or tolerance >= 0),
  -- A short answer: the answers that count. An expression: the forms that
  -- count, as the instructor typed them.
  accept      text[] not null default '{}'
              check (cardinality(accept) <= 20 and char_length(array_to_string(accept, '')) <= 4000),
  -- An expression: each accepted form's print (src/live/answers.ts).
  prints      jsonb not null default '[]'::jsonb check (jsonb_typeof(prints) = 'array'),
  -- Shown to the student beside the right answer.
  explanation text not null default '' check (char_length(explanation) <= 4000),
  foreign key (question_id, activity_id) references quiz_questions (id, activity_id) on delete cascade
);

create table if not exists quiz_attempts (
  id           uuid primary key default gen_random_uuid(),
  activity_id  uuid not null references activities(id) on delete cascade,
  student_id   uuid not null references students(id) on delete cascade,
  n            int  not null check (n >= 1),
  score        numeric not null default 0,
  -- What the marked questions were worth when it was marked.
  out_of       numeric not null default 0,
  submitted_at timestamptz not null default now(),
  unique (activity_id, student_id, n),
  unique (id, activity_id)
);

create table if not exists quiz_answers (
  attempt_id  uuid not null,
  activity_id uuid not null,
  question_id uuid not null,
  answer      text not null default '' check (char_length(answer) <= 10000),
  -- An expression: the print the student's browser worked out for it.
  print       jsonb,
  -- Null: not marked (a paragraph, a scale, a question with no key).
  correct     boolean,
  points      numeric not null default 0,
  primary key (attempt_id, question_id),
  foreign key (attempt_id, activity_id) references quiz_attempts (id, activity_id) on delete cascade,
  -- A question students have answered can't be deleted on its own (the guard
  -- below); this cascade is deleting the whole quiz.
  foreign key (question_id, activity_id) references quiz_questions (id, activity_id) on delete cascade
);
create index if not exists quiz_answers_question_idx on quiz_answers (question_id);

-- ---------------------------------------------------------------- helpers
-- Definer with a fixed search_path, like 0058's: an invoker read through
-- students inside a policy is how 0044's recursion happened.

/** The caller's student row in this quiz's class, if they have one. */
create or replace function quiz_my_student(aid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select s.id
    from students s
    join activities a on a.course_id = s.course_id
   where a.id = aid and s.user_id = auth.uid()
   limit 1;
$$;

/** May the caller read this quiz as a student: in its class, and it is open. */
create or replace function quiz_student_reads(aid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from activities a
     where a.id = aid
       and a.type = 'quiz'
       and a.course_id in (select my_course_ids())
       and activity_open(a.opens_at));
$$;

/** Whose attempt this is. */
create or replace function quiz_attempt_student(tid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select t.student_id from quiz_attempts t where t.id = tid;
$$;

/** When the quiz is due, if it is. */
create or replace function quiz_due(aid uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select coalesce(a.due_at, a.individual_due_at) from activities a where a.id = aid;
$$;

/**
 * May this student still hand it in? As hand_in_open (0068) has it for any
 * hand-in: until the due date where the class closes hand-ins then, or
 * whenever their instructor has reopened it for them.
 */
create or replace function quiz_still_open(aid uuid, sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select not course_rule_on(a.course_id, 'common.handins_close')
        or coalesce(a.due_at, a.individual_due_at) is null
        or now() <= coalesce(a.due_at, a.individual_due_at)
        or exists (select 1 from hand_in_reopens o where o.activity_id = a.id and o.student_id = sid)
      from activities a
     where a.id = aid), false);
$$;

/** A short answer as it is compared: lower case, spaces tidied. */
create or replace function quiz_tidy(t text) returns text
language sql immutable set search_path = public as $$
  select lower(regexp_replace(btrim(coalesce(t, '')), '\s+', ' ', 'g'));
$$;

/**
 * Is this answer right? Null when the question isn't marked: a paragraph, a
 * scale, or no key yet. A blank answer to a marked question is wrong.
 */
create or replace function quiz_mark(kind text, k quiz_keys, ans text, prt jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare
  a text := btrim(coalesce(ans, ''));
  p jsonb;
begin
  if k.question_id is null then
    return null;
  end if;

  if kind = 'mc' then
    if cardinality(k.correct) = 0 then return null; end if;
    return a <> '' and upper(a) in (select chr(65 + c) from unnest(k.correct) c);
  end if;

  if kind = 'multi' then
    -- All or nothing: the set ticked has to be the key's, as 0056 has it.
    if cardinality(k.correct) = 0 then return null; end if;
    return upper(a) = (select string_agg(chr(65 + c), '' order by c)
                         from (select distinct c from unnest(k.correct) c) x);
  end if;

  if kind = 'number' then
    if k.answer is null then return null; end if;
    -- As 0047: an exponent bounded so the cast can't overflow, and anything
    -- that still fails to cast is wrong rather than an error.
    if a !~ '^[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]{1,3})?$' then
      return false;
    end if;
    begin
      return abs(a::numeric - k.answer) <= coalesce(k.tolerance, 0);
    exception when others then
      return false;
    end;
  end if;

  if kind = 'expression' then
    if jsonb_array_length(k.prints) = 0 then return null; end if;
    if a = '' or prt is null then return false; end if;
    for p in select value from jsonb_array_elements(k.prints) loop
      if live_prints_match(p, prt) then return true; end if;
    end loop;
    return false;
  end if;

  if kind = 'short' then
    if cardinality(k.accept) = 0 then return null; end if;
    return a <> '' and quiz_tidy(a) in (select quiz_tidy(x) from unnest(k.accept) x);
  end if;

  return null;
end $$;

/** What the quiz is out of: the points of the questions that are marked. */
create or replace function quiz_total(aid uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(q.points), 0)
    from quiz_questions q
    left join quiz_keys k on k.question_id = q.id
   where q.activity_id = aid
     and quiz_mark(q.kind, k, '', null) is not null;
$$;

/** The quiz's gradebook column (one, for each student), made if it isn't there. */
create or replace function quiz_check_in(aid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  ciid  uuid;
  total numeric := quiz_total(aid);
begin
  select id into ciid from check_ins
   where activity_id = aid and kind = 'individual'
   order by position, created_at
   limit 1;
  if ciid is null then
    -- As the app's ensureCheckIn makes one.
    insert into check_ins (activity_id, label, kind, scale, max_points, posted, position)
    select aid, 'Individual', 'individual', case when total > 0 then 'points' else 'ci' end, total, a.posted, 0
      from activities a where a.id = aid
    returning id into ciid;
  end if;
  return ciid;
end $$;

/** Mark every answer to this question again, and the totals of their attempts. */
create or replace function quiz_remark(qid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  q quiz_questions;
  k quiz_keys;
begin
  select * into q from quiz_questions where id = qid;
  if q.id is null or not exists (select 1 from quiz_answers x where x.question_id = qid) then
    return;
  end if;
  select * into k from quiz_keys where question_id = qid;

  update quiz_answers x
     set correct = m.c,
         points  = case when m.c then q.points else 0 end
    from (select y.attempt_id, quiz_mark(q.kind, k, y.answer, y.print) as c
            from quiz_answers y where y.question_id = qid) m
   where x.question_id = qid and x.attempt_id = m.attempt_id
     and (x.correct is distinct from m.c
          or x.points is distinct from case when m.c then q.points else 0 end);

  update quiz_attempts t
     set score = s.score, out_of = s.out_of
    from (select x.attempt_id,
                 coalesce(sum(x.points), 0) as score,
                 coalesce(sum(qq.points) filter (where x.correct is not null), 0) as out_of
            from quiz_answers x
            join quiz_questions qq on qq.id = x.question_id
           where x.attempt_id in (select y.attempt_id from quiz_answers y where y.question_id = qid)
           group by x.attempt_id) s
   where t.id = s.attempt_id
     and (t.score is distinct from s.score or t.out_of is distinct from s.out_of);
end $$;

grant execute on function quiz_my_student(uuid), quiz_student_reads(uuid), quiz_attempt_student(uuid) to authenticated;

-- ------------------------------------------------- a quiz has its settings
create or replace function ensure_quiz_settings() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'quiz' then
    insert into quiz_settings (activity_id) values (new.id) on conflict do nothing;
  end if;
  return null;
end $$;

drop trigger if exists trg_ensure_quiz_settings on activities;
create trigger trg_ensure_quiz_settings
  after insert or update of type on activities
  for each row execute function ensure_quiz_settings();

insert into quiz_settings (activity_id)
select id from activities where type = 'quiz'
on conflict do nothing;

-- Turning a quiz into something else would strand what students answered.
create or replace function guard_quiz_type() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.type = 'quiz' and new.type is distinct from 'quiz'
     and exists (select 1 from quiz_attempts t where t.activity_id = old.id) then
    raise exception 'Students have taken this quiz, so it has to stay a quiz' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_quiz_type on activities;
create trigger trg_guard_quiz_type
  before update of type on activities
  for each row execute function guard_quiz_type();

-- ---------------------------------------------------------- the questions
-- Once anyone has handed it in, its questions stay the questions they
-- answered: none added or removed, none turned into another kind, no option
-- added or removed (an answer is a letter). Wording, order, points and keys
-- may still change.
create or replace function guard_quiz_shape() returns trigger
language plpgsql security definer set search_path = public as $$
declare aid uuid := coalesce(new.activity_id, old.activity_id);
begin
  -- Deleting the quiz (or the class) takes these with it: a cascade.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  if not exists (select 1 from quiz_attempts t where t.activity_id = aid) then
    return coalesce(new, old);
  end if;
  -- A scale's options are only the words at its two ends: no answer refers to them.
  if tg_op = 'UPDATE' and new.activity_id = old.activity_id and new.kind = old.kind
     and (new.kind = 'scale' or cardinality(new.options) = cardinality(old.options)) then
    return new;
  end if;
  raise exception 'Students have taken this quiz, so questions and options can''t be added, removed or changed to another kind now. You can still change their wording, points and answers.'
    using errcode = '42501';
end $$;

drop trigger if exists trg_guard_quiz_shape on quiz_questions;
create trigger trg_guard_quiz_shape
  before insert or update or delete on quiz_questions
  for each row execute function guard_quiz_shape();

/** Keep what the quiz is out of on the activity and its gradebook column. */
create or replace function quiz_sync_total(aid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare total numeric := quiz_total(aid);
begin
  update activities set points_total = total
   where id = aid and points_total is distinct from total;
  update check_ins
     set max_points = total,
         scale = case when total > 0 then 'points' else 'ci' end
   where activity_id = aid and kind = 'individual'
     and (max_points is distinct from total
          or scale is distinct from case when total > 0 then 'points' else 'ci' end);
end $$;

-- A key or a question's points changed: mark again, and keep what the quiz
-- is out of in step on the activity and its gradebook column. Only the
-- instructor writes these (policies below), and the instructor may edit both.
create or replace function quiz_after_question() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  aid uuid := coalesce(new.activity_id, old.activity_id);
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  if tg_op = 'UPDATE' and new.points is distinct from old.points then
    perform quiz_remark(new.id);
  end if;
  perform quiz_sync_total(aid);
  return null;
end $$;

create or replace function quiz_after_key() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  aid uuid := coalesce(new.activity_id, old.activity_id);
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  perform quiz_remark(coalesce(new.question_id, old.question_id));
  perform quiz_sync_total(aid);
  return null;
end $$;

drop trigger if exists trg_quiz_after_question on quiz_questions;
create trigger trg_quiz_after_question
  after insert or update or delete on quiz_questions
  for each row execute function quiz_after_question();

drop trigger if exists trg_quiz_after_key on quiz_keys;
create trigger trg_quiz_after_key
  after insert or update or delete on quiz_keys
  for each row execute function quiz_after_key();

-- ------------------------------------------------- quiz scores stay put
-- recompute_result_score as 0058 left it, with quizzes beside live questions
-- and team evaluations in the early return: score_quiz writes these results,
-- and there are no rubric deductions to take from them. Without this, the
-- activity's points_total moving (above) would rewrite every quiz score to
-- full marks.
create or replace function recompute_result_score(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  total numeric;
  taken numeric;
begin
  if exists (
    select 1 from check_in_results r
      join check_ins ci on ci.id = r.check_in_id
      join activities a on a.id = ci.activity_id
     where r.id = rid and a.type in ('live', 'teameval', 'quiz'))
  then
    return;
  end if;

  select a.points_total
    into total
    from check_in_results r
    join check_ins ci on ci.id = r.check_in_id
    join activities a on a.id = ci.activity_id
   where r.id = rid;

  if total is null then
    return;
  end if;

  select coalesce(sum(ri.deduction), 0)
    into taken
    from submission_marks m
    join rubric_items ri on ri.id = m.rubric_item_id
   where m.result_id = rid;

  update check_in_results
     set score = greatest(total - taken, 0),
         updated_at = now()
   where id = rid;
end $$;

-- ------------------------------------------------------------------- RLS
alter table quiz_settings  enable row level security;
alter table quiz_questions enable row level security;
alter table quiz_keys      enable row level security;
alter table quiz_attempts  enable row level security;
alter table quiz_answers   enable row level security;

revoke all on quiz_settings, quiz_questions, quiz_keys, quiz_attempts, quiz_answers from anon, authenticated;
grant select on quiz_settings, quiz_questions, quiz_keys, quiz_attempts, quiz_answers to authenticated;
grant update (show_answers, retakes) on quiz_settings to authenticated;
grant insert, update, delete on quiz_questions, quiz_keys to authenticated;
-- quiz_attempts and quiz_answers: no writes from a client at all.
-- submit_quiz is the only way in.

drop policy if exists "read quiz_settings" on quiz_settings;
create policy "read quiz_settings" on quiz_settings
  for select to authenticated
  using (staff_of_activity(activity_id) or quiz_student_reads(activity_id));

drop policy if exists "owner sets quiz_settings" on quiz_settings;
create policy "owner sets quiz_settings" on quiz_settings
  for update to authenticated
  using (owns_activity(activity_id))
  with check (owns_activity(activity_id));

drop policy if exists "read quiz_questions" on quiz_questions;
create policy "read quiz_questions" on quiz_questions
  for select to authenticated
  using (staff_of_activity(activity_id) or quiz_student_reads(activity_id));

drop policy if exists "owner writes quiz_questions" on quiz_questions;
create policy "owner writes quiz_questions" on quiz_questions
  for all to authenticated
  using (owns_activity(activity_id))
  with check (owns_activity(activity_id));

-- The keys: staff only. A student gets them from quiz_answer_key().
drop policy if exists "staff read quiz_keys" on quiz_keys;
create policy "staff read quiz_keys" on quiz_keys
  for select to authenticated
  using (staff_of_activity(activity_id));

drop policy if exists "owner writes quiz_keys" on quiz_keys;
create policy "owner writes quiz_keys" on quiz_keys
  for all to authenticated
  using (owns_activity(activity_id))
  with check (owns_activity(activity_id));

drop policy if exists "read quiz_attempts" on quiz_attempts;
create policy "read quiz_attempts" on quiz_attempts
  for select to authenticated
  using (staff_of_activity(activity_id) or student_id = quiz_my_student(activity_id));

drop policy if exists "read quiz_answers" on quiz_answers;
create policy "read quiz_answers" on quiz_answers
  for select to authenticated
  using (staff_of_activity(activity_id)
         or quiz_attempt_student(attempt_id) = quiz_my_student(activity_id));

-- ------------------------------------------------------- the bucket guard
-- As 0070 does for every bucket's tables. registry.test.ts reads these lines.
drop trigger if exists trg_bucket_writes on quiz_settings;
create trigger trg_bucket_writes before insert or update or delete on quiz_settings
  for each row execute function guard_bucket_write('formative_checks');

drop trigger if exists trg_bucket_writes on quiz_questions;
create trigger trg_bucket_writes before insert or update or delete on quiz_questions
  for each row execute function guard_bucket_write('formative_checks');

drop trigger if exists trg_bucket_writes on quiz_keys;
create trigger trg_bucket_writes before insert or update or delete on quiz_keys
  for each row execute function guard_bucket_write('formative_checks');

drop trigger if exists trg_bucket_writes on quiz_attempts;
create trigger trg_bucket_writes before insert or update or delete on quiz_attempts
  for each row execute function guard_bucket_write('formative_checks');

drop trigger if exists trg_bucket_writes on quiz_answers;
create trigger trg_bucket_writes before insert or update or delete on quiz_answers
  for each row execute function guard_bucket_write('formative_checks');

-- --------------------------------------------------------------- students
/**
 * Hand the quiz in: `answers` is the answer to each question by its id,
 * `prints` the print of each expression answer (src/live/answers.ts,
 * answerPrint). A question left out is left blank. Returns the attempt's
 * number, score and what it was out of.
 */
create or replace function submit_quiz(aid uuid, answers jsonb, prints jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  sid   uuid;
  again boolean;
  num   int;
  att   uuid;
  ciid  uuid;
  sc    numeric;
  oo    numeric;
begin
  select s.id into sid
    from activities a
    join students s on s.course_id = a.course_id and s.user_id = auth.uid()
   where a.id = aid and a.type = 'quiz' and activity_open(a.opens_at)
   limit 1;
  if sid is null then
    raise exception 'That isn''t a quiz open to you.' using errcode = '42501';
  end if;
  if not quiz_still_open(aid, sid) then
    raise exception 'This quiz closed at its due date. Ask your instructor to reopen it.' using errcode = '42501';
  end if;
  if jsonb_typeof(submit_quiz.answers) is distinct from 'object' or jsonb_typeof(submit_quiz.prints) is distinct from 'object' then
    raise exception 'The answers come as one set, by question.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(submit_quiz.answers) x
              where not exists (select 1 from quiz_questions q where q.activity_id = aid and q.id::text = x))
     or exists (select 1 from jsonb_object_keys(submit_quiz.prints) x
              where not exists (select 1 from quiz_questions q where q.activity_id = aid and q.id::text = x)) then
    raise exception 'That answers a question this quiz doesn''t have.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(submit_quiz.answers) e
              where jsonb_typeof(e.value) <> 'string' or char_length(e.value #>> '{}') > 10000)
     or exists (select 1 from jsonb_each(submit_quiz.prints) e where jsonb_typeof(e.value) <> 'object')
     or pg_column_size(submit_quiz.prints) > 200000 then
    raise exception 'Each answer is text of at most 10,000 characters.' using errcode = '22023';
  end if;
  if not exists (select 1 from quiz_questions q where q.activity_id = aid) then
    raise exception 'This quiz has no questions yet.' using errcode = '22023';
  end if;

  -- One at a time per student and quiz: two tabs handing in at once would
  -- otherwise both take the same number.
  perform pg_advisory_xact_lock(hashtextextended('quiz_attempts:' || aid || ':' || sid, 0));
  select coalesce(max(t.n), 0) + 1 into num from quiz_attempts t where t.activity_id = aid and t.student_id = sid;
  select coalesce(st.retakes, true) into again from quiz_settings st where st.activity_id = aid;
  if num > 1 and not coalesce(again, true) then
    raise exception 'You''ve handed this quiz in already, and it can only be taken once.' using errcode = '42501';
  end if;

  insert into quiz_attempts (activity_id, student_id, n) values (aid, sid, num) returning id into att;

  insert into quiz_answers (attempt_id, activity_id, question_id, answer, print, correct, points)
  select att, aid, q.id, m.ans, m.prt, m.c, case when m.c then q.points else 0 end
    from quiz_questions q
    left join quiz_keys k on k.question_id = q.id
    cross join lateral (
      select coalesce(submit_quiz.answers ->> q.id::text, '') as ans,
             case when q.kind = 'expression' then submit_quiz.prints -> q.id::text end as prt
    ) a0
    cross join lateral (select a0.ans, a0.prt, quiz_mark(q.kind, k, a0.ans, a0.prt) as c) m
   where q.activity_id = aid;

  select coalesce(sum(x.points), 0), coalesce(sum(q.points) filter (where x.correct is not null), 0)
    into sc, oo
    from quiz_answers x join quiz_questions q on q.id = x.question_id
   where x.attempt_id = att;
  update quiz_attempts set score = sc, out_of = oo where id = att;

  -- The gradebook: turned in, until staff put the quiz in it (score_quiz).
  -- A student may say they've handed something in (0025), and no more.
  ciid := quiz_check_in(aid);
  insert into check_in_results (check_in_id, subject_type, student_id, status)
  values (ciid, 'student', sid, 'submitted')
  on conflict (check_in_id, student_id) where subject_type = 'student'
  do update set status = 'submitted', updated_at = now()
   where check_in_results.status in ('none', 'draft');

  return jsonb_build_object('n', num, 'score', sc, 'out_of', oo);
end $$;

/**
 * The right answers and explanations, for the caller. Staff always get them.
 * A student gets them once they've handed the quiz in and the quiz shows
 * answers then: straight away, or after the due date. Nothing otherwise.
 */
create or replace function quiz_answer_key(aid uuid)
returns table (question_id uuid, correct int[], answer numeric, tolerance numeric, accept text[], explanation text)
language sql stable security definer set search_path = public as $$
  select k.question_id, k.correct, k.answer, k.tolerance, k.accept, k.explanation
    from quiz_keys k
    join quiz_questions q on q.id = k.question_id
   where k.activity_id = aid
     and (staff_of_activity(aid)
          or (quiz_student_reads(aid)
              and exists (select 1 from quiz_attempts t
                           where t.activity_id = aid and t.student_id = quiz_my_student(aid))
              and (coalesce((select st.show_answers from quiz_settings st where st.activity_id = aid), 'submit') = 'submit'
                   or quiz_due(aid) is null
                   or now() > quiz_due(aid))))
   order by q.position, q.created_at, q.id;
$$;

-- ------------------------------------------------------------------ staff
/**
 * Put the quiz in the gradebook: for every student who has handed it in,
 * complete, or their best score, as the activity counts (its completion
 * switch). Students who haven't are left as they are. Released if the
 * caller may release (0055), sent for review otherwise; excused rows are
 * never touched, and someone who can't release never rewrites a released
 * grade. Safe to run again.
 */
create or replace function score_quiz(aid uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  comp       boolean;
  ciid       uuid;
  releases   boolean;
  new_status text;
  n          int;
begin
  select coalesce(a.completion, true) into comp from activities a where a.id = aid and a.type = 'quiz';
  if comp is null then
    raise exception 'That isn''t a quiz' using errcode = '22023';
  end if;
  if not can_grade_course(activity_course(aid)) then
    raise exception 'Only someone who can grade this class can put a quiz in the gradebook' using errcode = '42501';
  end if;

  ciid := quiz_check_in(aid);
  releases := can_release_check_in(ciid);
  new_status := case when releases then 'scored' else 'needs_review' end;
  if not releases and exists (
    select 1 from check_in_results r where r.check_in_id = ciid and r.status = 'scored') then
    raise exception 'Already released. Only someone who can release grades can put it in again' using errcode = '42501';
  end if;

  with best as (
    select t.student_id, max(t.score) as score, min(t.submitted_at) as first_at
      from quiz_attempts t
     where t.activity_id = aid
     group by t.student_id
  ), written as (
    insert into check_in_results (check_in_id, subject_type, student_id, status, score, is_ci, ci_met, submitted_at)
    select ciid, 'student', b.student_id, new_status,
           case when comp then null else b.score end, comp, true, b.first_at
      from best b
    on conflict (check_in_id, student_id) where subject_type = 'student'
    do update set
      score = excluded.score,
      is_ci = excluded.is_ci,
      ci_met = excluded.ci_met,
      submitted_at = coalesce(check_in_results.submitted_at, excluded.submitted_at),
      status = case when check_in_results.status = 'scored' then 'scored' else excluded.status end,
      updated_at = now()
    where check_in_results.status <> 'excused'
      and (check_in_results.status <> 'scored' or releases)
    returning 1
  )
  select count(*) into n from written;

  update quiz_settings set scored_at = now() where activity_id = aid;

  return jsonb_build_object('students', n, 'status', new_status,
                            'counts', case when comp then 'completion' else 'score' end);
end $$;

-- Who may call what. Revoked from all three (Supabase grants new functions to
-- anon and authenticated by name), then given back where needed.
revoke all on function
  quiz_due(uuid), quiz_still_open(uuid, uuid),
  quiz_total(uuid), quiz_check_in(uuid), quiz_remark(uuid),
  ensure_quiz_settings(), guard_quiz_type(), guard_quiz_shape(),
  quiz_sync_total(uuid), quiz_after_question(), quiz_after_key()
  from public, anon, authenticated;
-- The three the read policies call.
revoke all on function quiz_my_student(uuid), quiz_student_reads(uuid), quiz_attempt_student(uuid) from public, anon;
revoke all on function submit_quiz(uuid, jsonb, jsonb), quiz_answer_key(uuid), score_quiz(uuid)
  from public, anon;
grant execute on function submit_quiz(uuid, jsonb, jsonb), quiz_answer_key(uuid), score_quiz(uuid)
  to authenticated;
