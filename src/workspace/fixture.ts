// The idea board with no database: the Trace demo course's teams, in memory,
// for NEXT_PUBLIC_TRACE_DATA unset (the default) and the tests. Team Alpha
// (Bilal A., Mei L., Sam O.) has already spent a morning on its board, so the
// teaching team's replay has something to play; Bilal has his three votes
// left, so the student side has something to do. Lasts until the page reloads.

import { fixtureStore, type RawStore } from "../trace/fixture";
import { effectiveSteps, PARKED, IDEAS, type BoardEvent, type BoardStep } from "./board";
import { BoardAccessError, type BoardPerson, type BoardView, type IdeaBoardData } from "./data";

export interface BoardIdentity {
  role: "student" | "staff";
  personId: string;
}

type Seed = [at: string, by: string, event: BoardEvent];

const add = (note: string, text: string, col = IDEAS): BoardEvent => ({ kind: "add", note, col, text });
const move = (note: string, col: string, index: number): BoardEvent => ({ kind: "move", note, col, index });
const vote = (note: string): BoardEvent => ({ kind: "vote", note, on: true });

/** Tuesday morning, a week before the fixture's today (2027-02-24). */
const t = (hm: string) => `2027-02-16T${hm}:00Z`;

export const ALPHA_SEED: Seed[] = [
  [t("10:02"), "so", add("n-a", "AI may add support work, not cut it")],
  [t("10:05"), "ml", add("n-e", "Only one interview so far, and it was a friend")],
  [t("10:07"), "ml", add("n-d", "What if customers game the resolution count?")],
  [t("10:09"), "so", add("n-f", "Nothing supports the 2028 date")],
  [t("10:11"), "ba", add("n-c", "We never define a “resolution”")],
  [t("10:12"), "so", add("n-g", "The seat prices we quote are from 2023")],
  [t("10:14"), "ba", add("n-h", "Intercom already prices per resolution. What did they learn?")],
  [t("10:16"), "ml", add("n-i", "Small teams might leave if the bill swings month to month")],
  [t("10:18"), "so", add("n-j", "Ask Zendesk sales directly?")],
  [t("10:21"), "ml", { kind: "column", col: "c-ev", name: "Evidence gaps" }],
  [t("10:21"), "ml", move("n-e", "c-ev", 0)],
  [t("10:22"), "so", move("n-f", "c-ev", 1)],
  [t("10:23"), "so", move("n-g", "c-ev", 2)],
  [t("10:26"), "ba", { kind: "column", col: "c-df", name: "Definitions" }],
  [t("10:26"), "ba", move("n-c", "c-df", 0)],
  [t("10:27"), "ba", move("n-d", "c-df", 1)],
  [t("10:29"), "ml", { kind: "column", col: "c-mk", name: "Market" }],
  [t("10:29"), "ml", move("n-h", "c-mk", 0)],
  [t("10:30"), "ml", move("n-i", "c-mk", 1)],
  [t("10:33"), "so", move("n-j", PARKED, 0)],
  [t("10:34"), "so", { kind: "why", note: "n-j", text: "They won’t talk to students" }],
  [t("10:38"), "ml", vote("n-c")],
  [t("10:38"), "ml", vote("n-e")],
  [t("10:39"), "ml", vote("n-a")],
  [t("10:41"), "so", vote("n-c")],
  [t("10:42"), "so", vote("n-f")],
  [t("10:44"), "ba", { kind: "rename", col: "c-mk", name: "What the market says" }],
];

export interface FixtureBoardOptions {
  /** The Trace demo store, for the teams and who is on them. */
  store?: RawStore;
  /** Steps already on each team's board. Default: Team Alpha's morning. */
  seed?: Record<string, Seed[]>;
  /** The clock new steps are stamped with. */
  now?: () => string;
}

/** One shared in-memory "database" per store, as a real one would be. */
export function createFixtureBoards(opts: FixtureBoardOptions = {}) {
  const store = opts.store ?? fixtureStore();
  const now = opts.now ?? (() => new Date().toISOString());
  const boards = new Map<string, BoardStep[]>();
  const listeners = new Map<string, Set<() => void>>();
  let seq = 0;

  for (const [teamId, seeds] of Object.entries(opts.seed ?? { alpha: ALPHA_SEED })) {
    boards.set(
      teamId,
      // Only what would have been recorded: a seed step that changes nothing is dropped.
      effectiveSteps(seeds.map(([at, by, event], i) => ({ id: `${teamId}-s${i + 1}`, seq: ++seq, at, by, event }))),
    );
  }

  const stepsOf = (teamId: string) => boards.get(teamId) ?? [];

  return {
    store,
    for(as: BoardIdentity): IdeaBoardData {
      const teamOfStudent = () => {
        const team = store.teams.find((x) => x.members.some((m) => m.id === as.personId));
        if (as.role !== "student" || !team) throw new BoardAccessError("You're not on a team yet.");
        return team;
      };
      const viewOf = (team: RawStore["teams"][number], me: string | null): BoardView => {
        const course = store.courses.find((c) => c.id === team.courseId);
        const people: BoardPerson[] = team.members.map((m) => ({ id: m.id, name: m.name, initials: m.initials, ...(m.tint ? { tint: m.tint } : {}) }));
        return { team: { id: team.id, name: team.name, course: course?.code ?? "" }, people, me, steps: [...stepsOf(team.id)] };
      };
      const readable = (teamId: string) => {
        const team = store.teams.find((x) => x.id === teamId);
        if (!team) throw new BoardAccessError();
        if (as.role === "staff") {
          const staff = store.staff.find((s) => s.id === as.personId);
          if (!staff?.courseIds.includes(team.courseId)) throw new BoardAccessError("You don't teach this team.");
        } else if (!team.members.some((m) => m.id === as.personId)) {
          throw new BoardAccessError();
        }
        return team;
      };

      return {
        async myBoard() {
          const team = teamOfStudent();
          return viewOf(team, as.personId);
        },
        async teamBoard(teamId) {
          const team = readable(teamId);
          if (as.role !== "staff") throw new BoardAccessError();
          return viewOf(team, null);
        },
        async stepsAfter(teamId, afterSeq) {
          readable(teamId);
          return stepsOf(teamId).filter((s) => s.seq > afterSeq);
        },
        async add(teamId, event) {
          const team = teamOfStudent();
          if (team.id !== teamId) throw new BoardAccessError("You can only add to your own team's board.");
          const step: BoardStep = { id: `${teamId}-s${seq + 1}`, seq: ++seq, at: now(), by: as.personId, event };
          // Recorded even when it changes nothing, as the database would: the board plays it as a no-op.
          boards.set(teamId, [...stepsOf(teamId), step]);
          listeners.get(teamId)?.forEach((f) => f());
          return step;
        },
        watch(teamId, onChange, onLive) {
          let set = listeners.get(teamId);
          if (!set) listeners.set(teamId, (set = new Set()));
          set.add(onChange);
          // In memory, it hears from the start; still told after the caller returns, as a database would.
          if (onLive) queueMicrotask(onLive);
          return () => set!.delete(onChange);
        },
      };
    },
  };
}
