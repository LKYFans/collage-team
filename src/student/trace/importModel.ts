// The review behind the "Add chats from claude.ai" screen, kept apart from the
// markup so it can be tested on its own: what each chat in an export is next
// to the student's record, what Collage suggests, what starts ticked, and what
// saving sends.
//
// Everything here runs in the browser. Nothing in an export is sent anywhere
// until the student saves, and then only the chats they ticked (and, for the
// new ones they left unticked, the claude.ai id alone, so they stay unticked
// next time).
//
// Chats from Collage Capture may come marked as about the team's project or
// not (it compares each chat with what the professor wrote, in this browser).
// The others are listed apart and start unticked; one left unticked is not
// said no to, it just keeps waiting in the extension. A chat in the team's
// Claude Project is never one of them: the student put it there.

import {
  classifyByRules,
  compareToRecord,
  importedChatOf,
  type CaptureState,
  type ChatLabel,
  type Classification,
  type ExportProject,
  type GuardReason,
  type ImportOutcome,
  type ImportResult,
  type ImportedChat,
  type NormalizedConversation,
  type ProjectMatch,
} from "@/trace";
import { plural } from "./format";

export interface ReviewRow {
  /** claude.ai's conversation id. */
  id: string;
  chat: ImportedChat;
  /** The Claude Project it sits in on claude.ai, if any. */
  projectId: string | null;
  /** What saving it would do to the record. */
  outcome: ImportOutcome;
  /** Messages it would add. */
  newCount: number;
  /** Recorded messages that read differently on claude.ai now, or that claude.ai no longer has. */
  changedCount: number;
  refusedFor: GuardReason | null;
  /** Already on the student's record (it grew, changed or is unchanged). */
  onRecord: boolean;
  /** The student said no to it on an earlier upload. */
  saidNoBefore: boolean;
  /** Collage's suggestion, for chats not on the record yet. */
  suggestion: Classification | null;
  /** Collage Capture's guess whether it is about the team's project. Null: no guess (an export, or no project text). */
  aboutProject: ProjectMatch | null;
  /** In the Claude Project the student picked as the team's. */
  inTeamProject: boolean;
  ticked: boolean;
}

/** The rows the student decides on, in the order the screen lists them. */
export interface Review {
  /** Not on the record yet: tick to add, untick to say no. */
  fresh: ReviewRow[];
  /** Not on the record yet and, by Collage Capture's guess, not about the project: tick to add; left unticked they keep waiting. */
  others: ReviewRow[];
  /** On the record, with something new or different: tick to add the new part. */
  updates: ReviewRow[];
  /** Refused by the capture guard: shown, never sent. */
  needsLook: ReviewRow[];
  /** On the record with nothing new. */
  unchanged: number;
  /** New chats with no messages at all (claude.ai keeps chats that were opened and left). */
  empty: number;
}

export const LABEL_HINT: Record<ChatLabel, string> = {
  on_task: "Looks like group project work",
  off_task: "Looks like other work",
  personal: "Looks personal",
};

const lastAt = (c: ImportedChat) => c.messages[c.messages.length - 1]?.sentAt ?? c.startedAt;
const newestFirst = (a: ReviewRow, b: ReviewRow) => Date.parse(lastAt(b.chat)) - Date.parse(lastAt(a.chat)) || a.id.localeCompare(b.id);

/** Collage's suggestion for a chat, given the team's Claude Project on claude.ai (if the student picked one). */
export function suggest(c: NormalizedConversation, teamProjectId: string | null): Classification {
  return classifyByRules({ title: c.title, messages: c.messages, inTeamProject: teamProjectId !== null && c.claude_project_id === teamProjectId });
}

/** A new chat Collage Capture guessed is not about the team's project. */
export const isOther = (r: Pick<ReviewRow, "onRecord" | "outcome" | "aboutProject" | "inTeamProject">): boolean =>
  !r.onRecord && r.outcome === "new" && r.aboutProject?.about === false && !r.inTeamProject;

/**
 * What starts ticked: updates to chats already on the record, and new chats
 * that look like group project work: by Collage Capture's match with the
 * project text when it made one (unless the chat looks personal), otherwise by
 * Collage's suggestion.
 */
export function defaultTick(
  r: Pick<ReviewRow, "outcome" | "onRecord" | "saidNoBefore" | "suggestion"> & { aboutProject?: ProjectMatch | null; inTeamProject?: boolean },
): boolean {
  if (r.outcome === "refused" || r.outcome === "unchanged") return false;
  if (r.onRecord) return true;
  if (r.saidNoBefore) return false;
  if (r.aboutProject && !r.inTeamProject) return r.aboutProject.about && r.suggestion?.label !== "personal";
  return r.suggestion?.label === "on_task";
}

/** Each chat in the export against the record. `about`: Collage Capture's project guess for each chat, by claude.ai id. */
export async function reviewExport(
  conversations: NormalizedConversation[],
  state: CaptureState,
  teamProjectId: string | null,
  about?: ReadonlyMap<string, ProjectMatch | null>,
): Promise<ReviewRow[]> {
  const recorded = new Map(state.recorded.map((r) => [r.claudeConversationId, r]));
  const saidNo = new Set(state.excluded);
  const seen = new Set<string>();
  const rows: ReviewRow[] = [];
  for (const conv of conversations) {
    // An export lists each chat once; if one ever repeats, the first wins.
    if (seen.has(conv.claude_conversation_id)) continue;
    seen.add(conv.claude_conversation_id);
    const chat = importedChatOf(conv);
    const rec = recorded.get(chat.claudeConversationId);
    const cmp = await compareToRecord(chat, rec);
    const onRecord = rec !== undefined;
    const row: ReviewRow = {
      id: chat.claudeConversationId,
      chat,
      projectId: conv.claude_project_id,
      outcome: cmp.outcome,
      newCount: cmp.newIds.length,
      changedCount: cmp.changedIds.length + cmp.missingIds.length,
      refusedFor: cmp.refusedFor,
      onRecord,
      saidNoBefore: !onRecord && saidNo.has(chat.claudeConversationId),
      suggestion: onRecord || cmp.outcome === "refused" ? null : suggest(conv, teamProjectId),
      aboutProject: about?.get(chat.claudeConversationId) ?? null,
      inTeamProject: teamProjectId !== null && conv.claude_project_id === teamProjectId,
      ticked: false,
    };
    row.ticked = defaultTick(row);
    rows.push(row);
  }
  return rows;
}

/** The same rows with suggestions redone for a different team project. Chats the student already ticked or unticked keep their choice. */
export function resuggest(rows: ReviewRow[], conversations: Map<string, NormalizedConversation>, teamProjectId: string | null, touched: Set<string>): ReviewRow[] {
  return rows.map((r) => {
    if (!r.suggestion) return r;
    const conv = conversations.get(r.id);
    if (!conv) return r;
    const next = { ...r, suggestion: suggest(conv, teamProjectId), inTeamProject: teamProjectId !== null && conv.claude_project_id === teamProjectId };
    return touched.has(r.id) ? next : { ...next, ticked: defaultTick(next) };
  });
}

const isEmptyNew = (r: ReviewRow) => !r.onRecord && r.outcome === "refused" && r.refusedFor === "no_messages";

/** A chat Collage won't save as it is (not an empty new one, which is just skipped): the student has to look at it. */
export const needsLook = (r: ReviewRow): boolean => r.outcome === "refused" && !isEmptyNew(r);

export function grouped(rows: ReviewRow[]): Review {
  return {
    fresh: rows.filter((r) => !r.onRecord && r.outcome === "new" && !isOther(r)).sort(newestFirst),
    others: rows.filter(isOther).sort(newestFirst),
    updates: rows.filter((r) => r.onRecord && (r.outcome === "grew" || r.outcome === "changed")).sort(newestFirst),
    needsLook: rows.filter(needsLook).sort(newestFirst),
    unchanged: rows.filter((r) => r.outcome === "unchanged").length,
    empty: rows.filter(isEmptyNew).length,
  };
}

/**
 * What saving sends: the ticked chats to add, and the new chats left unticked
 * to say no to (ids only). A chat guessed not to be about the project and left
 * unticked is neither: it keeps waiting.
 */
export function savePlan(rows: ReviewRow[]): { include: ImportedChat[]; exclude: string[] } {
  const include = rows.filter((r) => r.ticked && r.outcome !== "refused" && r.outcome !== "unchanged").map((r) => r.chat);
  const exclude = rows.filter((r) => !r.ticked && !r.onRecord && r.outcome === "new" && !r.saidNoBefore && !isOther(r)).map((r) => r.id);
  return { include, exclude };
}

/** Chats to tell Collage Capture are decided after saving: all but one that needs a look, and an unticked chat it guessed is not about the project. Both keep waiting. */
export function decidedIds(rows: ReviewRow[]): string[] {
  return rows.filter((r) => !needsLook(r) && !(isOther(r) && !r.ticked)).map((r) => r.id);
}

/** One line on what is in the export, before anything is saved. */
export function reviewSummary(review: Review, total: number, where = "in this export"): string {
  const parts = [
    review.fresh.length ? `${plural(review.fresh.length, "new chat")}` : null,
    review.others.length ? `${plural(review.others.length, "other chat")} that ${review.others.length === 1 ? "doesn’t" : "don’t"} look like project work` : null,
    review.updates.length ? `${plural(review.updates.length, "chat")} on your record with something new` : null,
    review.unchanged ? `${review.unchanged} already on your record with nothing new` : null,
    review.needsLook.length ? `${review.needsLook.length} that ${review.needsLook.length === 1 ? "needs" : "need"} a look` : null,
    review.empty ? `${plural(review.empty, "empty chat")} skipped` : null,
  ].filter(Boolean);
  return `${plural(total, "chat")} ${where}${parts.length ? `: ${parts.join(", ")}` : ""}.`;
}

/** What saving did, in a sentence or two. */
export function resultSummary(results: ImportResult[], saidNo: number): string {
  const added = results.filter((r) => r.outcome === "new").length;
  const grew = results.filter((r) => r.outcome === "grew" || (r.outcome === "changed" && r.added > 0)).length;
  const messages = results.reduce((n, r) => n + (r.outcome === "new" ? 0 : r.added), 0);
  const changed = results.filter((r) => r.outcome === "changed").length;
  const refused = results.filter((r) => r.outcome === "refused").length;
  const lines = [
    added ? `Added ${plural(added, "chat")} to your record.` : null,
    grew ? `Added ${plural(messages, "new message")} to ${plural(grew, "chat")} already on it.` : null,
    changed ? `${plural(changed, "chat")} ${changed === 1 ? "reads" : "read"} differently on claude.ai now; your record keeps what was saved first.` : null,
    refused ? `${plural(refused, "chat")} ${refused === 1 ? "wasn’t" : "weren’t"} saved: ${refused === 1 ? "it needs" : "they need"} a look.` : null,
    saidNo ? `${plural(saidNo, "chat")} you left unticked ${saidNo === 1 ? "stays" : "stay"} off your record.` : null,
  ].filter(Boolean);
  return lines.length ? lines.join(" ") : "Nothing new to save.";
}

const REFUSED: Record<GuardReason, string> = {
  no_messages: "claude.ai sent this chat with no messages.",
  ids_changed: "None of the messages on your record are in claude.ai’s copy. That usually means claude.ai changed how it exports chats, not that you did.",
  mass_change: "Most of the messages on your record read differently in claude.ai’s copy.",
  no_text: "claude.ai’s copy has no text Collage can read (only images or files).",
};

/** Why a chat won't be saved, before saving. Nothing on the record changes. */
export function refusedText(r: Pick<ReviewRow, "refusedFor" | "onRecord">): string {
  if (!r.refusedFor) return "";
  const keep = r.onRecord ? " Collage won’t save it, so what’s on your record stays as it is." : " Collage won’t save it.";
  return REFUSED[r.refusedFor] + keep;
}

export type { ExportProject };
