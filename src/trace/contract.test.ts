// The fixture adapter against the TraceData contract. The Supabase adapter
// runs the same suite in its own test file, against a seeded local database.
import { createFixtureTraceData } from "./fixtureAdapter";
import { FIXTURE_NOW, SENTINELS, fixtureStore } from "./fixture";
import { runTraceDataContract } from "./testing/contract";

runTraceDataContract("fixture", {
  world() {
    const store = fixtureStore();
    return {
      student: createFixtureTraceData({ role: "student", personId: "ba" }, { store }),
      teammate: createFixtureTraceData({ role: "student", personId: "ml" }, { store }),
      staff: createFixtureTraceData({ role: "staff", personId: "staff1" }, { store }),
    };
  },
  now: FIXTURE_NOW,
  courseId: "mg486",
  teamId: "alpha",
  foreignTeamId: "gamma",
  hiddenChatIds: ["cx", "cu"],
  redactable: { chatId: "c5", messageId: "c5a", text: "Play devil's advocate." },
  sentinels: SENTINELS,
});
