import { describe, expect, it } from "vitest";
import { FIXTURE_STAFF, FIXTURE_STUDENT, getTraceCapture, getTraceData } from "./index";
import { testChat } from "./testing/captureContract";

describe("fixture mode", () => {
  it("shares one store between reads and capture, so a ticked chat shows on Chats and to staff", async () => {
    const chat = testChat(["Which pricing model fits Zendesk?", "Outcome-based, because..."], { title: "Fixture-mode upload" });
    const [r] = await getTraceCapture(FIXTURE_STUDENT).includeChats("export_upload", [chat]);
    expect(r.outcome).toBe("new");
    expect((await getTraceData(FIXTURE_STUDENT).studentChats()).map((c) => c.id)).toContain(r.chatId);
    expect((await getTraceData(FIXTURE_STAFF).staffTeamChats("alpha")).map((c) => c.id)).toContain(r.chatId);
  });
});
