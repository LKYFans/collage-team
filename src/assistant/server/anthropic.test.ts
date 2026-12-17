// The Anthropic side of the model seam, minus the network: the messages it
// builds from the turns, and the request round them.

import { describe, expect, it } from "vitest";
import { SEAT_STUDENTS } from "../tools";
import { anthropicMessages, anthropicRequest } from "./anthropic";

describe("anthropicMessages", () => {
  it("keeps words-only turns as plain strings, as they always were", () => {
    expect(
      anthropicMessages([
        { role: "user", text: "Move Ada" },
        { role: "assistant", text: "Drafted." },
      ]),
    ).toEqual([
      { role: "user", content: "Move Ada" },
      { role: "assistant", content: "Drafted." },
    ]);
  });

  it("sends a file as a base64 document block before the words", () => {
    expect(
      anthropicMessages([{ role: "user", text: "Draft these.", file: { mimeType: "application/pdf", data: "JVBERi0=" } }]),
    ).toEqual([
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBERi0=" } },
          { type: "text", text: "Draft these." },
        ],
      },
    ]);
  });
});

describe("anthropicRequest", () => {
  const call = { system: "Rules.", turns: [{ role: "user" as const, text: "Hi" }], tools: [SEAT_STUDENTS] };

  it("sends the tools, cached rules, and the room the longest draft needs", () => {
    const r = anthropicRequest("m", call);
    expect(r.model).toBe("m");
    expect(r.max_tokens).toBe(16_000);
    expect(r.system).toEqual([{ type: "text", text: "Rules.", cache_control: { type: "ephemeral" } }]);
    expect(r.tools?.map((t) => ("name" in t ? t.name : null))).toEqual(["seat_students"]);
    expect(r.tool_choice).toBeUndefined();
    expect(anthropicRequest("m", { ...call, requireTool: true }).tool_choice).toEqual({ type: "any" });
  });

  it("asks for words alone, at the length asked, when there are no tools (the student tutor)", () => {
    const r = anthropicRequest("m", { ...call, tools: [], requireTool: true, maxOutputTokens: 900 });
    expect(r.max_tokens).toBe(900);
    expect("tools" in r).toBe(false);
    expect("tool_choice" in r).toBe(false);
  });
});
