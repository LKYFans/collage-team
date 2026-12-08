// The fixture adapter against the TraceData contract. The Supabase adapter
// runs the same suite in its own test file, against a seeded local database.
import { composeTraceData } from "./data";
import { createFixtureTraceData, type TraceIdentity } from "./fixtureAdapter";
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

// composeTraceData must be a faithful join of its two halves.
runTraceDataContract("composed fixture halves", {
  world() {
    const store = fixtureStore();
    const as = (id: TraceIdentity) => {
      const half = createFixtureTraceData(id, { store });
      return composeTraceData(half, half);
    };
    return { student: as({ role: "student", personId: "ba" }), teammate: as({ role: "student", personId: "ml" }), staff: as({ role: "staff", personId: "staff1" }) };
  },
  now: FIXTURE_NOW,
  courseId: "mg486",
  teamId: "alpha",
  foreignTeamId: "gamma",
  hiddenChatIds: ["cx", "cu"],
  redactable: { chatId: "c5", messageId: "c5a", text: "Play devil's advocate." },
  sentinels: SENTINELS,
});
