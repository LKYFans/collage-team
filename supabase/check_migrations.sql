-- Which migrations are actually applied to THIS database?
--
-- Paste into Supabase → SQL Editor and run. Read-only: it writes nothing and
-- locks nothing, so it is safe against a live course.
--
-- Every row should say "applied". Anything else names the file to run.
--
-- Checks the thing the migration DID, not a version number — there is no
-- migration table here, and a file that was pasted but errored halfway would
-- leave a version row lying about what happened.

select '0014 activity questions' as migration,
       case when to_regclass('public.activity_questions') is not null
            then 'applied'
            else 'NOT APPLIED — run 0014_activity_questions.sql' end as status
union all
select '0015 submission PDFs',
       case when to_regclass('public.submission_files') is not null
             and exists (select 1 from storage.buckets where id = 'submissions')
            then 'applied'
            else 'NOT APPLIED — run 0015_submission_pdfs.sql' end
union all
select '0016 tutorial check-ins',
       case when to_regclass('public.tutorial_marks') is not null
             and to_regclass('public.tutorial_absences') is not null
            then 'applied'
            else 'NOT APPLIED — run 0016_tutorial_check_ins.sql' end
union all
select '0017 team resources',
       case when to_regclass('public.team_resources') is not null
             and exists (select 1 from storage.buckets where id = 'resources')
            then 'applied'
            else 'NOT APPLIED — run 0017_team_resources.sql' end
union all
select '0018 purge permissions',
       case when exists (
              select 1
                from pg_proc p
                join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public'
                 and p.proname = 'can_remove_team_resource')
            then 'applied'
            else 'NOT APPLIED — run 0018_purge_on_delete.sql' end
union all
select '0019 activity completion',
       case when exists (
              select 1
                from information_schema.columns
               where table_schema = 'public'
                 and table_name = 'activities'
                 and column_name = 'completion')
            then 'applied'
            else 'NOT APPLIED — run 0019_activity_completion.sql' end
union all
-- The one that matters most, and the only one you cannot see by looking at the
-- app: until it is in, deleting an activity a team set is filed under takes the
-- course's teams and every team result on every other activity with it.
--
-- confdeltype is the FK's ON DELETE rule: 'c' = CASCADE (the bug), 'n' = SET
-- NULL (fixed).
select '0021 keep a take in resources',
       case when exists (
              select 1
                from information_schema.columns
               where table_schema = 'public'
                 and table_name = 'recordings'
                 and column_name = 'in_resources')
            then 'applied'
            else 'NOT APPLIED — run 0021_recordings_in_resources.sql' end
union all
select '0022 photos up to 100MB',
       case when (select file_size_limit from storage.buckets where id = 'resources')
                 >= 104857600
            then 'applied'
            else 'NOT APPLIED — run 0022_bigger_photos.sql' end
union all
-- Counts rather than a boolean: 0023 backfills one row per existing Amplify, so
-- "how many are still missing theirs" is the only answer that means anything. A
-- course with no Amplify activities correctly reads 0 and says applied.
select '0023 amplify has an individual half',
       case when (select count(*)
                    from activities a
                   where a.type = 'amplify'
                     and not exists (select 1 from check_ins c
                                      where c.activity_id = a.id
                                        and c.kind = 'individual')) = 0
            then 'applied'
            else (select count(*)::text
                    from activities a
                   where a.type = 'amplify'
                     and not exists (select 1 from check_ins c
                                      where c.activity_id = a.id
                                        and c.kind = 'individual'))
                 || ' Amplify activities still have no individual check-in — run 0023' end
union all
select '0020 team sets survive activity delete',
       coalesce(
         (select case confdeltype
                   when 'n' then 'applied'
                   when 'c' then 'NOT APPLIED — deleting an activity still wipes the course''s teams. Run 0020.'
                   -- confdeltype is Postgres's internal "char" type, not text.
                   -- Concatenating it without a cast leaves || with no unique
                   -- candidate operator and the whole query fails to plan.
                   else 'unexpected ON DELETE rule: ' || confdeltype::text
                 end
            from pg_constraint
           where conrelid = 'public.team_sets'::regclass
             and contype = 'f'
             and conname = 'team_sets_activity_id_fkey'),
         'NOT FOUND — no FK by that name; check 0020 ran cleanly')
union all
select '0024 a mark can say not complete',
       case when exists (
              select 1
                from information_schema.columns
               where table_schema = 'public'
                 and table_name = 'check_in_results'
                 and column_name = 'ci_met')
            then 'applied'
            else 'NOT APPLIED — run 0024_not_complete_and_roles.sql' end
union all
-- guard_student_grading() has existed since 0006, so "is the function there"
-- proves nothing: 0024 replaced its body and dropped the flagged branch out of
-- it. The only honest test is to read the body back and look for the branch.
select '0025 students cannot clear their own flag',
       case when exists (
              select 1
                from pg_proc p
                join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public'
                 and p.proname = 'guard_student_grading'
                 and pg_get_functiondef(p.oid) like '%flagged%')
            then 'applied'
            else 'NOT APPLIED — run 0025_restore_flagged_guard.sql' end
union all
-- The one that is a live security hole until it runs: without it any signed-in
-- account can create a course, and a course is all you need to intercept a
-- classmate's work through the email claim.
select '0028 a roster row names only you',
       case when exists (
              select 1 from pg_trigger
               where tgrelid = 'public.students'::regclass
                 and tgname = 'trg_guard_student_identity')
            then 'applied'
            else 'NOT APPLIED — run 0028_only_staff_make_courses.sql' end
union all
-- 0029 empties the email sweep that 0028's roster guard cannot reach. Neither
-- depends on the other's tables any more, but run them in order anyway: 0028
-- tears down an allow-list that earlier cuts of it may have left behind.
select '0029 join a course by invite code',
       case when exists (
              select 1 from information_schema.tables
               where table_schema = 'public' and table_name = 'course_invites')
            then 'applied'
            else 'NOT APPLIED — run 0028 first, then 0029_invite_codes.sql' end
union all
select '0026 a mark per question',
       case when exists (
              select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'submission_marks'
                 and column_name = 'question_id')
            then 'applied'
            else 'NOT APPLIED — run 0026_marks_by_question.sql' end
union all
select '0027 clear a course''s artifacts',
       case when exists (
              select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'courses'
                 and column_name = 'artifacts_cleared_at')
            then 'applied'
            else 'NOT APPLIED — run 0027_clear_course_artifacts.sql' end
union all
-- The one that decides whether a STUDENT code works at all. 0029 created
-- join_with_code and 0030 replaced it, so the function existing proves nothing
-- — a database holding only 0029 has the name and not the behaviour, and a
-- student redeeming a code there is told they joined and never reaches a
-- roster. What separates them is that only 0030's version writes the row.
select '0030 a code puts you on the roster',
       case when exists (
              select 1
                from pg_proc p
                join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public'
                 and p.proname = 'join_with_code'
                 and pg_get_functiondef(p.oid) ilike '%insert into students%')
            then 'applied'
            else 'NOT APPLIED — run 0030_join_creates_the_roster.sql' end
union all
select '0031 mark yourself absent',
       case when exists (
              select 1 from pg_policies
               where schemaname = 'public' and tablename = 'tutorial_absences'
                 and policyname = 'student reads own tutorial_absences')
            then 'applied'
            else 'NOT APPLIED — run 0031_my_own_absence.sql' end
union all
-- The TF half. Without this a teaching fellow invited by NAME never sees the
-- offer: the code path still works, but my_tf_invitations() does not exist and
-- the join screen has nothing to show them.
select '0032 invite a TF by name',
       case when to_regclass('public.tf_invitation_declines') is not null
             and (select count(distinct p.proname)
                    from pg_proc p
                    join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public'
                     and p.proname in
                         ('my_tf_invitations', 'accept_tf_invitation', 'decline_tf_invitation')) = 3
            then 'applied'
            else 'NOT APPLIED — run 0032_tf_invitations.sql' end
union all
select '0033 a week can be titled',
       case when exists (
              select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'course_weeks'
                 and column_name = 'title')
            then 'applied'
            else 'NOT APPLIED — run 0033_week_titles.sql' end
union all
select '0034 a question is worth points',
       case when exists (
              select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'activity_questions'
                 and column_name = 'points')
            then 'applied'
            else 'NOT APPLIED — run 0034_question_points.sql' end
union all
-- Two facts, because 0035 does two things and half of it is not visible in the
-- other: a team may make folders, and a file may belong to no activity.
select '0035 team files are a drive',
       case when exists (
              select 1 from information_schema.tables
               where table_schema = 'public' and table_name = 'team_folders')
             and exists (
              select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'team_resources'
                 and column_name = 'activity_id' and is_nullable = 'YES')
            then 'applied'
            else 'NOT APPLIED — run 0035_team_files.sql' end
union all
-- The table AND the trigger. The app reads the table to offer Reopen, so a
-- project with the table but not the trigger would look finished while still
-- taking every late hand-in a student sends.
select '0044 hand-ins close at the deadline',
       case when to_regclass('public.hand_in_reopens') is not null
             and exists (
              select 1 from pg_trigger
               where tgname = 'trg_guard_hand_in_deadline'
                 and tgrelid = 'public.check_in_results'::regclass)
            then 'applied'
            else 'NOT APPLIED — run 0044_hand_in_deadline.sql' end
union all
-- The table AND the freeze. Without the trigger the table only ever holds the
-- backfill, and every activity marked after it goes on following the teams.
select '0045 activities keep their teams',
       case when to_regclass('public.activity_rosters') is not null
             and exists (
              select 1 from pg_trigger
               where tgname = 'trg_freeze_on_mark'
                 and tgrelid = 'public.tutorial_marks'::regclass)
             and exists (
              select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'courses'
                 and column_name = 'current_team_set_id')
            then 'applied'
            else 'NOT APPLIED — run 0045_activity_rosters.sql' end
union all
select '0046 feedback images',
       case when to_regclass('public.feedback_images') is not null
             and exists (select 1 from storage.buckets where id = 'feedback')
            then 'applied'
            else 'NOT APPLIED — run 0046_feedback_images.sql' end
union all
select '0047 live questions',
       case when to_regclass('public.live_state') is not null
             and to_regprocedure('public.score_live(uuid,jsonb)') is not null
             and exists (select 1 from storage.buckets where id = 'imports')
            then 'applied'
            else 'NOT APPLIED — run 0047_live_questions.sql' end
union all
select '0048 ownership checks read once',
       case when (select prosecdef from pg_proc where oid = to_regprocedure('public.owns_student(uuid)'))
             and (select prosecdef from pg_proc where oid = to_regprocedure('public.owns_team(uuid)'))
            then 'applied'
            else 'NOT APPLIED — run 0048_owns_student_definer.sql' end
union all
select '0049 team tries, told at once',
       case when to_regclass('public.live_attempts') is not null
             and to_regprocedure('public.lock_team_answer(uuid,jsonb)') is not null
             and to_regprocedure('public.lock_team_answer(uuid)') is null
            then 'applied'
            else 'NOT APPLIED — run 0049_live_team_attempts.sql' end
union all
select '0050 typed answers, no last try',
       case when to_regprocedure('public.move_team_on(uuid)') is not null
            then 'applied'
            else 'NOT APPLIED — run 0050_live_unlimited_typed_tries.sql' end
union all
select '0051 team leader, roll and explanations',
       case when to_regclass('public.live_team_setup') is not null
             and to_regclass('public.live_explanations') is not null
             and to_regprocedure('public.set_live_absences(uuid,uuid[])') is not null
             and to_regprocedure('public.live_leads(uuid,uuid,uuid)') is not null
             and exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'tutorial_absences'
                            and column_name = 'source')
            then 'applied'
            else 'NOT APPLIED — run 0051_live_team_leader.sql' end
union all
select '0052 the roll on every phone',
       case when to_regprocedure('public.set_live_absences(uuid,uuid[],boolean)') is not null
            then 'applied'
            else 'NOT APPLIED — run 0052_live_roll_for_everyone.sql' end
union all
select '0055 TFs reopen hand-ins and release grades',
       case when to_regprocedure('public.can_release_check_in(uuid)') is not null
             and to_regprocedure('public.can_close_reopen(uuid)') is not null
             and exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'courses'
                            and column_name = 'tf_can_release')
            then 'applied'
            else 'NOT APPLIED — run 0055_tf_reopen_and_release.sql' end
union all
select '0056 live select multiple',
       case when to_regprocedure('public.live_multi_answer(jsonb)') is not null
             and exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'live_keys'
                            and column_name = 'correct_options')
            then 'applied'
            else 'NOT APPLIED — run 0056_live_select_multiple.sql' end
union all
select '0057 live change leader',
       case when to_regprocedure('public.reopen_live_leader(uuid)') is not null
            then 'applied'
            else 'NOT APPLIED — run 0057_live_change_leader.sql' end
union all
select '0058 team evaluation',
       case when to_regprocedure('public.save_team_eval(uuid, jsonb, jsonb, boolean)') is not null
             and to_regprocedure('public.team_eval_results(uuid)') is not null
             and to_regclass('public.te_ratings') is not null
            then 'applied'
            else 'NOT APPLIED — run 0058_team_evaluation.sql' end
union all
select '0059 projects',
       case when to_regclass('public.project_scores') is not null
             and to_regprocedure('public.guard_project_grading()') is not null
             and exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'project_scores'
                            and column_name = 'score' and is_nullable = 'YES')
            then 'applied'
            else 'NOT APPLIED — run 0059_projects.sql' end
union all
select '0060 team evaluation final once submitted, notes to the instructor',
       case when to_regclass('public.te_notes') is not null
             and coalesce(pg_get_functiondef(to_regprocedure('public.save_team_eval(uuid, jsonb, jsonb, boolean)'))
                            ilike '%already submitted%', false)
            then 'applied'
            else 'NOT APPLIED — run 0060_team_eval_final_and_notes.sql' end
union all
select '0061 team evaluation late penalty in points',
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'te_settings'
                            and column_name = 'late_on')
             and coalesce(pg_get_functiondef(to_regprocedure('public.score_team_eval(uuid)'))
                            ilike '%late_points%', false)
            then 'applied'
            else 'NOT APPLIED — run 0061_team_eval_late_points.sql' end
union all
select '0062 project measurements',
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'project_scores'
                            and column_name = 'value')
             and to_regprocedure('public.project_category_kind_changed()') is not null
            then 'applied'
            else 'NOT APPLIED — run 0062_project_measurements.sql' end
union all
select '0063 project results released to students',
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'projects'
                            and column_name = 'released_at')
             and to_regprocedure('public.project_results(uuid)') is not null
             -- Its first version showed students the rubric before release.
             and exists (select 1 from pg_policies
                          where schemaname = 'public' and tablename = 'project_categories'
                            and policyname = 'students read project_categories'
                            and qual ilike '%released_at%')
            then 'applied'
            else 'NOT APPLIED — run 0063_project_release.sql' end
union all
select '0064 team data safety',
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'teams'
                            and column_name = 'archived_at')
             and to_regprocedure('public.team_recorded_work(uuid[])') is not null
             and exists (select 1 from pg_trigger
                          where tgrelid = 'public.courses'::regclass
                            and tgname = 'courses_clear_team_work')
             -- Nothing but membership still goes with a team.
             and not exists (select 1 from pg_constraint
                              where contype = 'f' and confrelid = 'public.teams'::regclass
                                and confdeltype = 'c' and conrelid <> 'public.team_members'::regclass)
            then 'applied'
            else 'NOT APPLIED — run 0064_team_data_safety.sql' end
union all
select '0065 live questions TF permission',
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'courses'
                            and column_name = 'tf_can_run_live')
             and to_regprocedure('public.can_run_live_course(uuid)') is not null
             -- Every session function asks the new permission, none the old.
             and not exists (select 1 from pg_proc
                              where pronamespace = 'public'::regnamespace
                                and proname in ('start_live_team', 'close_live',
                                                'add_live_member', 'release_live_individual')
                                and (prosrc like '%can_run_checkins_course%'
                                     or prosrc not like '%can_run_live_course%'))
            then 'applied'
            else 'NOT APPLIED — run 0065_live_tf_permission.sql' end
union all
select '0066 rubric editing per TF',
       case when exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'course_tfs'
                            and column_name = 'can_edit_rubric')
             -- The check reads the setting, and no longer an address.
             and exists (select 1 from pg_proc
                          where oid = to_regprocedure('public.can_write_rubric(uuid)')
                            and prosrc like '%can_edit_rubric%'
                            and prosrc not ilike '%email%')
            then 'applied'
            else 'NOT APPLIED — run 0066_tf_rubric_permission.sql' end
union all
select '0067 bucket switches',
       case when to_regclass('public.course_buckets') is not null
             and to_regclass('public.class_changes') is not null
             and to_regclass('public.platform_admins') is not null
             and to_regprocedure('public.bucket_on(uuid, text)') is not null
             and to_regprocedure('public.set_course_bucket(uuid, text, boolean)') is not null
             -- Every class has a row for every bucket it had before.
             and not exists (select 1 from courses c
                              where (select count(*) from course_buckets cb
                                      where cb.course_id = c.id) < 8)
            then 'applied'
            else 'NOT APPLIED — run 0067_bucket_switches.sql' end
union all
select '0068 class rules',
       case when to_regclass('public.course_rules') is not null
             and to_regprocedure('public.course_rule_on(uuid, text)') is not null
             and to_regprocedure('public.set_course_rule(uuid, text, boolean)') is not null
             and exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'activities'
                            and column_name = 'scope')
             -- The deadline asks the class's rule.
             and exists (select 1 from pg_proc
                          where oid = to_regprocedure('public.hand_in_open(uuid, uuid)')
                            and prosrc like '%common.handins_close%')
             -- Every class that existed has AP 50's rules.
             and not exists (select 1 from courses c
                              where (select count(*) from course_rules r
                                      where r.course_id = c.id) < 8
                                and c.created_at < (select min(updated_at) from course_rules))
            then 'applied'
            else 'NOT APPLIED — run 0068_class_rules.sql' end
union all
select '0069 admin page',
       case when to_regprocedure('public.admin_create_course(text, text, text, text, text[], text[])') is not null
             and to_regprocedure('public.claim_my_classes()') is not null
             and to_regprocedure('public.admin_classes()') is not null
             and to_regprocedure('public.my_ai_access()') is not null
             and to_regclass('public.ai_allowed') is not null
             and exists (select 1 from platform_settings)
             -- The course guard lets an instructor claim a class made for them.
             and exists (select 1 from pg_proc
                          where oid = to_regprocedure('public.guard_course_live_week()')
                            and prosrc like '%pending_owner_email%')
            then 'applied'
            else 'NOT APPLIED — run 0069_admin_classes.sql' end
union all
select '0070 bucket enforcement',
       case when to_regprocedure('public.bucket_writes_open(uuid, uuid, text)') is not null
             and to_regprocedure('public.activity_bucket(uuid)') is not null
             and exists (select 1 from buckets where id = 'live_questions' and 'live' = any (activity_types))
             -- Every bucket table and check_in_results: 38 tables, once each
             -- (more once later migrations guard their own).
             and (select count(*) from pg_trigger where tgname = 'trg_bucket_writes') >= 38
             and (select count(*) from pg_policies
                   where schemaname = 'storage' and tablename = 'objects'
                     and permissive = 'RESTRICTIVE' and policyname like 'bucket off:%') = 2
            then 'applied'
            else 'NOT APPLIED — run 0070_bucket_enforcement.sql' end
union all
select '0071 on-platform work',
       case when exists (select 1 from buckets where id = 'on_platform_work')
             and to_regclass('public.work_drafts') is not null
             and to_regclass('public.work_notes') is not null
             and to_regprocedure('public.save_work_draft(uuid, text)') is not null
             and to_regprocedure('public.add_work_note(uuid, text, text)') is not null
             and (select count(*) from pg_trigger t
                   where t.tgname = 'trg_bucket_writes'
                     and t.tgrelid in (to_regclass('public.work_drafts'), to_regclass('public.work_notes'))) = 2
            then 'applied'
            else 'NOT APPLIED — run 0071_on_platform_work.sql' end
union all
select '0072 ai for students',
       case when exists (select 1 from buckets where id = 'ai_for_students')
             and to_regclass('public.student_ai_messages') is not null
             and exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'activities'
                            and column_name = 'student_ai')
             and to_regprocedure('public.ask_student_ai(uuid, text)') is not null
             and to_regprocedure('public.answer_student_ai(uuid, text)') is not null
             and to_regprocedure('public.student_ai_summary(uuid)') is not null
             and (select count(*) from pg_trigger t
                   where t.tgname = 'trg_bucket_writes'
                     and t.tgrelid = to_regclass('public.student_ai_messages')) = 1
            then 'applied'
            else 'NOT APPLIED — run 0072_ai_for_students.sql' end
union all
select '0073 student progress',
       case when exists (select 1 from buckets where id = 'student_progress')
             and to_regprocedure('public.class_work_counts(uuid)') is not null
            then 'applied'
            else 'NOT APPLIED — run 0073_student_progress.sql' end
union all
-- recompute_result_score is 0058's too: running 0058 again after this file
-- would put quiz scores back under rubric recomputing.
select '0074 formative checks',
       case when exists (select 1 from buckets where id = 'formative_checks' and 'quiz' = any (activity_types))
             and to_regprocedure('public.submit_quiz(uuid,jsonb,jsonb)') is not null
             and to_regprocedure('public.score_quiz(uuid)') is not null
             and (select prosrc from pg_proc where oid = to_regprocedure('public.recompute_result_score(uuid)')) like '%''quiz''%'
            then 'applied'
            else 'NOT APPLIED — run 0074_formative_checks.sql' end
order by 1;

-- ------------------------------------------------------- and the buckets
--
-- Run this second. A bucket's file_size_limit is only ever a CEILING BELOW the
-- project-wide global limit (Storage → Settings → "Global file size limit"),
-- which is 50 MB on Free whatever a bucket says. So a bucket reading 100 MB
-- here does NOT prove a 100 MB upload will work — it proves the migration ran.
-- The only way to know the rest is to upload something big.

select id as bucket,
       public as is_public,
       round(file_size_limit / 1024.0 / 1024.0)::text || ' MB' as per_file_limit,
       array_to_string(allowed_mime_types, ', ') as accepts
  from storage.buckets
 where id in ('recordings', 'submissions', 'resources', 'activity-files', 'feedback', 'imports')
 order by id;
