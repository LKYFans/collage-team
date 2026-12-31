// What a turn of a student's Claude chat reads and writes in Supabase (0074).
//
// Two calls, each needing two things at once: the student's own token, which
// says whose chat it is, and the server's secret, which says the call comes from
// here and not from their browser. Neither is enough alone, so a student can't
// record a reply Claude never gave, and this server can't write in anybody's
// name but the one who is asking. It is why the route needs no service-role key.

import { createClient } from "@supabase/supabase-js";
import type { AiMessage } from "@/workspace/types";
import type { Asked, TurnContext, TurnLedger } from "./workspaceChatHandle";

interface ContextRow {
  student_id: string;
  sent: number;
  first_at: string | null;
  history: { role: "user" | "assistant"; content: string }[];
}

interface Failure {
  code: string;
  message: string;
}

/** The database's own refusals (PT403, PT409, PT503) are written to be read; anything else is a fault. */
function refusal(status: number, error: Failure): { ok: false; status: number; error: string } {
  if (status === 401) {
    return { ok: false, status, error: "Your sign-in has expired. Reload the page and sign in again." };
  }
  const said = /^PT(\d{3})$/.exec(error.code);
  if (said) return { ok: false, status: Number(said[1]), error: error.message };
  if (error.code === "PGRST202") {
    return {
      ok: false,
      status: 503,
      error: "This database has no workspaces yet — run supabase/migrations/0074_workspaces_ledger.sql in the Supabase SQL editor.",
    };
  }
  throw new Error(`${error.code}: ${error.message}`);
}

export function supabaseTurnLedger(url: string, anonKey: string, secret: string): TurnLedger {
  const as = (token: string) =>
    createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

  return {
    async context(token, blockId): Promise<Asked<TurnContext>> {
      const { data, error, status } = await as(token).rpc("ai_turn_context", { secret, bid: blockId });
      if (error) return refusal(status, error);
      const row = data as ContextRow;
      return {
        ok: true,
        value: {
          studentId: row.student_id,
          sent: row.sent,
          firstAt: row.first_at,
          history: row.history.map((m) => ({ role: m.role, text: m.content })),
        },
      };
    },

    async record(token, turn): Promise<Asked<AiMessage[]>> {
      const { data, error, status } = await as(token).rpc("record_ai_turn", {
        secret,
        bid: turn.blockId,
        session: turn.session,
        prompt: turn.prompt,
        reply: turn.reply,
        model_name: turn.model,
        took_ms: Math.round(turn.tookMs),
      });
      if (error) return refusal(status, error);
      return { ok: true, value: data as AiMessage[] };
    },
  };
}
