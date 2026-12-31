-- 0075: students choose their own teams.
--
-- Run in Supabase → SQL Editor, after 0074. Safe to re-run.
--
-- THE NEED. Until now only the instructor could put a student on a team. For a
-- term project he wants to open a set of teams and let students choose: he
-- says how many can be on a team and, if he likes, when choosing closes;
-- students see who is on each team and join, switch or leave until then. After
-- that it is a set of teams like any other, and he can still edit it.
--
-- THE SHAPE.
--
--   team_sets.picking         who puts students on this set's teams:
--                               staff   the instructor. Every set before this.
--                               open    students choose
--                               closed  students chose, and that is over
--                             One column with three values, not a flag for
--                             "chosen by students" and a flag for "open now":
--                             two flags have a fourth state that means nothing.
--   team_sets.picks_close_at  when choosing closes by itself, or null.
--   team_sets.team_size       already there. While students choose it is the
--                             number of seats on a team, so it can't be null.
--
--   join_team, leave_team     the only way a student writes team_members. They
--                             hold the set's teams while they look and write,
--                             so two students can't both take the last seat.
--                             Asking twice changes nothing the second time.
--   team_picks                what a student is shown: each set they choose on,
--                             who is on each team, and why a team won't take
--                             them. The reason comes from the same function
--                             join_team asks, so the screen and the refusal
--                             can't disagree.
--
-- A set open to students is in use from the start (the class's current set, or
-- pointed at by an activity or a project), as one the instructor forms is. So
-- everything that asks for a student's team sees the choice at once, and
-- team_stints (0067) follows it through the trigger it already has.
--
-- ONCE ANY TEAM IN THE SET HAS WORK RECORDED NO STUDENT MOVES. Recorded means
-- what the existing guards mean by it: a project grading (0063, the row that
-- fixes a project's teams) or a frozen activity roster (0045, written by the
-- first mark, absence or team hand-in). The instructor can still move people
-- himself, as he can on any set.
--
-- SECTIONS (0069). A team works in one section, so the first student on a team
-- decides which. A section that already has the teams it needs leaves the empty
-- ones for the sections that don't; without that, six students of one section
-- could each start a team and leave the other section none.

do $$
begin
  if to_regclass('public.ledger_events') is null
     or to_regprocedure('public.project_current_set(uuid)') is null
     or to_regclass('public.activity_rosters') is null
     or to_regclass('public.course_sections') is null then
    raise exception 'Run every migration through 0074 before this file.';
  end if;
end $$;

-- ----------------------------------------------------------------- columns
alter table team_sets add column if not exists picking text not null default 'staff';
alter table team_sets add column if not exists picks_close_at timestamptz;

alter table team_sets drop constraint if exists team_sets_picking_check;
alter table team_sets add constraint team_sets_picking_check
  check (picking in ('staff', 'open', 'closed'));

-- Seats to count, and never on an individual activity's own list of students
-- (0072), which is not teams.
alter table team_sets drop constraint if exists team_sets_picking_shape;
alter table team_sets add constraint team_sets_picking_shape
  check (picking = 'staff' or (team_size is not null and team_size >= 1 and not solo));

-- ------------------------------------------------------------------- rules
/** Whether anything uses this set's teams now. */
create or replace function team_set_in_use(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_sets s
     where s.id = sid
       and ((not s.own and project_current_set(s.course_id) = s.id)
            or exists (select 1 from activities a where a.team_set_id = s.id)
            or exists (select 1 from projects p where p.team_set_id = s.id)));
$$;

/** Why nobody can choose on this set now, or null when they can. */
create or replace function picks_refusal(sid uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    -- The clock, not now(): a student who waited for the lock is held to the
    -- time they got it.
    when s.picking <> 'open' or s.picks_close_at <= clock_timestamp() or not team_set_in_use(s.id)
      then 'Choosing teams is closed.'
    when exists (select 1 from project_gradings g join teams t on t.id = g.team_id where t.team_set_id = s.id)
      or exists (select 1 from activity_rosters r join teams t on t.id = r.team_id where t.team_set_id = s.id)
      then 'These teams have work recorded, so only your instructor can move you.'
    end
    from team_sets s where s.id = sid;
$$;

/**
 * Why this team has no seat for this student, or null when it has one. Only
 * the seat: whether anyone can choose at all is picks_refusal.
 */
create or replace function seat_refusal(tid uuid, stu uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  team   record;
  mine   uuid;
  -- Teams the student's own section still needs, and the other sections do.
  own_short    int;
  others_short int;
  empty_left   int;
begin
  select t.id, t.name, t.team_set_id, s.course_id, s.team_size,
         (select count(*) from team_members m where m.team_id = t.id and m.student_id <> stu) as on_it
    into team
    from teams t join team_sets s on s.id = t.team_set_id
   where t.id = tid;
  if team.on_it >= team.team_size then
    return team.name || ' is full.';
  end if;

  select section_id into mine from students where id = stu;
  if exists (select 1 from team_members m join students s on s.id = m.student_id
              where m.team_id = tid and m.student_id <> stu and s.section_id is distinct from mine) then
    return team.name || ' is in another section.';
  end if;
  if team.on_it > 0 then
    return null;
  end if;

  -- An empty team. The student's own section may start it while it needs
  -- teams, or while the other sections would still have enough left.
  with need as (
    select section_id, ceil(count(*)::numeric / team.team_size)::int as teams
      from students where course_id = team.course_id group by section_id
  ), started as (
    -- Not counting the student themselves: they leave the team they are on.
    select s.section_id, count(distinct m.team_id)::int as teams
      from team_members m
      join teams t on t.id = m.team_id
      join students s on s.id = m.student_id
     where t.team_set_id = team.team_set_id and m.student_id <> stu
     group by s.section_id
  ), short as (
    select n.section_id, greatest(n.teams - coalesce(d.teams, 0), 0) as teams
      from need n left join started d on d.section_id is not distinct from n.section_id
  )
  select coalesce(sum(teams) filter (where section_id is distinct from mine), 0),
         coalesce(sum(teams) filter (where section_id is not distinct from mine), 0)
    into others_short, own_short
    from short;
  if own_short > 0 then
    return null;
  end if;
  select count(*) into empty_left
    from teams t
   where t.team_set_id = team.team_set_id and t.id <> tid
     and not exists (select 1 from team_members m where m.team_id = t.id and m.student_id <> stu);
  if empty_left < others_short then
    return 'The empty teams are for the other sections. Join a team in yours.';
  end if;
  return null;
end $$;

/**
 * Hold a set still while one student moves on it.
 *
 * The teams first, FOR UPDATE: a first grade or a frozen roster takes a key
 * share on the team it names, so it waits for the move or the move waits for
 * it, and picks_refusal sees it. Then the set, so closing waits its turn too.
 * Always in that order, which is also the order a staff move takes them in.
 */
create or replace function lock_picks(sid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from teams where team_set_id = sid order by id for update;
  perform 1 from team_sets where id = sid for no key update;
end $$;

revoke all on function team_set_in_use(uuid)     from public, anon, authenticated;
revoke all on function picks_refusal(uuid)       from public, anon, authenticated;
revoke all on function seat_refusal(uuid, uuid)  from public, anon, authenticated;
revoke all on function lock_picks(uuid)          from public, anon, authenticated;

-- ---------------------------------------------------------- join and leave
/** The signed-in student on the course this team is on. Refuses anyone else. */
create or replace function my_seat_on(tid uuid, out sid uuid, out stu uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  select t.team_set_id, s.id into sid, stu
    from teams t
    join team_sets ts on ts.id = t.team_set_id
    join students s on s.course_id = ts.course_id and s.user_id = auth.uid()
   where t.id = tid
   order by s.created_at, s.id
   limit 1;
  if stu is null then
    raise sqlstate 'PT403' using message = 'That team isn''t on one of your courses.';
  end if;
end $$;

/** Take a seat on a team, giving up the one held in the same set. */
create or replace function join_team(tid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me  record;
  why text;
begin
  select * into me from my_seat_on(tid);
  perform lock_picks(me.sid);
  -- Already there: a second press, or a retry whose first answer was lost.
  if exists (select 1 from team_members where team_id = tid and student_id = me.stu) then
    return;
  end if;
  why := coalesce(picks_refusal(me.sid), seat_refusal(tid, me.stu));
  if why is not null then
    raise sqlstate 'PT409' using message = why;
  end if;
  delete from team_members m using teams t
   where t.id = m.team_id and t.team_set_id = me.sid and m.student_id = me.stu;
  insert into team_members (team_id, student_id) values (tid, me.stu);
end $$;

/** Give up a seat. Not being on the team is already the answer. */
create or replace function leave_team(tid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me  record;
  why text;
begin
  select * into me from my_seat_on(tid);
  perform lock_picks(me.sid);
  if not exists (select 1 from team_members where team_id = tid and student_id = me.stu) then
    return;
  end if;
  why := picks_refusal(me.sid);
  if why is not null then
    raise sqlstate 'PT409' using message = why;
  end if;
  delete from team_members where team_id = tid and student_id = me.stu;
end $$;

revoke all on function my_seat_on(uuid) from public, anon, authenticated;
revoke all on function join_team(uuid)  from public, anon;
revoke all on function leave_team(uuid) from public, anon;
grant execute on function join_team(uuid)  to authenticated;
grant execute on function leave_team(uuid) to authenticated;

-- -------------------------------------------------------------------- read
/**
 * The sets the signed-in student chooses on, or chose on, in this course and
 * still in use. While a set is open every team is listed with who is on it;
 * that is what they choose by. Once it is closed only their own team is, as
 * everywhere else: a student sees their teammates' names and nobody else's.
 */
create or replace function team_picks(cid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (
    select id from students
     where course_id = cid and user_id = auth.uid()
     order by created_at, id limit 1
  ), sets as (
    select s.*, me.id as stu, picks_refusal(s.id) as why
      from team_sets s cross join me
     where s.course_id = cid and s.picking <> 'staff' and team_set_in_use(s.id)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'set_id', s.id,
           'name', s.name,
           'whole_class', not s.own,
           'project_ids', (select coalesce(jsonb_agg(p.id), '[]') from projects p where p.team_set_id = s.id),
           'team_size', s.team_size,
           'closes_at', s.picks_close_at,
           'refusal', s.why,
           'my_team_id', (select t.id from teams t join team_members m on m.team_id = t.id
                           where t.team_set_id = s.id and m.student_id = s.stu
                           order by t.position, t.id limit 1),
           'teams', (
             select coalesce(jsonb_agg(jsonb_build_object(
                      'id', t.id,
                      'name', t.name,
                      'refusal', case when s.why is null then seat_refusal(t.id, s.stu) end,
                      'members', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name)
                                                            order by p.position, p.id), '[]')
                                    from team_members m join students p on p.id = m.student_id
                                   where m.team_id = t.id))
                    order by t.position, t.id), '[]')
               from teams t
              where t.team_set_id = s.id
                and (s.why is null
                     or exists (select 1 from team_members m where m.team_id = t.id and m.student_id = s.stu)))
         ) order by s.own, s.created_at, s.id), '[]')
    from sets s;
$$;

revoke all on function team_picks(uuid) from public, anon;
grant execute on function team_picks(uuid) to authenticated;

-- -------------------------------------------------------------------- live
-- A student may read the set but not other teams' members, so a change on
-- team_members reaches nobody by itself. While the set is open, a change to
-- its teams or who is on them rewrites the set's row, unchanged: that is an
-- event everyone on the course may hear, and what they do on hearing it is ask
-- team_picks again.
create or replace function announce_pick() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sid uuid;
begin
  if tg_table_name = 'teams' then
    sid := coalesce(new.team_set_id, old.team_set_id);
  else
    select team_set_id into sid from teams where id = coalesce(new.team_id, old.team_id);
  end if;
  update team_sets set picking = picking where id = sid and picking = 'open';
  return null;
end $$;

revoke all on function announce_pick() from public, anon, authenticated;

drop trigger if exists trg_team_member_announce on team_members;
create trigger trg_team_member_announce
  after insert or delete on team_members
  for each row execute function announce_pick();

drop trigger if exists trg_team_announce on teams;
create trigger trg_team_announce
  after insert or delete or update of name on teams
  for each row execute function announce_pick();

do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_sets') then
    alter publication supabase_realtime add table team_sets;
  end if;
end $$;
