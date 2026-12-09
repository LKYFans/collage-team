// The demo video's assistant: a stand-in for @/faculty/assistant/client,
// swapped in by next.config.mjs only when COLLAGE_DEMO_VIDEO=1 (the recording
// build, scripts/demo-video). The real route asks the model to turn the
// request into team-forming settings; here the settings for the TA's request
// on camera are written out. Everything after that is the real panel: the
// draft card checks every rule against the attached file and forms the teams
// in code (formPlan.ts, formTeams.ts), and Apply writes through applyNewSet.

import type { AssistantReply, AssistantRequest, FormProposal } from "@/assistant/types";

const FORM: FormProposal = {
  kind: "form",
  summary: "Teams of 5 or 6 within each seminar group, backgrounds mixed",
  teamSize: 5,
  leftovers: "larger",
  teamCount: null,
  layout: [],
  avoidCurrent: false,
  avoidColumns: [],
  nameColumns: ["Name"],
  emailColumn: "Email",
  balance: [{ column: "Background", kind: "category", values: ["Business", "Economics", "Engineering", "Law", "Design"] }],
  noIsolation: [],
  atMost: [],
  atMostEach: [{ column: "Background", max: 2 }],
  within: "Seminar",
  notApplied: [],
};

export async function askAssistant(req: AssistantRequest, signal?: AbortSignal): Promise<AssistantReply> {
  await new Promise<void>((done, fail) => {
    const t = setTimeout(done, 1600);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      fail(Object.assign(new Error("aborted"), { name: "AbortError" }));
    });
  });
  if (req.attachment && /team/i.test(req.message)) {
    return {
      kind: "proposal",
      text:
        `Here's a draft from ${req.attachment.name}: teams of 5 or 6, formed inside each seminar group, ` +
        "with backgrounds spread out and no more than two from one background on a team.",
      proposal: FORM,
    };
  }
  return { kind: "message", text: "Attach the class spreadsheet and tell me the teams you want, and I'll draft them." };
}
