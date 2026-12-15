// The idea board on the dev database (migration 0075), under RLS. A step is a
// plain insert: the database stamps who took it and when, and only a member
// of the team may add one. Reads are the team's and its course's staff's.
// Nothing here can change or remove a step; the database refuses both.

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabase } from "@/lib/supabaseClient";
import { TraceAccessError } from "../trace/data";
import { COLUMNS, personOf, rowsOf, type CourseRow, type RosterRow } from "../trace/supabase/rows";
import { signedInStudent } from "../trace/supabase/student";
import { bodyOf, eventOf, type BoardEvent, type BoardStep } from "./board";
import { BoardAccessError, BoardNotInstalledError, type BoardView, type IdeaBoardData } from "./data";

export interface BoardRow {
  id: string;
  team_id: string;
  seq: number | string;
  student_id: string | null;
  at: string;
  kind: string;
  body: unknown;
}

const STEP = "id,team_id,seq,student_id,at,kind,body";

/** A row as a step, or null for one this build doesn't understand. */
export function stepOf(r: BoardRow): BoardStep | null {
  const event = eventOf(r.kind, r.body);
  if (!event) return null;
  return { id: r.id, seq: Number(r.seq), at: new Date(r.at).toISOString(), by: r.student_id, event };
}

const MISSING = /idea_board_events/;
const GONE = /does not exist|schema cache|could not find/i;

async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof TraceAccessError) throw new BoardAccessError(e.message);
    const m = String((e as Error)?.message ?? e);
    if (MISSING.test(m) && GONE.test(m)) throw new BoardNotInstalledError();
    if (/row-level security|permission denied|your own team's board/i.test(m)) throw new BoardAccessError("You can only add to your own team's board.");
    throw e;
  }
}

export interface SupabaseBoardOptions {
  client?: () => SupabaseClient;
  /** Which enrolment, for a student on more than one course (a roster id). */
  studentId?: string | null;
}

export function createSupabaseBoards(opts: SupabaseBoardOptions = {}): IdeaBoardData {
  const db = opts.client ?? requireSupabase;
  let watchers = 0;

  const stepsOf = async (teamId: string, afterSeq = 0): Promise<BoardStep[]> => {
    const out: BoardStep[] = [];
    // Pages of 1000, PostgREST's default cap, until a short one.
    for (let from = 0; ; from += 1000) {
      const rows = await rowsOf<BoardRow[]>(
        db().from("idea_board_events").select(STEP).eq("team_id", teamId).gt("seq", afterSeq).order("seq").range(from, from + 999),
      );
      for (const r of rows) {
        const s = stepOf(r);
        if (s) out.push(s);
      }
      if (rows.length < 1000) return out;
    }
  };

  return {
    myBoard: () =>
      guard(async () => {
        const me = await signedInStudent(db(), opts.studentId ?? undefined, "Only students have a Workspace.");
        const steps = await stepsOf(me.team.id);
        return {
          team: { id: me.team.id, name: me.team.name, course: me.course.code ?? "" },
          people: me.roster.map(personOf),
          me: me.student.id,
          steps,
        } satisfies BoardView;
      }),

    teamBoard: (teamId) =>
      guard(async () => {
        const c = db();
        const team = await rowsOf<{ id: string; name: string; team_set_id: string } | null>(
          c.from("teams").select("id,name,team_set_id").eq("id", teamId).maybeSingle(),
        );
        if (!team) throw new BoardAccessError("You don't teach this team.");
        const set = await rowsOf<{ course_id: string } | null>(c.from("team_sets").select("course_id").eq("id", team.team_set_id).maybeSingle());
        const course = set
          ? await rowsOf<CourseRow | null>(c.from("courses").select(COLUMNS.course).eq("id", set.course_id).maybeSingle())
          : null;
        const ids = (await rowsOf<{ student_id: string }[]>(c.from("team_members").select("student_id").eq("team_id", teamId))).map((m) => m.student_id);
        const roster = ids.length
          ? await rowsOf<RosterRow[]>(c.from("students").select(COLUMNS.roster).in("id", ids).order("position").order("id"))
          : [];
        const steps = await stepsOf(teamId);
        return { team: { id: team.id, name: team.name, course: course?.code ?? "" }, people: roster.map(personOf), me: null, steps } satisfies BoardView;
      }),

    stepsAfter: (teamId, afterSeq) => guard(() => stepsOf(teamId, afterSeq)),

    add: (teamId, event: BoardEvent) =>
      guard(async () => {
        const row = await rowsOf<BoardRow>(
          db().from("idea_board_events").insert({ team_id: teamId, kind: event.kind, body: bodyOf(event) }).select(STEP).single(),
        );
        const step = stepOf(row);
        if (!step) throw new Error("The board didn't take that step.");
        return step;
      }),

    watch(teamId, onChange, onLive) {
      // Its own topic per watcher, so closing one screen's channel doesn't deafen another's.
      const channel = db()
        .channel(`board:${teamId}:${++watchers}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "idea_board_events", filter: `team_id=eq.${teamId}` }, () => onChange())
        // SUBSCRIBED can come before the database's changes are flowing (on a
        // cold start, seconds before); this is the server saying they are.
        .on("system", {}, (p: { extension?: string; status?: string }) => {
          if (p?.extension === "postgres_changes" && p?.status === "ok") onLive?.();
        })
        .subscribe();
      return () => {
        void db().removeChannel(channel);
      };
    },
  };
}
