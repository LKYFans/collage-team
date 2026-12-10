-- 0073: what the project is about, for Collage Capture (dev only).
--
-- An instructor can now say, in a few sentences, what a project is about
-- (projects.description, written on the Projects editor). Collage Capture,
-- the extension 0068 added, gets that text with its state and compares each
-- new chat with it in the student's own browser. On "Add chats from claude.ai"
-- that match decides which new chats are about the project and go on the
-- record; the rest are left out, and a student can still add any of them.
--
-- Nothing about a chat comes back to Collage from the matching: it happens in
-- the browser, and a chat reaches the record only when the student adds it, as
-- before. The text that goes the other way is what a student can already read:
-- their course's project titles and descriptions ("students read projects",
-- 0063) and their team's own project name (progress_projects, 0064).
--
--   projects.description     what the project is about, up to 4,000 characters; null for nothing
--   capture_device_state     now also returns project: { titles, description }, or null
--                            until an instructor has written a description: titles
--                            alone ("Demo Day") are too few words to judge a chat by
--
-- Runs after 0059, 0064 and 0068. LOCAL / DEV DATABASE ONLY: never applied to
-- the live project. Safe to run twice.

do $$ begin
  if to_regclass('public.projects') is null then
    raise exception 'Missing projects -- run 0059 before this file.';
  end if;
  if to_regclass('public.progress_projects') is null then
    raise exception 'Missing progress_projects -- run 0064 before this file.';
  end if;
  if to_regprocedure('public.capture_device_state(text)') is null then
    raise exception 'Missing capture_device_state -- run 0068 before this file.';
  end if;
end $$;

-- ------------------------------------------------------------------ column

-- guard_project (0059) leaves other columns alone and the owner's write policy
-- covers the whole row, so the instructor writes it like the title.
alter table projects add column if not exists description text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'projects_description_check') then
    alter table projects add constraint projects_description_check
      check (description is null or (length(btrim(description)) > 0 and length(description) <= 4000));
  end if;
end $$;

-- ------------------------------------------------------------------ state

/**
 * The text the extension matches chats against: the team's own project name
 * first, then the course's project titles in order, and their descriptions.
 * Null until a project on the course has a description, and then Collage's
 * own check decides, as before.
 */
create or replace function capture_project_text(team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with course as (
    select ts.course_id from teams t join team_sets ts on ts.id = t.team_set_id where t.id = team
  ),
  titles as (
    select pp.title, 0 as k, 0 as pos from progress_projects pp where pp.team_id = team
    union all
    select p.title, 1, p.position from projects p where p.course_id = (select course_id from course)
  ),
  descs as (
    select p.description from projects p
     where p.course_id = (select course_id from course) and p.description is not null
     order by p.position, p.created_at
  ),
  parts as (
    select (select coalesce(jsonb_agg(title order by k, pos), '[]'::jsonb) from titles) as ts,
           (select left(string_agg(description, E'\n\n'), 8000) from descs) as d
  )
  select case when d is null then null
              else jsonb_build_object('titles', ts, 'description', d) end
    from parts;
$$;

create or replace function capture_device_state(token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  st capture_status := capture_device(token);
  team uuid := capture_team_of(st.student_id);
  me jsonb;
  tm jsonb;
  convs jsonb;
begin
  select jsonb_build_object('id', st.user_id, 'email', coalesce(u.email, ''), 'name', s.name)
    into me
    from students s left join auth.users u on u.id = st.user_id
   where s.id = st.student_id;
  select jsonb_build_object('id', t.id, 'name', t.name, 'course_code', coalesce(c.code, ''),
                            'course_title', c.name, 'term_starts_on', pt.week1_starts_on)
    into tm
    from teams t
    join team_sets ts on ts.id = t.team_set_id
    join courses c on c.id = ts.course_id
    left join progress_terms pt on pt.course_id = c.id
   where t.id = team;
  select coalesce(jsonb_agg(x order by x->>'claude_conversation_id'), '[]'::jsonb) into convs from (
    select jsonb_build_object('claude_conversation_id', pc.claude_conversation_id, 'decision', 'include',
                              'message_count', (select count(*) from progress_messages pm
                                                 where pm.chat_id = pc.id and pm.claude_message_id is not null)) x
      from progress_chats pc
     where pc.student_id = st.student_id and pc.decision = 'include' and pc.claude_conversation_id is not null
    union all
    select jsonb_build_object('claude_conversation_id', e.claude_conversation_id, 'decision', 'exclude', 'message_count', 0)
      from progress_excluded_conversations e
     where e.student_id = st.student_id
  ) q;
  return jsonb_build_object(
    'user', me,
    'team', tm,
    'settings', jsonb_build_object('auto_include_project', st.auto_include_project,
                                   'claude_project_id', st.claude_project_id,
                                   'claude_project_name', st.claude_project_name),
    'scan_requested_at', st.scan_requested_at,
    'last_scan_at', st.last_scan_at,
    'conversations', convs,
    'project', case when team is null then null else capture_project_text(team) end);
end $$;

-- ------------------------------------------------------------------ grants

revoke all on function capture_project_text(uuid) from public, anon, authenticated;

revoke all on function capture_device_state(text) from public;
grant execute on function capture_device_state(text) to anon, authenticated;
