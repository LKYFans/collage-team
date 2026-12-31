// The Anthropic side of the model seam, minus the network: the messages it
// builds from the turns.

import { describe, expect, it } from "vitest";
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
  const turns = [{ role: "user" as const, text: "Hi" }];
  const tool = { name: "t", description: "d", schema: { type: "object" as const, properties: {}, required: [] } };

  it("sends the tools it is given, and makes Claude use one when it must", () => {
    const req = anthropicRequest("m", { system: "s", turns, tools: [tool], requireTool: true });
    expect(req.tools).toEqual([{ name: "t", description: "d", input_schema: tool.schema }]);
    expect(req.tool_choice).toEqual({ type: "any" });
    expect(req).not.toHaveProperty("cache_control");
  });

  it("sends a chat with no tools at all, and has its turns cached for the next one", () => {
    const req = anthropicRequest("m", { system: "s", turns, tools: [], continues: true });
    expect(req).not.toHaveProperty("tools");
    expect(req).not.toHaveProperty("tool_choice");
    expect(req.cache_control).toEqual({ type: "ephemeral" });
  });
});
