// What the "Add chats from claude.ai" screen does with a batch of chats, kept
// apart from the markup so it can be tested on its own: what each chat is next
// to the student's record, whether it is about the group project, and what
// adding sends.
//
// Collage adds on its own: chats about the project (and new messages in chats
// already on the record) go on it; a new chat that looks personal or is about
// something else is left out, and only its claude.ai id is sent, so it isn't
// offered again. Everything else here runs in the browser: a chat that is left
// out never leaves it.
//
// Collage Capture can say which chats are about the project: it compares each
// chat with what the instructor wrote about it (0073), in the browser. Where it
// did, that decides, except that a chat in the team's Claude Project still
// counts and one that looks personal never does. Chats left out are listed
// apart, each with a way to add it after all.

import {
  classifyByRules,
  compareToRecord,
  importedChatOf,
  type CaptureState,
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
  /** Collage Capture's match with the project text. Null: none made (an export, or no project text). */
  aboutProject: ProjectMatch | null;
  /** In the team's Claude Project. */
  inTeamProject: boolean;
  ticked: boolean;
}

/** The rows the student decides on, in the order the screen lists them. */
export interface Review {
  /** Not on the record yet: tick to add, untick to say no. */
  fresh: ReviewRow[];
  /** On the record, with something new or different: tick to add the new part. */
  updates: ReviewRow[];
  /** Refused by the capture guard: shown, never sent. */
  needsLook: ReviewRow[];
  /** On the record with nothing new. */
  unchanged: number;
  /** New chats with no messages at all (claude.ai keeps chats that were opened and left). */
  empty: number;
}

const lastAt = (c: ImportedChat) => c.messages[c.messages.length - 1]?.sentAt ?? c.startedAt;
const newestFirst = (a: ReviewRow, b: ReviewRow) => Date.parse(lastAt(b.chat)) - Date.parse(lastAt(a.chat)) || a.id.localeCompare(b.id);

/** Collage's suggestion for a chat, given the team's Claude Project on claude.ai (if the student picked one). */
export function suggest(c: NormalizedConversation, teamProjectId: string | null): Classification {
  return classifyByRules({ title: c.title, messages: c.messages, inTeamProject: teamProjectId !== null && c.claude_project_id === teamProjectId });
}

/**
 * What Collage adds: updates to chats already on the record, and new chats about the group project (never one said
 * no to, or deleted, before). About the project: Collage Capture's match with the project text where it made one (a
 * chat in the team's Claude Project counts either way, by Collage's own check), otherwise Collage's own check.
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

/** Each chat in the export against the record. `about`: Collage Capture's match with the project text, by claude.ai id. */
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

const isEmptyNew = (r: ReviewRow) => !r.onRecord && r.outcome === "refused" && r.refusedFor === "no_messages";

/** A chat Collage won't save as it is (not an empty new one, which is just skipped): the student has to look at it. */
export const needsLook = (r: ReviewRow): boolean => r.outcome === "refused" && !isEmptyNew(r);

export function grouped(rows: ReviewRow[]): Review {
  return {
    fresh: rows.filter((r) => !r.onRecord && r.outcome === "new").sort(newestFirst),
    updates: rows.filter((r) => r.onRecord && (r.outcome === "grew" || r.outcome === "changed")).sort(newestFirst),
    needsLook: rows.filter(needsLook).sort(newestFirst),
    unchanged: rows.filter((r) => r.outcome === "unchanged").length,
    empty: rows.filter(isEmptyNew).length,
  };
}

/** New chats Collage left out (not ones said no to before), newest first: the student can still add any of them. */
export function leftOut(rows: ReviewRow[]): ReviewRow[] {
  return rows.filter((r) => !r.ticked && !r.onRecord && r.outcome === "new" && !r.saidNoBefore).sort(newestFirst);
}

/** Why a chat was left out, in a few words. */
export function leftOutWhy(r: Pick<ReviewRow, "suggestion" | "aboutProject">): string {
  if (r.suggestion?.label === "personal") return "Looks personal.";
  if (r.aboutProject && !r.aboutProject.about) return "Doesn’t match what your instructor wrote about the project.";
  return "Doesn’t look like group project work.";
}

/** What adding sends: the chats to add, and the new chats left out (ids only). */
export function savePlan(rows: ReviewRow[]): { include: ImportedChat[]; exclude: string[] } {
  const include = rows.filter((r) => r.ticked && r.outcome !== "refused" && r.outcome !== "unchanged").map((r) => r.chat);
  const exclude = rows.filter((r) => !r.ticked && !r.onRecord && r.outcome === "new" && !r.saidNoBefore).map((r) => r.id);
  return { include, exclude };
}

/** One line on what is in the export, before anything is saved. */
export function reviewSummary(review: Review, total: number, where = "in this export"): string {
  const parts = [
    review.fresh.length ? `${plural(review.fresh.length, "new chat")}` : null,
    review.updates.length ? `${plural(review.updates.length, "chat")} on your record with something new` : null,
    review.unchanged ? `${review.unchanged} already on your record with nothing new` : null,
    review.needsLook.length ? `${review.needsLook.length} that ${review.needsLook.length === 1 ? "needs" : "need"} a look` : null,
    review.empty ? `${plural(review.empty, "empty chat")} skipped` : null,
  ].filter(Boolean);
  return `${plural(total, "chat")} ${where}${parts.length ? `: ${parts.join(", ")}` : ""}.`;
}

/**
 * The team's Claude Project when Collage hasn't been told it (an export): the one project whose name says it is a
 * team's or a course's ("MG486 Team Alpha: Zendesk"). None when there is no such project, or more than one.
 */
export function guessTeamProject(projects: Pick<ExportProject, "claude_project_id" | "name">[]): string | null {
  const likely = projects.filter((p) => /\bteam\b/i.test(p.name) || /\b[a-z]{2}\d{3}\b/i.test(p.name));
  return likely.length === 1 ? likely[0].claude_project_id : null;
}

/** The titles of the chats put on the record (new ones and ones that grew), newest first. */
export function addedTitles(results: ImportResult[], rows: ReviewRow[]): string[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return results
    .filter((r) => r.outcome === "new" || r.added > 0)
    .map((r) => byId.get(r.claudeConversationId))
    .filter((r): r is ReviewRow => r !== undefined)
    .sort(newestFirst)
    .map((r) => r.chat.title);
}

/** What Collage added, in a sentence or two, and what it left out and why. */
export function addedSummary(results: ImportResult[], rows: ReviewRow[], via: "export_upload" | "capture_extension"): string {
  const added = results.filter((r) => r.outcome === "new").length;
  const grew = results.filter((r) => r.outcome === "grew" || (r.outcome === "changed" && r.added > 0)).length;
  const messages = results.reduce((n, r) => n + (r.outcome === "new" ? 0 : r.added), 0);
  const changed = results.filter((r) => r.outcome === "changed").length;
  const refused = results.filter((r) => r.outcome === "refused").length;
  const left = leftOut(rows);
  const personal = left.filter((r) => r.suggestion?.label === "personal").length;
  const other = left.length - personal;
  const why = [
    personal ? `${personal} ${personal === 1 ? "looks" : "look"} personal` : null,
    other ? `${other} ${other === 1 ? "isn’t" : "aren’t"} about the project` : null,
  ]
    .filter(Boolean)
    .join(" and ");
  const where = via === "capture_extension" ? "your browser" : "your computer";
  const lines = [
    added ? `Added ${plural(added, "chat")} about your group project to your record.` : null,
    grew ? `Added ${plural(messages, "new message")} to ${plural(grew, "chat")} already on it.` : null,
    changed ? `${plural(changed, "chat")} ${changed === 1 ? "reads" : "read"} differently on claude.ai now; your record keeps what was saved first.` : null,
    refused ? `${plural(refused, "chat")} ${refused === 1 ? "wasn’t" : "weren’t"} added: ${refused === 1 ? "it needs" : "they need"} a look.` : null,
    left.length ? `Left out ${plural(left.length, "chat")}: ${why}. ${left.length === 1 ? "It" : "They"} never left ${where}.` : null,
  ].filter(Boolean);
  return lines.length ? lines.join(" ") : "Nothing new to add.";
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
