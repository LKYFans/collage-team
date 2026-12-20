import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CapturePrivacy from "../../app/capture/privacy/page";

// The privacy policy the Chrome Web Store listing links to. These are the promises a reviewer and a student read;
// the code they rest on is named beside each.
describe("[A7-ui] Collage Capture's privacy page", () => {
  const text = renderToStaticMarkup(<CapturePrivacy />)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&rsquo;|’/g, "'")
    .replace(/\s+/g, " ");

  it("says what it reads, keeps and sends, and who can see it", () => {
    expect(text).toContain("It only reads"); // collage-trace extension/src/claude-fetch.ts: GETs only
    expect(text).toContain("Chats left out never leave your browser"); // TraceImport: left-out chats are decided by id
    expect(text).toContain("counts only"); // /api/capture/report takes counts and a problem, no titles
    // 0064: progress_reads_chat (messages) is the author and staff; "team reads progress_chats" lets teammates see the row.
    expect(text).toContain("What was said in your recorded chats: you and your course's teaching team");
    expect(text).toContain("Your teammates see each recorded chat's title and date");
    expect(text).toContain("your chats are not sent to an AI model"); // engine/classify/rules.ts: keyword rules
  });

  it("says how to stop it", () => {
    expect(text).toContain("Switch off automatic recording");
    expect(text).toContain("Unlink it");
    expect(text).toContain("Delete a chat from your record");
  });
});
