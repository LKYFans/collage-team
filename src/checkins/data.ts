// Supabase data access for Class Check-ins. Every read and write is scoped to
// the signed-in account by row-level security (see supabase/migrations/0003+).
import { requireSupabase } from "@/lib/supabaseClient";
import type {
  Activity,
  CheckIn,
  CheckInKind,
  CheckInResult,
  CheckInScale,
  Course,
  CourseSection,
  ResultStatus,
  Student,
  Team,
  TeamSet,
  TeamWithMembers,
} from "./types";
import type { TeamStint } from "./teammateHistory";

const TINTS = [
  "#0382ed", "#8a3ffc", "#d1449c", "#e8710a", "#1f9d55",
  "#0f9bb0", "#6b47dc", "#c2410c", "#0d7a6f", "#b4237a",
];
export function tintFor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return TINTS[h % TINTS.length];
}
export function initials(name: string): string {
  return name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
}

const db = () => requireSupabase();

/**
 * Turns Postgres constraint errors into something a person can act on.
 * The common one: the page holds students that have since been deleted (another
 * tab, another person), so writing team membership trips the foreign key.
 */
export function dbError(error: { message: string }): Error {
  const m = error.message;
  if (/foreign key constraint/i.test(m)) {
    if (/team_members_student_id/i.test(m)) {
      return new Error(
        "Some of these students are no longer on the roster — it changed somewhere else. " +
          "Reload the page and try again.",
      );
    }
    return new Error("That referred to something that no longer exists. Reload and try again.");
  }
  if (/duplicate key|23505/i.test(m)) {
    return new Error("That already exists.");
  }
  if (/row-level security policy for table "courses"/i.test(m)) {
    return new Error(
      "Couldn't save that course. This usually means the page is an older build " +
        "that predates accounts, or the sign-in has lapsed — reload, and sign out " +
        "and back in if it persists.",
    );
  }
  if (/row-level security|permission denied|JWT/i.test(m)) {
    return new Error("You don't have access to that — try signing out and back in.");
  }
  return new Error(m);
}

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw dbError(res.error);
  return res.data as T;
}

// ---------------- paging ----------------
//
// PostgREST answers any select with at most 1000 rows and says NOTHING when it
// truncates: no error, no flag, just a short array that looks like the whole
// table. That ceiling is not theoretical for this app. check_in_results grows as
// students x check-ins: 16 students x 2 check-ins per activity x 4 activities a
// week x 12 weeks = 1536 rows for ONE small section, and an instructor running
// two sections reads ~3072. A gradebook built on an unbounded
// read would quietly lose a third of the term partway through the first course,
// and the "this will delete N submissions" confirms would undercount — which
// makes a safety prompt lie about what it is about to destroy.

/** The server's per-request row ceiling; a response this long may be truncated. */
const PAGE_SIZE = 1000;

/**
 * The widest page this server has actually handed back, learned as we read and
 * shared by every call — the first read of the session pays to measure it and
 * the rest are spared a round trip. It only ever takes a length the server
 * really returned, so it can never exceed the server's true window, which is
 * what makes the short-page test below safe to trust.
 */
let observedWindow = 0;

/**
 * Longest id list allowed in one `.in(...)`. The filter travels in the URL and a
 * uuid costs ~39 bytes there, so 100 keeps a request near 4 KB — well inside the
 * 8 KB request-line limit that proxies in front of PostgREST commonly enforce.
 */
const IN_CHUNK = 100;

type PagedRead<Row> = PromiseLike<{
  data: Row[] | null;
  error: { message: string } | null;
}>;

type CountRead = PromiseLike<{
  count: number | null;
  error: { message: string } | null;
}>;

/**
 * Reads every row of a select, a window at a time, until a short page proves the
 * end.
 *
 * The caller supplies a factory rather than a query because a PostgREST builder
 * can only be awaited once — each page needs a fresh one.
 *
 * Every paged query must end in a totally-ordered sort. Rows tied on the sort
 * key can land on either side of a page boundary and so be fetched twice or
 * skipped, which is why each call site finishes its `.order()` chain with `id`.
 */
export async function selectAll<Row>(
  page: (from: number, to: number) => PagedRead<Row>,
): Promise<Row[]> {
  const out: Row[] = [];
  for (;;) {
    const res = await page(out.length, out.length + PAGE_SIZE - 1);
    if (res.error) throw dbError(res.error);
    const rows = res.data ?? [];
    out.push(...rows);
    if (rows.length === 0) return out;
    // A server that ignores the range entirely would loop forever; it cannot
    // return more than it was asked for, so this only fires on a broken server —
    // and it comes first so a length like that never becomes the window.
    if (rows.length > PAGE_SIZE) return out;
    // Do NOT stop merely because a page is shorter than PAGE_SIZE. Supabase's
    // per-project "Max rows" is not pinned in this repo, and if it is ever set
    // below PAGE_SIZE then EVERY page comes back short, first one included — so
    // that test would hand back a fraction of the table and call it the whole
    // thing, which is the bug this exists to kill. Compare against a width the
    // server has proved it will fill instead: a page narrower than one we have
    // already been given is one the server could have filled and didn't, and
    // that only happens when the rows have run out.
    if (rows.length < observedWindow) return out;
    observedWindow = rows.length;
  }
}

/**
 * Splits an id list into `.in(...)` filters short enough to survive the URL.
 *
 * De-duplicated first: a single `.in(...)` is duplicate-safe, but chunking is
 * not — the same id in two chunks returns its rows twice and counts them twice,
 * and these counts gate destructive confirms, so a wrong number lies to the
 * person about what they are about to delete.
 */
function chunkIds(ids: string[]): string[][] {
  const unique = Array.from(new Set(ids));
  const out: string[][] = [];
  for (let i = 0; i < unique.length; i += IN_CHUNK) out.push(unique.slice(i, i + IN_CHUNK));
  return out;
}

/** `selectAll` over a chunked `.in(...)` list; each chunk is paged in full. */
export async function selectAllIn<Row>(
  ids: string[],
  page: (chunk: string[], from: number, to: number) => PagedRead<Row>,
): Promise<Row[]> {
  const out: Row[] = [];
  for (const chunk of chunkIds(ids)) {
    out.push(...(await selectAll<Row>((from, to) => page(chunk, from, to))));
  }
  return out;
}

/**
 * An exact row count from the server. Counts gate destructive confirms, so they
 * are asked for with head+count rather than fetched and measured with `.length`:
 * one round trip, and nothing that can be truncated on the way back.
 */
export async function countAll(query: CountRead): Promise<number> {
  const res = await query;
  if (res.error) throw dbError(res.error);
  if (res.count === null) {
    // Reporting a missing count as 0 would tell someone "this deletes nothing".
    throw new Error("The database didn't return a count for that. Reload and try again.");
  }
  return res.count;
}

/**
 * `countAll` over a chunked `.in(...)` list. Summing is exact because the chunks
 * partition the id list and each row matches on a single id, so no row is
 * counted twice.
 */
export async function countAllIn(
  ids: string[],
  query: (chunk: string[]) => CountRead,
): Promise<number> {
  let total = 0;
  for (const chunk of chunkIds(ids)) total += await countAll(query(chunk));
  return total;
}

// ---------------- courses ----------------
export async function listCourses(): Promise<Course[]> {
  return unwrap(await db().from("courses").select("*").order("created_at")) ?? [];
}
/**
 * Make a course this account owns. Any signed-in account may (0028): a course
 * nobody was handed the code to can only ever hold its owner.
 *
 * owner_id is set explicitly as well as defaulted (0005), so the row passes the
 * WITH CHECK on "own courses" whichever of the two a database has.
 *
 * Blank code and term are stored as NULL, not "", for the same reason
 * renameCourse does: uniq_course_owner_code is partial on `code is not null`,
 * and a second course with an empty code would collide with the first.
 */
export async function createCourse(input: {
  name: string; code?: string | null; term?: string | null;
  /**
   * The "AP 50 course" box (0071). Sent only when ticked: the column's own
   * default is false, and a database without 0071 can still make an ordinary
   * course this way.
   */
  legacyTypes?: boolean;
}): Promise<Course> {
  const name = input.name.trim();
  if (!name) throw new Error("A course needs a name");
  // getSession, not getUser: it reads local storage rather than making a
  // network call, and the id only shapes the row — RLS re-derives auth.uid().
  const { data: auth } = await db().auth.getSession();
  const owner = auth.session?.user.id;
  const res = await db().from("courses")
    .insert({
      name,
      code: input.code?.trim() || null,
      term: input.term?.trim() || null,
      ...(input.legacyTypes ? { legacy_types: true } : {}),
      ...(owner ? { owner_id: owner } : {}),
    })
    .select().single();
  if (res.error) {
    if (/duplicate key|23505/i.test(res.error.message)) {
      throw new Error("You already have a course with that code. Give this one a different one.");
    }
    throw dbError(res.error);
  }
  return res.data as Course;
}

/**
 * How many students are on each course's roster, for the course list. One
 * head-only count per course rather than reading every roster row: the list
 * wants a number, and a big course's roster would otherwise be paged in just to
 * be counted. A course whose count is refused is left out of the map, and the
 * list shows no number for it rather than a wrong one.
 */
export async function countStudents(courseIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  await Promise.all(
    courseIds.map(async (id) => {
      try {
        out.set(
          id,
          await countAll(
            db().from("students").select("id", { count: "exact", head: true }).eq("course_id", id),
          ),
        );
      } catch {
        // No number beats a wrong one.
      }
    }),
  );
  return out;
}
/**
 * Rename a course, its section code, or its term.
 *
 * No migration needed: 0003's "own courses" is FOR ALL on owner_id = auth.uid(),
 * so an owner could always have written these columns — nothing ever offered it.
 *
 * The code is what a person reads to tell two sections apart, and 0003's
 * uniq_course_owner_code stops one account holding two of the same. An empty
 * code is stored as NULL rather than "", because that index is partial on
 * `code is not null` and a pile of empty strings would collide.
 */
export async function renameCourse(
  id: string,
  patch: { name?: string; code?: string | null; term?: string | null },
): Promise<void> {
  const next: { name?: string; code?: string | null; term?: string | null } = {};
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    // A course with no name is a blank row in a switcher nobody can identify.
    if (!name) throw new Error("A course needs a name");
    next.name = name;
  }
  if (patch.code !== undefined) next.code = patch.code?.trim() || null;
  if (patch.term !== undefined) next.term = patch.term?.trim() || null;
  if (!Object.keys(next).length) return;

  const { error } = await db().from("courses").update(next).eq("id", id);
  if (error) {
    if (/duplicate key|23505/i.test(error.message)) {
      throw new Error("You already have a course with that code. Give this one a different one.");
    }
    throw dbError(error);
  }
}

/**
 * Tick or untick "AP 50 course" (0071). The owner's alone: a TF's write is
 * refused by 0010's guard, and anyone else's reaches no row, which is said
 * rather than passed off as done. The database also refuses unticking while
 * the course holds a Combo, Challenge, Skills or Amplify; its sentence is the
 * one the instructor sees.
 */
export async function setAP50Course(id: string, on: boolean): Promise<void> {
  const { data, error } = await db().from("courses").update({ legacy_types: on }).eq("id", id).select("id");
  if (error) throw dbError(error);
  if (!data?.length) throw new Error("Only the course's instructor can change this.");
}

export async function deleteCourse(id: string): Promise<void> {
  const { error } = await db().from("courses").delete().eq("id", id);
  if (error) throw dbError(error);
}

// ---------------- students ----------------
export async function listStudents(courseId: string): Promise<Student[]> {
  return selectAll<Student>((from, to) =>
    db().from("students").select("*").eq("course_id", courseId)
      .order("position").order("created_at").order("id")
      .range(from, to),
  );
}
/** Accepts bare names (pasted) or {name, email} entries (imported from a file). */
export async function addStudents(
  courseId: string,
  entries: (string | { name: string; email?: string })[],
  startPos: number,
): Promise<Student[]> {
  const rows = entries.map((e, i) => {
    const { name, email } = typeof e === "string" ? { name: e, email: undefined } : e;
    return {
      course_id: courseId,
      name,
      email: email ?? null,
      position: startPos + i,
      avatar_tint: tintFor(name),
    };
  });
  return unwrap(await db().from("students").insert(rows).select()) ?? [];
}
/**
 * Rename a roster row.
 *
 * The name is the one field of a student that nothing else can repair. An
 * address is fixable because it identifies the row, so a later import can find
 * the row and fill it in; a name is only ever displayed, so an import that
 * matches on address leaves whatever is there — and a class list that was not
 * saved as UTF-8 puts a replacement character in the middle of somebody's name
 * for the rest of the term. Deleting the row and re-adding it takes their
 * submissions with it, so this is the repair.
 *
 * user_id is untouched, which is what keeps 0028's identity guard out of it:
 * this renames who the row is CALLED, never whose account it is.
 */
export async function setStudentName(id: string, name: string): Promise<void> {
  const next = name.trim();
  if (!next) throw new Error("A roster row needs a name.");
  const { error } = await db().from("students").update({ name: next }).eq("id", id);
  if (error) throw dbError(error);
}

/** Set or clear a student's email — the address their account links against. */
export async function setStudentEmail(id: string, email: string | null): Promise<void> {
  const { error } = await db()
    .from("students")
    .update({ email: email && email.trim() ? email.trim() : null })
    .eq("id", id);
  if (error) throw dbError(error);
}

export async function removeStudent(id: string): Promise<void> {
  const { error } = await db().from("students").delete().eq("id", id);
  if (error) throw dbError(error);
}

// ---------------- sections (0069) ----------------
/**
 * A course's sections, in order. Null when they cannot be read, which is a
 * database without 0069: the screens then offer no sections at all, and say
 * which file adds them.
 */
export async function listSections(courseId: string): Promise<CourseSection[] | null> {
  const { data, error } = await db()
    .from("course_sections")
    .select("*")
    .eq("course_id", courseId)
    .order("position")
    .order("created_at")
    .order("id");
  return error ? null : ((data as CourseSection[] | null) ?? []);
}

function sectionError(error: { message: string }): Error {
  return /duplicate key|23505/i.test(error.message)
    ? new Error("This course already has a section with that name.")
    : dbError(error);
}

export async function addSection(courseId: string, name: string, position: number): Promise<CourseSection> {
  const next = name.trim();
  if (!next) throw new Error("A section needs a name.");
  const { data, error } = await db()
    .from("course_sections")
    .insert({ course_id: courseId, name: next, position })
    .select()
    .single();
  if (error) throw sectionError(error);
  return data as CourseSection;
}

export async function renameSection(id: string, name: string): Promise<void> {
  const next = name.trim();
  if (!next) throw new Error("A section needs a name.");
  const { error } = await db().from("course_sections").update({ name: next }).eq("id", id);
  if (error) throw sectionError(error);
}

/** Its students stay on the roster and on their teams, in no section. */
export async function removeSection(id: string): Promise<void> {
  const { error } = await db().from("course_sections").delete().eq("id", id);
  if (error) throw dbError(error);
}

/** Put students in a section, or in none. Their teams are not touched. */
export async function setStudentsSection(studentIds: string[], sectionId: string | null): Promise<void> {
  for (let i = 0; i < studentIds.length; i += 200) {
    const { error } = await db()
      .from("students")
      .update({ section_id: sectionId })
      .in("id", studentIds.slice(i, i + 200));
    if (error) throw dbError(error);
  }
}

// ---------------- activities (one per week) ----------------
export async function listActivities(courseId: string): Promise<Activity[]> {
  return selectAll<Activity>((from, to) =>
    db().from("activities").select("*").eq("course_id", courseId)
      .order("week", { nullsFirst: false }).order("position").order("id")
      .range(from, to),
  );
}
export async function createActivity(input: {
  courseId: string; week: number; title: string; topic?: string; datesLabel?: string;
  resubmitMode?: "team" | "individual" | "choice"; sourceText?: string; position?: number;
  /**
   * When students may see it. Set on the INSERT, never on a follow-up write:
   * the column default is NULL, NULL means visible, so an activity created
   * without it is in front of the whole class for the length of a round trip —
   * and stays there permanently if that second write fails.
   */
  opensAt?: string | null;
}): Promise<Activity> {
  return unwrap(
    await db().from("activities").insert({
      course_id: input.courseId,
      week: input.week,
      title: input.title,
      topic: input.topic || null,
      dates_label: input.datesLabel || null,
      resubmit_mode: input.resubmitMode || "team",
      source_text: input.sourceText || null,
      position: input.position ?? input.week,
      opens_at: input.opensAt ?? null,
    }).select().single(),
  );
}
export async function updateActivity(id: string, patch: Partial<Activity>): Promise<void> {
  const { error } = await db().from("activities").update(patch).eq("id", id);
  if (error) throw dbError(error);
}
export async function deleteActivity(id: string): Promise<void> {
  const { error } = await db().from("activities").delete().eq("id", id);
  if (error) throw dbError(error);
}

// ---------------- team sets / teams / membership ----------------
export async function listTeamSets(courseId: string): Promise<TeamSet[]> {
  const sets = await selectAll<TeamSet>((from, to) =>
    db().from("team_sets").select("*").eq("course_id", courseId)
      .order("created_at").order("id")
      .range(from, to),
  );
  // An individual video activity's students, one "team" each (0072): the
  // database's own bookkeeping, not teams to list, switch to or re-form.
  return sets.filter((s) => !s.solo);
}
export async function createTeamSet(input: {
  courseId: string;
  /** The first activity it is for (0068), when there is one. */
  activityId?: string | null;
  /** For chosen activities and projects, not the class (0073). */
  own?: boolean;
  name?: string;
  teamSize?: number | null;
  /** Students choose their own teams on it (0075), until then or until it is closed. */
  picks?: { closesAt: string | null };
}): Promise<TeamSet> {
  const { data, error } = await db().from("team_sets").insert({
    course_id: input.courseId,
    activity_id: input.activityId ?? null,
    // Only when it is: a database without 0073 has no such column.
    ...(input.own ? { own: true } : {}),
    name: input.name || null,
    team_size: input.teamSize ?? null,
    ...(input.picks ? { picking: "open", picks_close_at: input.picks.closesAt } : {}),
  }).select().single();
  if (error) {
    if (input.picks && /\bpick(ing|s_close_at)\b/.test(error.message)) {
      throw new Error(
        "Letting students choose their teams needs supabase/migrations/0075_students_pick_teams.sql. Run it in the Supabase SQL editor.",
      );
    }
    if (input.own && /\bown\b/.test(error.message)) {
      throw new Error(
        "Teams for chosen activities and projects need supabase/migrations/0073_project_teams.sql. Run it in the Supabase SQL editor.",
      );
    }
    throw dbError(error);
  }
  return data as TeamSet;
}
/**
 * Removes the set, its teams and their memberships (FK cascade). Any team-level
 * results recorded against those teams go with them — callers must say so.
 */
export async function deleteTeamSet(id: string): Promise<void> {
  const { error } = await db().from("team_sets").delete().eq("id", id);
  if (error) throw dbError(error);
}

/**
 * The set the class is using now.
 *
 * The course says, once 0045 is in. Before it — or when the set it named has
 * been deleted — the first whole-session set, the database's own pick
 * (default_team_set). Never a set made for chosen activities and projects
 * (0068, 0073): those are their teams, not the class's. Faculty and student both go
 * through here, so the two can never be looking at different sets.
 */
export function currentSetOf(
  course: Pick<Course, "current_team_set_id">,
  sets: TeamSet[],
): TeamSet | null {
  const chosen = course.current_team_set_id
    ? sets.find((s) => s.id === course.current_team_set_id)
    : undefined;
  return chosen ?? sets.find(isClassSet) ?? null;
}

/** A set made for the whole class, not for chosen activities and projects (0068, 0073). */
export function isClassSet(s: Pick<TeamSet, "activity_id" | "own">): boolean {
  return s.activity_id == null && !s.own;
}

/**
 * The course's chosen set id, read fresh — for a write path that must land on
 * the set in use NOW, not the one a screen loaded earlier. Null on a database
 * without 0045, where currentSetOf falls back on its own.
 */
export async function currentSetIdOf(courseId: string): Promise<string | null> {
  const { data, error } = await db().from("courses").select("current_team_set_id").eq("id", courseId).limit(1);
  if (error) return null;
  return ((data as { current_team_set_id: string | null }[] | null)?.[0]?.current_team_set_id) ?? null;
}

/**
 * A name for a new set that no set on the course already has: "New Set", then
 * "New Set 2". Two pills both reading "New Set" is the confusion this name is
 * meant to end.
 */
export function freshSetName(sets: Pick<TeamSet, "name">[], base = "New Set"): string {
  const taken = new Set(sets.map((s) => (s.name ?? "").trim().toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** Make this the set the class uses — the assistant, the check-in sheet, students. */
export async function setCurrentTeamSet(courseId: string, setId: string): Promise<void> {
  const { error } = await db().from("courses").update({ current_team_set_id: setId }).eq("id", courseId);
  if (error) {
    if (/current_team_set_id/.test(error.message)) {
      throw new Error(
        "Choosing which team set is in use needs supabase/migrations/0045_activity_rosters.sql — " +
          "run it in the Supabase SQL editor.",
      );
    }
    throw dbError(error);
  }
}

/**
 * Give an activity teams of its own (0068), or hand it back to the class's
 * with null. Once something is recorded on it, its frozen teams win whatever
 * this says.
 */
export async function setActivityTeamSet(activityId: string, setId: string | null): Promise<void> {
  const { error } = await db().from("activities").update({ team_set_id: setId }).eq("id", activityId);
  if (error) {
    if (/team_set_id/.test(error.message)) {
      throw new Error(
        "Teams for one activity need supabase/migrations/0068_activity_teams.sql — " +
          "run it in the Supabase SQL editor.",
      );
    }
    throw dbError(error);
  }
}

export async function renameTeamSet(id: string, name: string): Promise<void> {
  const { error } = await db().from("team_sets").update({ name }).eq("id", id);
  if (error) throw dbError(error);
}

export async function setTeamSetLocked(id: string, locked: boolean): Promise<void> {
  const { error } = await db().from("team_sets").update({ locked }).eq("id", id);
  if (error) throw dbError(error);
}
export async function setTeamSetSize(id: string, teamSize: number): Promise<void> {
  const { error } = await db().from("team_sets").update({ team_size: teamSize }).eq("id", id);
  if (error) throw dbError(error);
}

/** Teams of a set with their members resolved, ordered. */
export async function listTeams(teamSetId: string, roster: Student[]): Promise<TeamWithMembers[]> {
  const teams = await selectAll<Team>((from, to) =>
    db().from("teams").select("*").eq("team_set_id", teamSetId)
      .order("position").order("id")
      .range(from, to),
  );
  if (!teams.length) return [];
  const links = await selectAllIn<{ team_id: string; student_id: string }>(
    teams.map((t) => t.id),
    (chunk, from, to) =>
      db().from("team_members").select("team_id,student_id")
        .in("team_id", chunk).order("team_id").order("student_id")
        .range(from, to),
  );
  const byId = new Map(roster.map((s) => [s.id, s]));
  return teams.map((t) => ({
    ...t,
    members: links
      .filter((l) => l.team_id === t.id)
      .map((l) => byId.get(l.student_id))
      .filter((s): s is Student => Boolean(s))
      .sort((a, b) => a.position - b.position),
  }));
}
export async function createTeam(
  teamSetId: string, name: string, position: number,
): Promise<Team> {
  return unwrap(
    await db().from("teams").insert({ team_set_id: teamSetId, name, position }).select().single(),
  );
}
export async function renameTeam(id: string, name: string): Promise<void> {
  const { error } = await db().from("teams").update({ name }).eq("id", id);
  if (error) throw dbError(error);
}
export async function deleteTeam(id: string): Promise<void> {
  const { error } = await db().from("teams").delete().eq("id", id);
  if (error) throw dbError(error);
}
export async function deleteTeamsOfSet(teamSetId: string): Promise<void> {
  const { error } = await db().from("teams").delete().eq("team_set_id", teamSetId);
  if (error) throw dbError(error);
}
/** Move students into a team (or out to unassigned when teamId is null). */
export async function moveStudents(
  studentIds: string[], teamId: string | null, teamIdsInSet: string[],
): Promise<void> {
  if (!studentIds.length) return;
  const sb = db();
  if (teamIdsInSet.length) {
    const { error } = await sb.from("team_members").delete()
      .in("student_id", studentIds).in("team_id", teamIdsInSet);
    if (error) throw dbError(error);
  }
  if (teamId) {
    const { error } = await sb.from("team_members")
      .insert(studentIds.map((student_id) => ({ team_id: teamId, student_id })));
    if (error) throw dbError(error);
  }
}
/**
 * How many recorded results are attached to this set's teams. Re-forming teams
 * deletes the team rows, and check_in_results.team_id cascades — so this is what
 * a re-form would destroy.
 */
/** Recorded results for ONE team — what a per-team delete would cascade away. */
export async function countOneTeamResults(teamId: string): Promise<number> {
  const [results, projects] = await Promise.all([
    countAll(
      db().from("check_in_results").select("id", { count: "exact", head: true })
        .eq("team_id", teamId).neq("status", "none"),
    ),
    countProjectGradings([teamId]),
  ]);
  return results + projects;
}

/**
 * Project grades (0059) on these teams — each grader's go at one, done or not.
 * A deleted team takes them with it, so the counts that warn before a team
 * delete include them, as recorded team scores. A database without 0059 has
 * none to lose.
 */
async function countProjectGradings(teamIds: string[]): Promise<number> {
  if (!teamIds.length) return 0;
  try {
    return await countAllIn(teamIds, (chunk) =>
      db().from("project_gradings").select("slot", { count: "exact", head: true }).in("team_id", chunk),
    );
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    if (/project_gradings/.test(m) && /does not exist|schema cache|could not find/i.test(m)) return 0;
    throw e;
  }
}

/**
 * Check-in sheet marks for ONE team (0016) — the other thing a team delete
 * cascades away. Separate from the results above because the sheet writes its
 * own table.
 */
export async function countOneTeamMarks(teamId: string): Promise<number> {
  return countAll(
    db().from("tutorial_marks").select("id", { count: "exact", head: true }).eq("team_id", teamId),
  );
}

export async function countTeamResults(teamSetId: string): Promise<number> {
  const teams = await selectAll<{ id: string }>((from, to) =>
    db().from("teams").select("id").eq("team_set_id", teamSetId).order("id").range(from, to),
  );
  if (!teams.length) return 0;
  const ids = teams.map((t) => t.id);
  const [results, projects] = await Promise.all([
    countAllIn(ids, (chunk) =>
      db().from("check_in_results").select("id", { count: "exact", head: true })
        .in("team_id", chunk).neq("status", "none"),
    ),
    countProjectGradings(ids),
  ]);
  return results + projects;
}

/** Replace a set's teams with evenly-sized ones built from the roster. */
export async function autoFormTeams(
  teamSetId: string, roster: Student[], size: number,
): Promise<void> {
  await deleteTeamsOfSet(teamSetId);
  // Team 1, Team 2. There was a list of cell-biology names here — Helix,
  // Ribosome, Vesicle — and they read well on a design mock and badly in a room:
  // a TF calling out a team, an instructor reading a roster, and a CSV of team
  // NUMBERS all want the number, and nobody could tell whether Golgi came before
  // or after Plasmid. Renaming one to something meaningful is still there for
  // anyone who wants it; it is just no longer the default nobody chose.
  const chunks: Student[][] = [];
  for (let i = 0; i < roster.length; i += size) chunks.push(roster.slice(i, i + size));
  for (let i = 0; i < chunks.length; i++) {
    const team = await createTeam(teamSetId, `Team ${i + 1}`, i);
    await moveStudents(chunks[i].map((s) => s.id), team.id, []);
  }
}

interface TeamStintRow {
  student_id: string;
  team_id: string;
  team_name: string;
  set_id: string;
  set_name: string | null;
  joined_at: string;
  left_at: string | null;
}

export async function loadTeamStints(courseId: string): Promise<TeamStint[]> {
  const rows = await selectAll<TeamStintRow>((from, to) =>
    db().from("team_stints").select("student_id,team_id,team_name,set_id,set_name,joined_at,left_at")
      .eq("course_id", courseId)
      .order("joined_at").order("id")
      .range(from, to),
  );
  return rows.map((r) => ({
    studentId: r.student_id,
    teamId: r.team_id,
    teamName: r.team_name,
    setId: r.set_id,
    setName: r.set_name,
    joinedAt: new Date(r.joined_at),
    leftAt: r.left_at ? new Date(r.left_at) : null,
  }));
}

// ---------------- check-ins ----------------
export async function listCheckIns(activityIds: string[]): Promise<CheckIn[]> {
  if (!activityIds.length) return [];
  const rows = await selectAllIn<CheckIn>(activityIds, (chunk, from, to) =>
    db().from("check_ins").select("*").in("activity_id", chunk)
      .order("position").order("id")
      .range(from, to),
  );
  // Chunking the id list splits the query, so the server's ordering only holds
  // within a chunk. Callers were handed one list ordered by position; keep that.
  return rows.sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
export async function createCheckIn(input: {
  activityId: string; label: string; kind: CheckInKind; phase?: string;
  scale?: CheckInScale; maxPoints?: number | null; position?: number;
}): Promise<CheckIn> {
  return unwrap(
    await db().from("check_ins").insert({
      activity_id: input.activityId,
      label: input.label,
      kind: input.kind,
      phase: input.phase || "Readiness",
      scale: input.scale || "points",
      max_points: input.scale === "ci" ? null : (input.maxPoints ?? 10),
      position: input.position ?? 0,
    }).select().single(),
  );
}
export async function deleteCheckIn(id: string): Promise<void> {
  const { error } = await db().from("check_ins").delete().eq("id", id);
  if (error) throw dbError(error);
}
export async function setCheckInsPosted(ids: string[], posted: boolean): Promise<void> {
  if (!ids.length) return;
  const { error } = await db().from("check_ins").update({ posted }).in("id", ids);
  if (error) throw dbError(error);
}

// ---------------- results (gradebook cells) ----------------
/**
 * Everything about a result EXCEPT the bulk text.
 *
 * `text` is a student's whole written answer, `transcription` is a whole
 * recording turned into words, and `files` is a JSON blob. Together they are
 * nearly all of a row's width — and the faculty app reads none of them off this
 * list. It reads status, score, whose it is, and when.
 *
 * That matters because this list is re-read by FacultyApp.refresh(), which is
 * wired to onChanged and so fires after every rubric pick, every release, every
 * note save and every visibility toggle. Sending a term of written answers down
 * the wire so a screen can count how many people have handed in is the widest
 * thing this app does, and it did it on a keystroke's worth of provocation.
 *
 * Anything that genuinely needs a student's words fetches that one submission
 * when it opens it, which is the only moment it could display them anyway.
 */
const RESULT_COLS =
  "id,check_in_id,subject_type,student_id,team_id,status,score,is_ci,ci_met," +
  "flagged,feedback,submitted_at,updated_at,transcription_state";

export type ResultRow = Omit<CheckInResult, "text" | "transcription" | "files">;

export async function listResults(checkInIds: string[]): Promise<ResultRow[]> {
  if (!checkInIds.length) return [];
  return selectAllIn<ResultRow>(checkInIds, (chunk, from, to) =>
    // Cast because select() with a runtime string cannot be typed from the
    // literal; RESULT_COLS above is the definition of what comes back.
    db().from("check_in_results").select(RESULT_COLS).in("check_in_id", chunk)
      .order("id")
      .range(from, to) as unknown as PagedRead<ResultRow>,
  );
}

/** The full row, text and all, for the one caller that renders a person's words. */
export async function listResultsFull(checkInIds: string[]): Promise<CheckInResult[]> {
  if (!checkInIds.length) return [];
  return selectAllIn<CheckInResult>(checkInIds, (chunk, from, to) =>
    db().from("check_in_results").select("*").in("check_in_id", chunk).order("id").range(from, to),
  );
}
/**
 * Save one cell, keyed by (check_in, subject).
 *
 * Deliberately find-then-write rather than upsert: the uniqueness of a cell is
 * enforced by PARTIAL indexes (…where subject_type = 'student'), and Postgres
 * cannot infer a partial index as an ON CONFLICT arbiter without its predicate,
 * which PostgREST cannot express. Two round trips, but correct.
 */
export async function saveResult(input: {
  checkInId: string;
  subject: { type: "student"; id: string } | { type: "team"; id: string };
  status: ResultStatus;
  score?: number | null;
  isCi?: boolean;
  text?: string | null;
  transcription?: string | null;
  transcriptionState?: "none" | "auto" | "confirmed";
  flagged?: boolean;
}): Promise<CheckInResult> {
  const sb = db();
  const isStudent = input.subject.type === "student";

  // An UPDATE must carry ONLY what the caller supplied. This used to send a
  // full row with `?? null` defaults for everything omitted, so any caller that
  // did not mention `score` silently erased a released grade — and the same for
  // flagged, transcription and is_ci. Two live callers pass an incomplete set,
  // which made re-saving a submission wipe the mark on it.
  const patch: Record<string, unknown> = {
    status: input.status,
    updated_at: new Date().toISOString(),
  };
  if (input.score !== undefined) patch.score = input.score;
  if (input.isCi !== undefined) patch.is_ci = input.isCi;
  if (input.text !== undefined) patch.text = input.text;
  if (input.transcription !== undefined) patch.transcription = input.transcription;
  if (input.transcriptionState !== undefined) patch.transcription_state = input.transcriptionState;
  if (input.flagged !== undefined) patch.flagged = input.flagged;

  // A new row still wants the full shape, so the columns land at their defaults
  // rather than as nulls the readers would have to cope with.
  const fields = {
    status: input.status,
    score: input.score ?? null,
    is_ci: input.isCi ?? false,
    text: input.text ?? null,
    transcription: input.transcription ?? null,
    transcription_state: input.transcriptionState ?? "none",
    flagged: input.flagged ?? false,
    updated_at: new Date().toISOString(),
  };

  const existing = unwrap(
    await sb.from("check_in_results").select("id")
      .eq("check_in_id", input.checkInId)
      .eq(isStudent ? "student_id" : "team_id", input.subject.id)
      .limit(1),
  ) as { id: string }[] ?? [];

  if (existing.length) {
    return unwrap(
      await sb.from("check_in_results").update(patch).eq("id", existing[0].id)
        .select().single(),
    );
  }
  return unwrap(
    await sb.from("check_in_results").insert({
      check_in_id: input.checkInId,
      subject_type: input.subject.type,
      student_id: isStudent ? input.subject.id : null,
      team_id: isStudent ? null : input.subject.id,
      ...fields,
    }).select().single(),
  );
}
/**
 * Give every named student a row on this check-in, for a half that is answered
 * on another platform.
 *
 * Grading reads the people who handed something in, which is the right rule
 * everywhere a hand-in is what happens — and no rule at all on an Amplify
 * individual half, where nothing is ever handed in here and the marker is
 * reading the answers on Amplify. Without a row there is nothing for a mark to
 * be filed against, so the screen shows an empty class and the half cannot be
 * graded at all.
 *
 * The rows go in at "submitted", and that is not a fiction: the work IS in,
 * it is on Amplify, and the marker is looking at it. Everything downstream
 * reads that word to mean "there is something here to mark" — the progress
 * bar, the release list, the class counter — so an empty row would have shown
 * a class of eighty as nobody having handed in, next to a screen listing all
 * eighty as ready. submitted_at stays null, because no hand-in happened HERE
 * and a date would be inventing one.
 *
 * Only the missing ones, so this is safe to run whenever the screen opens.
 */
export async function openResultsFor(
  checkInId: string,
  studentIds: string[],
): Promise<number> {
  if (!studentIds.length) return 0;
  const sb = db();
  const existing = await selectAllIn<{ student_id: string | null }>(
    studentIds,
    (chunk, from, to) =>
      sb.from("check_in_results").select("student_id")
        .eq("check_in_id", checkInId).in("student_id", chunk)
        .order("student_id").range(from, to),
  );
  const have = new Set(existing.map((r) => r.student_id));
  const missing = studentIds.filter((id) => !have.has(id));
  if (!missing.length) return 0;

  const { error } = await sb.from("check_in_results").insert(
    missing.map((student_id) => ({
      check_in_id: checkInId,
      subject_type: "student",
      student_id,
      team_id: null,
      status: "submitted",
    })),
  );
  // 23505 = unique_violation against uniq_result_student (0001). Somebody else
  // opened the same screen, or the student opened their own work, in the
  // moment between the read above and this write — and the row existing is the
  // whole of what this function wanted. Two graders on one activity is a
  // normal Tuesday, and an error banner over a screen that is working is not.
  if (error && !/duplicate key|23505/i.test(error.message)) throw dbError(error);
  return missing.length;
}

export async function deleteResult(id: string): Promise<void> {
  const { error } = await db().from("check_in_results").delete().eq("id", id);
  if (error) throw dbError(error);
}
