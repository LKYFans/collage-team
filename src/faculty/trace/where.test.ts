import { describe, expect, it } from "vitest";
import { AT_COURSE, progressSearch, readProgressWhere } from "./where";

describe("Progress on the URL", () => {
  it("reads a team, its chats and one chat", () => {
    expect(readProgressWhere("?s=progress")).toEqual(AT_COURSE);
    expect(readProgressWhere("?s=progress&pteam=t1")).toEqual({ team: "t1", view: "progress", chat: null });
    expect(readProgressWhere("?s=progress&pteam=t1&pview=chats&pchat=c1")).toEqual({ team: "t1", view: "chats", chat: "c1" });
  });

  it("ignores a view or chat with no team, and a chat outside the Chats view", () => {
    expect(readProgressWhere("?pview=chats&pchat=c1")).toEqual(AT_COURSE);
    expect(readProgressWhere("?pteam=t1&pchat=c1")).toEqual({ team: "t1", view: "progress", chat: null });
  });

  it("reads and writes the Idea board view, and whose steps it replays", () => {
    expect(readProgressWhere("?pteam=t1&pview=board")).toEqual({ team: "t1", view: "board", chat: null });
    expect(readProgressWhere("?pteam=t1&pview=board&pwho=s1")).toEqual({ team: "t1", view: "board", chat: null, who: "s1" });
    expect(readProgressWhere("?pteam=t1&pwho=s1")).toEqual({ team: "t1", view: "progress", chat: null });
    expect(progressSearch("?s=progress", { team: "t1", view: "board", chat: null, who: "s1" })).toBe("?s=progress&pteam=t1&pview=board&pwho=s1");
    expect(progressSearch("?s=progress&pteam=t1&pview=board&pwho=s1", { team: "t1", view: "progress", chat: null })).toBe("?s=progress&pteam=t1");
  });

  it("writes only its own keys, leaving the rest alone", () => {
    expect(progressSearch("?s=progress&c=course1&join=ABCD", { team: "t1", view: "chats", chat: "c1" })).toBe(
      "?s=progress&c=course1&join=ABCD&pteam=t1&pview=chats&pchat=c1",
    );
    expect(progressSearch("?s=progress&pteam=t1&pview=chats&pchat=c1", AT_COURSE)).toBe("?s=progress");
    // Never the Projects tab's `team`.
    expect(progressSearch("?s=progress&team=x", { team: "t1", view: "progress", chat: null })).toBe("?s=progress&team=x&pteam=t1");
  });
});
