// What the demo video's chat tab shows: Ben's team project in Claude, and the
// one chat he has on camera. It is the Fin chat from the demo export
// (src/student/trace/testing/demoExport.ts), so the chat he types is the one
// Collage Capture then finds.

import { DEMO_TEAM_PROJECT } from "@/student/trace/testing/demoExport";

export const CHAT_PROJECT_ID = DEMO_TEAM_PROJECT;
export const CHAT_PROJECT_NAME = "MG486 Team Alpha: Zendesk";

export const CHAT_TITLE = "Intercom Fin vs Zendesk pricing";
export const CHAT_QUESTION = "Compare Intercom Fin's per-resolution price with Zendesk's AI agent pricing for our claim.";
export const CHAT_ANSWER =
  "Intercom prices Fin per resolution on top of seats; Zendesk bundles a number of automated resolutions per seat and charges for more. Both hedge between the two models.";

/** The chat list beside it, newest first. */
export const RECENTS = [
  "Red-team plan for our artifact",
  "Zendesk: seat vs resolution pricing",
  "Weekend in Lisbon",
  "Letter for my visa appointment",
  "Interview questions for a support lead",
  "Dissertation outline",
  "Dossier: Zendesk 10-K risk factors",
  "Cover letter for a summer internship",
];
