// Sending a prompt to /api/workspace-chat, as the signed-in student.

import { requireSupabase } from "@/lib/supabaseClient";
import type { ChatRequest, ChatResponse } from "./chat";
import type { AiMessage } from "./types";

/** The turn as it was recorded: the prompt, then Claude's reply. */
export async function sendPrompt(request: ChatRequest): Promise<AiMessage[]> {
  const { data } = await requireSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your sign-in has expired. Reload the page and sign in again.");

  let res: Response;
  try {
    res = await fetch("/api/workspace-chat", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(request),
    });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }

  let body: ChatResponse | null = null;
  try {
    body = (await res.json()) as ChatResponse;
  } catch {
    // A host timeout or crash page is HTML, not the route's JSON.
  }
  if (!body) throw new Error("No reply came back. Try again.");
  if (!body.ok) throw new Error(body.error);
  return body.messages;
}
