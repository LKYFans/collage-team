-- AI for students: a tutor beside the student's work that helps them think
-- rather than answering for them, and keeps every question and answer, so
-- their instructor sees how they used it.
--
-- Run in Supabase → SQL Editor, after 0071. Safe to re-run.
--
-- What this adds (docs/buckets.md, "AI for students"):
--   - The bucket ai_for_students. It needs On-platform work (the tutor sits
--     beside the student's drafts), and it is off for every class until a
--     platform admin switches it on: no class changes when this runs.
--   - activities.student_ai: the instructor's switch for one assignment, on
--     unless they turn it off. It only matters where the bucket is on.
--   - student_ai_messages: each question a student asks and the tutor's
--     answer to it, tagged with the draft they were on. Kept, never changed
--     or deleted.
--   - ask_student_ai() and answer_student_ai(): the only way either is
--     written. /api/student-ai calls both with the student's own sign-in:
--     the question before the model is asked, the answer after.
--   - student_ai_summary(): each student's question count, read as the
--     caller (row-level security decides).
--   - The bucket guard from 0070: with the bucket off a student can't add to
--     the conversation. Staff and the student keep reading it.
--
-- Who reads it: the student their own; the class's instructor and TFs the
-- whole class's. Nobody else, platform admins included.
--
-- What it can't promise: the answer is written with the student's sign-in,
-- as everything else a student does is, so a student who calls the database
-- directly could add an answer of their own making to one of their own
-- questions (once: a question has one answer). They can't change or remove
-- anything already kept, or reach anyone else's.
--
-- supabase/tests/0072_ai_for_students.sql checks all of this.

-- ---------------------------------------------------------------- prereqs
do $$
begin
  if to_regprocedure('public.work_student_id(uuid)') is null
     or to_regclass('public.work_drafts') is null then
    raise exception 'Missing On-platform work -- run 0071 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------- the bucket
insert into buckets (id, requires, on_for_new_classes) values
  ('ai_for_students', '{on_platform_work}',      false)
on conflict (id) do nothing;

-- ---------------------------------------------- the switch per assignment
alter table activities add column if not exists student_ai boolean not null default true;

-- ------------------------------------------------------------------ table
create table if not exists student_ai_messages (
  id          uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activities(id) on delete cascade,
  student_id  uuid not null references students(id) on delete cascade,
  role        text not null check (role in ('student', 'tutor')),
  body        text not null check (char_length(btrim(body)) between 1 and 8000),
  -- A tutor's answer names the question it answers; a question names nothing.
  question_id uuid unique references student_ai_messages(id) on delete cascade,
  -- The draft the student was on when they asked; null before the first.
  draft_n     int check (draft_n >= 1),
  created_at  timestamptz not null default now(),
  constraint student_ai_messages_answer_check check ((role = 'tutor') = (question_id is not null))
);
create index if not exists student_ai_messages_by_student
  on student_ai_messages (activity_id, student_id, created_at);

alter table student_ai_messages enable row level security;

-- Reads only. The functions below write, and nothing changes or removes a
-- question or an answer.
drop policy if exists "student reads own ai messages" on student_ai_messages;
create policy "student reads own ai messages" on student_ai_messages
  for select to authenticated
  using (student_id in (select s.id from students s where s.user_id = auth.uid()));

drop policy if exists "staff read class ai messages" on student_ai_messages;
create policy "staff read class ai messages" on student_ai_messages
  for select to authenticated
  using (is_class_staff(activity_course(activity_id)));

-- ------------------------------------------------------- the bucket guard
-- As 0070 does for every bucket's tables. registry.test.ts reads this line.
drop trigger if exists trg_bucket_writes on student_ai_messages;
create trigger trg_bucket_writes before insert or update or delete on student_ai_messages
  for each row execute function guard_bucket_write('ai_for_students');

-- ----------------------------------------------------------------- writing

/**
 * Keep a student's question, and hand back what the tutor needs to answer
 * it: the assignment, the student's latest draft, and their last ten
 * questions that were answered, oldest first. Refused, with a sentence the
 * student can read, when the tutor isn't theirs to ask here.
 */
create or replace function ask_student_ai(aid uuid, question text) returns json
language plpgsql security definer set search_path = public as $$
declare
  sid uuid := work_student_id(aid);
  a   activities;
  q   text := btrim(question);
  last_n int;
  out_id uuid;
  out_at timestamptz;
begin
  if sid is null then
    raise exception 'That isn''t an assignment open to you.' using errcode = '42501';
  end if;
  select * into a from activities where id = aid;
  if not bucket_on(a.course_id, 'ai_for_students') then
    raise exception 'The AI tutor is switched off for this class.' using errcode = '42501';
  end if;
  if not a.student_ai then
    raise exception 'Your instructor has the AI tutor switched off for this assignment.' using errcode = '42501';
  end if;
  if q is null or q = '' then
    raise exception 'Write a question first.' using errcode = '22004';
  end if;
  if char_length(q) > 2000 then
    raise exception 'That question is too long. Keep it under 2,000 characters.' using errcode = '22001';
  end if;
  -- One at a time per student and assignment, so two tabs can't both slip
  -- under the day's limit.
  perform pg_advisory_xact_lock(hashtextextended('student_ai:' || aid || ':' || sid, 0));
  if (select count(*) from student_ai_messages m
       where m.activity_id = aid and m.student_id = sid and m.role = 'student'
         and m.created_at > now() - interval '1 day') >= 100 then
    raise exception 'That''s 100 questions to the tutor on this assignment in a day, the most it takes. Try again tomorrow.'
      using errcode = '54000';
  end if;
  last_n := (select max(d.n) from work_drafts d where d.activity_id = aid and d.student_id = sid);
  insert into student_ai_messages (activity_id, student_id, role, body, draft_n)
  values (aid, sid, 'student', q, last_n)
  returning id, created_at into out_id, out_at;

  return json_build_object(
    'id', out_id,
    'created_at', out_at,
    'draft_n', last_n,
    'title', a.title,
    'topic', a.topic,
    'brief', a.source_text,
    'draft', (select d.body from work_drafts d
               where d.activity_id = aid and d.student_id = sid and d.n = last_n),
    'history', coalesce((
      select json_agg(json_build_object('question', h.question, 'answer', h.answer) order by h.at)
        from (select q2.body as question, t.body as answer, q2.created_at as at
                from student_ai_messages q2
                join student_ai_messages t on t.question_id = q2.id
               where q2.activity_id = aid and q2.student_id = sid and q2.id <> out_id
               order by q2.created_at desc
               limit 10) h), '[]'::json));
end $$;
revoke all on function ask_student_ai(uuid, text) from public, anon;
grant execute on function ask_student_ai(uuid, text) to authenticated;

/**
 * Keep the tutor's answer to a question the caller asked in the last ten
 * minutes, on an assignment still open to them. One answer per question.
 */
create or replace function answer_student_ai(qid uuid, answer text) returns student_ai_messages
language plpgsql security definer set search_path = public as $$
declare
  q    student_ai_messages;
  out_ student_ai_messages;
begin
  select m.* into q from student_ai_messages m where m.id = qid and m.role = 'student';
  -- The caller's student row on an assignment still open to them, and the
  -- question's: the same row, or it isn't theirs to answer.
  if q.id is null or work_student_id(q.activity_id) is distinct from q.student_id then
    raise exception 'That isn''t a question of yours on an assignment open to you.' using errcode = '42501';
  end if;
  if q.created_at < now() - interval '10 minutes' then
    raise exception 'That question was asked too long ago to answer now.' using errcode = '22023';
  end if;
  if exists (select 1 from student_ai_messages m where m.question_id = qid) then
    raise exception 'That question already has its answer.' using errcode = '23505';
  end if;
  if answer is null or btrim(answer) = '' then
    raise exception 'An answer needs its text.' using errcode = '22004';
  end if;
  insert into student_ai_messages (activity_id, student_id, role, body, question_id, draft_n)
  values (q.activity_id, q.student_id, 'tutor', left(btrim(answer), 8000), qid, q.draft_n)
  returning * into out_;
  return out_;
end $$;
revoke all on function answer_student_ai(uuid, text) from public, anon;
grant execute on function answer_student_ai(uuid, text) to authenticated;

-- ----------------------------------------------------------------- reading

/** Per student on an assignment: how many questions, and when the last was. */
create or replace function student_ai_summary(aid uuid)
returns table (student_id uuid, questions int, last_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select m.student_id, count(*)::int, max(m.created_at)
    from student_ai_messages m
   where m.activity_id = aid and m.role = 'student'
   group by m.student_id;
$$;
revoke all on function student_ai_summary(uuid) from public, anon;
grant execute on function student_ai_summary(uuid) to authenticated;
