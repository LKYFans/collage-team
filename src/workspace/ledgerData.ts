// What the ledger's screens read (0074): every row for one student, one team
// or the whole class, with the prompts and replies they point at in full. The
// ledger is read whole, not a page at a time, because its screens count, search
// and group it. ledgerView.ts turns what this returns into rows.

import { selectAll, selectAllIn } from "@/checkins/data";
import { settleLedger, type LedgerWho } from "./data";
import { db } from "./db";
import { readLedgerRow, type LedgerEvent, type LedgerRow } from "./ledger";
import type { AiMessage } from "./types";

export { loadShareShots, type Seen } from "./tabShots";

/** Whose rows: a student's, a team's, or everybody's on the project. */
export type LedgerScope = LedgerWho | "all";

const EVENT = "id,occurred_at,student_id,team_id,team_name,block_id,block_title,session_id,kind,detail,message_id";

/** Every row in scope, oldest first. */
export async function loadLedgerEvents(projectId: string, who: LedgerScope): Promise<LedgerEvent[]> {
  const rows = await selectAll<LedgerRow>((from, to) => {
    let query = db().from("ledger_events").select(EVENT).eq("project_id", projectId);
    if (who !== "all") query = "student" in who ? query.eq("student_id", who.student) : query.eq("team_id", who.team);
    return query.order("occurred_at").order("id").range(from, to);
  });
  return rows.map(readLedgerRow);
}

/** The whole of every prompt and reply these rows are about, by its id. */
export async function loadLedgerMessages(events: LedgerEvent[]): Promise<Map<number, AiMessage>> {
  const ids = events.flatMap((e) => (e.messageId === null ? [] : [String(e.messageId)]));
  const messages = await selectAllIn<AiMessage>(ids, (chunk, from, to) =>
    db().from("ai_messages").select("*").in("id", chunk).order("id").range(from, to),
  );
  return new Map(messages.map((m) => [m.id, m]));
}

export interface Ledger {
  /** Oldest first. */
  events: LedgerEvent[];
  messages: Map<number, AiMessage>;
}

/** A ledger as it is now: typing nobody has logged yet is logged first. */
export async function loadLedgerWhole(projectId: string, who: LedgerScope): Promise<Ledger> {
  await settleLedger(projectId);
  const events = await loadLedgerEvents(projectId, who);
  return { events, messages: await loadLedgerMessages(events) };
}
