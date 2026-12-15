// "@/workspace" in the demo video's recording build (next.config.mjs, only
// when COLLAGE_DEMO_VIDEO=1): the real module's model and types, with
// getIdeaBoard reading the ES 55 video's in-memory boards (./boards.ts), so
// the teaching team's replay inside the real Progress screen plays Table 3's
// board. Relative imports throughout: "@/workspace" would be this file again.

export * from "../../workspace/board";
export * from "../../workspace/data";
export { isTraceEnabled as isWorkspaceEnabled } from "../../trace/flags";
export type { BoardIdentity } from "../../workspace/fixture";

import type { IdeaBoardData } from "../../workspace/data";
import type { BoardIdentity } from "../../workspace/fixture";
import { staffBoard, studentBoard } from "./boards";
import { STUDENT_ID } from "./course";

export const DEMO_STUDENT: BoardIdentity = { role: "student", personId: STUDENT_ID };
export const DEMO_STAFF: BoardIdentity = { role: "staff", personId: "staff1" };

export function getIdeaBoard(as: BoardIdentity): IdeaBoardData {
  return as.role === "staff" ? staffBoard : studentBoard;
}
