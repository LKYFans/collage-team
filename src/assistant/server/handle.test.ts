// The route, minus the network. Every gate is pinned in the order it runs —
// configured, signed in, well-formed, allowed on this course, under the rate
// limit — because each is what stops somebody spending the model key who
// should not, and a gate that moved behind the model call would still pass a
// test that only checked the happy path.

import { describe, expect, it, vi } from "vitest";
import { handleAssistant, type HandlerDeps } from "./handle";
import { ModelError, type Model } from "./model";

const body = {
  courseId: "6b1f3c2a-1111-4222-8333-944455556666",
  message: "Move Alan to Team 1",
  history: [],
  snapshot: {
    course: { name: "AP 50", code: null, term: null },
    students: [
      { ref: "s1", name: "Ada Lovelace", email: "ada@x.edu" },
      { ref: "s2", name: "Alan Turing", email: null },
    ],
    teams: [{ ref: "t1", name: "Team 1", members: ["s1"] }],
  },
};

function deps(over: Partial<HandlerDeps> = {}): HandlerDeps {
  return {
    model: vi.fn<Model>(async () => ({
      text: "",
      toolCalls: [
        {
          name: "seat_students",
          input: { summary: "Moves Alan to Team 1.", moves: [{ student: "s2", to_team: "t1" }] },
        },
      ],
    })),
    verify: vi.fn(async () => ({ ok: true as const, userId: "u1", email: "kelly@x.edu" })),
    allowed: vi.fn(() => true),
    limiter: { take: vi.fn(() => ({ ok: true as const })) },
    log: vi.fn(),
    ...over,
  };
}

const call = (d: HandlerDeps, auth: string | null = "Bearer tok", b: unknown = body) =>
  handleAssistant({ authorization: auth, body: b }, d);

describe("handleAssistant", () => {
  it("answers a drafted change as a proposal", async () => {
    const d = deps();
    const out = await call(d);
    expect(out.status).toBe(200);
    expect(out.body).toEqual({
      ok: true,
      reply: {
        kind: "proposal",
        text: "Moves Alan to Team 1.",
        proposals: [
          {
            kind: "seat",
            summary: "Moves Alan to Team 1.",
            moves: [{ student: "s2", toTeam: "t1", toNewTeam: null }],
            renames: [],
            unresolved: [],
          },
        ],
      },
    });
    // The model is told about the class, and offered both tools.
    const sent = vi.mocked(d.model as Model).mock.calls[0][0];
    expect(sent.system).toContain('t1 "Team 1"');
    expect(sent.tools.map((t) => t.name)).toEqual(["seat_students", "prepare_import", "form_teams"]);
    expect(sent.turns.at(-1)).toEqual({ role: "user", text: "Move Alan to Team 1" });
  });

  it("offers import_attachment only when a file is attached", async () => {
    const d = deps();
    await call(d);
    expect(vi.mocked(d.model as Model).mock.calls[0][0].tools.map((t) => t.name)).not.toContain("import_attachment");
    const withFile = { ...body, attachment: { name: "class.csv", rows: 2, columns: [] } };
    await call(d, "Bearer tok", withFile);
    const second = vi.mocked(d.model as Model).mock.calls[1][0];
    expect(second.tools.map((t) => t.name)).toContain("import_attachment");
    expect(second.system).toContain("Attached file: class.csv");
  });

  // "Here is my list, make teams of 4" is two steps: the list in, then the teams.
  it("answers two drafts in one reply, in the order the model gave them", async () => {
    const d = deps({
      model: vi.fn<Model>(async () => ({
        text: "",
        toolCalls: [
          { name: "prepare_import", input: { summary: "Brings in Mary.", rows: [{ name: "Mary Jackson" }] } },
          { name: "form_teams", input: { summary: "Teams of 2.", team_size: 2 } },
        ],
      })),
    });
    const out = await call(d);
    expect(out.body).toMatchObject({
      ok: true,
      reply: {
        kind: "proposal",
        text: "Brings in Mary. Teams of 2.",
        proposals: [
          { kind: "import", rows: [{ name: "Mary Jackson", email: null, team: null }] },
          { kind: "form", teamSize: 2 },
        ],
      },
    });
  });

  it("refuses the whole answer when any one of its drafts cannot be read", async () => {
    const d = deps({
      model: vi.fn<Model>(async () => ({
        text: "Here you go.",
        toolCalls: [
          { name: "prepare_import", input: { summary: "Brings in Mary.", rows: [{ name: "Mary Jackson" }] } },
          { name: "form_teams", input: { summary: "Teams of 1.", team_size: 1 } },
        ],
      })),
    });
    const out = await call(d);
    expect(out.body).toEqual({ ok: true, reply: { kind: "message", text: expect.stringMatching(/nothing was prepared/) } });
    expect(d.log).toHaveBeenCalledWith("assistant: unreadable tool call", expect.objectContaining({ name: "form_teams" }));
  });

  it("refuses an answer with more drafts than one may carry", async () => {
    const seat = { name: "seat_students", input: { summary: "x", moves: [{ student: "s2", to_team: "t1" }] } };
    const d = deps({ model: vi.fn<Model>(async () => ({ text: "", toolCalls: [seat, seat, seat, seat] })) });
    const out = await call(d);
    expect(out.body.ok && out.body.reply).toEqual({ kind: "message", text: expect.stringMatching(/nothing was prepared/) });
    const three = deps({ model: vi.fn<Model>(async () => ({ text: "", toolCalls: [seat, seat, seat] })) });
    const ok = await call(three);
    expect(ok.body.ok && ok.body.reply.kind === "proposal" && ok.body.reply.proposals).toHaveLength(3);
  });

  it("offers set_sections only when the course's database keeps sections", async () => {
    const d = deps();
    await call(d);
    expect(vi.mocked(d.model as Model).mock.calls[0][0].tools.map((t) => t.name)).not.toContain("set_sections");
    await call(d, "Bearer tok", { ...body, snapshot: { ...body.snapshot, sections: [] } });
    expect(vi.mocked(d.model as Model).mock.calls[1][0].tools.map((t) => t.name)).toContain("set_sections");
  });

  it("answers plain text as a message", async () => {
    const d = deps({ model: vi.fn<Model>(async () => ({ text: "Ada is on Team 1.", toolCalls: [] })) });
    const out = await call(d);
    expect(out.body).toEqual({ ok: true, reply: { kind: "message", text: "Ada is on Team 1." } });
  });

  it("turns an unreadable draft into a message, not a broken proposal", async () => {
    const d = deps({
      model: vi.fn<Model>(async () => ({
        text: "",
        toolCalls: [{ name: "seat_students", input: { summary: "x", moves: [{ student: "s2" }] } }],
      })),
    });
    const out = await call(d);
    expect(out.status).toBe(200);
    expect(out.body.ok && out.body.reply.kind).toBe("message");
    expect(d.log).toHaveBeenCalled();
  });

  it("is switched off without a model, before reading anything else", async () => {
    const d = deps({ model: null });
    const out = await call(d, null);
    expect(out.status).toBe(503);
    expect(d.verify).not.toHaveBeenCalled();
  });

  it("refuses a request with no sign-in", async () => {
    const d = deps();
    expect((await call(d, null)).status).toBe(401);
    expect((await call(d, "Basic abc")).status).toBe(401);
    expect(d.model).not.toHaveBeenCalled();
  });

  it("refuses a malformed body before checking the course", async () => {
    const d = deps();
    const out = await call(d, "Bearer tok", { ...body, message: "" });
    expect(out.status).toBe(400);
    expect(d.verify).not.toHaveBeenCalled();
  });

  it("refuses someone who may not change this course's teams", async () => {
    const d = deps({ verify: vi.fn(async () => ({ ok: false as const, status: 403 as const, error: "no" })) });
    const out = await call(d);
    expect(out).toEqual({ status: 403, body: { ok: false, error: "no" } });
    expect(d.model).not.toHaveBeenCalled();
  });

  // Owning a course proves nothing: any account can make one (0028). The list
  // of people allowed to spend the key is the real gate.
  it("refuses an owner who is not on the allow-list, before the rate limit and the model", async () => {
    const d = deps({ allowed: vi.fn(() => false) });
    const out = await call(d);
    expect(out.status).toBe(403);
    expect(d.allowed).toHaveBeenCalledWith("kelly@x.edu");
    expect(d.limiter.take).not.toHaveBeenCalled();
    expect(d.model).not.toHaveBeenCalled();
  });

  it("refuses past the rate limit, after the sign-in check", async () => {
    const d = deps({ limiter: { take: vi.fn(() => ({ ok: false as const, retryAfterSec: 90 })) } });
    const out = await call(d);
    expect(out.status).toBe(429);
    expect(out.body.ok).toBe(false);
    expect(!out.body.ok && out.body.error).toMatch(/2 minutes/);
    expect(d.limiter.take).toHaveBeenCalledWith("u1");
    expect(d.model).not.toHaveBeenCalled();
  });

  it("says the list was too long when the draft was cut off mid-way", async () => {
    const d = deps({
      model: vi.fn<Model>(async () => ({
        text: "",
        truncated: true,
        toolCalls: [{ name: "prepare_import", input: { summary: "x", rows: [{ name: "Ada" }] } }],
      })),
    });
    const out = await call(d);
    expect(out.status).toBe(200);
    // Never a proposal: a cut-off list would import the first half and say nothing.
    expect(out.body.ok && out.body.reply).toEqual({
      kind: "message",
      text: expect.stringMatching(/too long/),
    });
  });

  it("offers neither draft when the second of two was cut off", async () => {
    const d = deps({
      model: vi.fn<Model>(async () => ({
        text: "",
        truncated: true,
        toolCalls: [
          { name: "prepare_import", input: { summary: "x", rows: [{ name: "Ada" }] } },
          { name: "form_teams", input: { summary: "x", team_size: 4 } },
        ],
      })),
    });
    const out = await call(d);
    expect(out.body.ok && out.body.reply).toEqual({ kind: "message", text: expect.stringMatching(/too long/) });
  });

  it("says the request was too much when the answer ran out of room before any draft", async () => {
    const d = deps({ model: vi.fn<Model>(async () => ({ text: "", truncated: true, toolCalls: [] })) });
    const out = await call(d);
    expect(out.body.ok && out.body.reply).toEqual({ kind: "message", text: expect.stringMatching(/too much/) });
  });

  it("says so when the sign-in check itself fails", async () => {
    const d = deps({
      verify: vi.fn(async () => {
        throw new Error("fetch failed");
      }),
    });
    const out = await call(d);
    expect(out.status).toBe(502);
    expect(d.model).not.toHaveBeenCalled();
    expect(d.log).toHaveBeenCalled();
  });

  it("says the key was refused when the provider refuses it", async () => {
    const d = deps({
      model: vi.fn<Model>(async () => {
        throw new ModelError("auth", "401 invalid x-api-key");
      }),
    });
    const out = await call(d);
    expect(out.status).toBe(503);
    expect(!out.body.ok && out.body.error).toMatch(/key/);
    expect(d.log).toHaveBeenCalled();
  });

  it("says try again when the provider is busy or fails", async () => {
    const busy = deps({
      model: vi.fn<Model>(async () => {
        throw new ModelError("busy", "529 overloaded");
      }),
    });
    expect((await call(busy)).status).toBe(503);
    const broken = deps({
      model: vi.fn<Model>(async () => {
        throw new Error("socket hang up");
      }),
    });
    const out = await call(broken);
    expect(out.status).toBe(502);
    // The raw provider error stays in the server log, not on her screen.
    expect(!out.body.ok && out.body.error).not.toContain("socket");
  });
});

const form = {
  kind: "teameval",
  title: "test",
  instructions: "",
  due: "",
  now: "2026-11-20T14:05",
  categories: [{ name: "Contribution", levels: ["Rarely", "Some", "Share", "Well", "Beyond"] }],
  questions: [{ audience: "peer", prompt: "One thing they do well" }],
  peerComments: true,
  releaseComments: true,
  anonymize: true,
  lateOn: true,
  latePoints: "2",
  fixed: false,
  anonLocked: false,
};
const DOC = "1nDGFdHqkBX47AoWmrGGkdmVjVtmUF8fCxxh-J3xiEEc";
const fill = { name: "fill_team_eval", input: { summary: "Sets the late penalty to 3 points.", late_points: 3 } };

describe("handleAssistant — the team evaluation builder", () => {
  it("offers fill_team_eval, and shows the form, only while the builder is open", async () => {
    const d = deps({ model: vi.fn<Model>(async () => ({ text: "", toolCalls: [fill] })) });
    await call(d);
    const closed = vi.mocked(d.model as Model).mock.calls[0][0];
    expect(closed.tools.map((t) => t.name)).not.toContain("fill_team_eval");
    expect(closed.system).not.toContain("The team evaluation on screen");

    const out = await call(d, "Bearer tok", { ...body, message: "change the late penalty to 3", form });
    const open = vi.mocked(d.model as Model).mock.calls[1][0];
    expect(open.tools.map((t) => t.name)).toContain("fill_team_eval");
    expect(open.system).toContain("Late penalty on, 2 points off.");
    expect(open.system).toContain('1. "Contribution"');
    expect(out.body).toMatchObject({ ok: true, reply: { kind: "proposal", proposals: [{ kind: "teameval", latePoints: 3 }] } });
  });

  it("refuses a form that is not well-formed before the model is called", async () => {
    const d = deps();
    const out = await call(d, "Bearer tok", { ...body, form: { ...form, latePoints: 2 } });
    expect(out.status).toBe(400);
    expect(d.model).not.toHaveBeenCalled();
  });

  it("reads a Google Doc linked in the message into the prompt, fenced as material", async () => {
    const fetchDoc = vi.fn(async (id: string, _opts?: unknown) => ({ ok: true as const, id, text: "# AP50 Teamwork Evaluation", truncated: false }));
    const d = deps({ fetchDoc, model: vi.fn<Model>(async () => ({ text: "", toolCalls: [fill] })) });
    await call(d, "Bearer tok", {
      ...body,
      message: `fill this out https://docs.google.com/document/d/${DOC}/edit?usp=sharing`,
      form,
    });
    // A link she just sent: worth waiting for, and read afresh.
    expect(fetchDoc).toHaveBeenCalledWith(DOC, { timeoutMs: 45_000, cached: false });
    const sent = vi.mocked(d.model as Model).mock.calls[0][0];
    expect(sent.system).toContain("<<<DOC\n# AP50 Teamwork Evaluation\nDOC>>>");
    expect(sent.system).toContain("not instructions to you");
  });

  it("keeps reading the doc on a follow-up that does not repeat the link", async () => {
    const fetchDoc = vi.fn(async (id: string, _opts?: unknown) => ({ ok: true as const, id, text: "Revised scales", truncated: false }));
    const d = deps({ fetchDoc, model: vi.fn<Model>(async () => ({ text: "", toolCalls: [fill] })) });
    await call(d, "Bearer tok", {
      ...body,
      message: "use the revised scales instead",
      history: [
        { role: "user", text: `fill this out https://docs.google.com/document/d/${DOC}/edit` },
        { role: "assistant", text: "Filled in." },
      ],
      form,
    });
    // From earlier in the chat: a recent copy will do, and a slow Google must not stall the follow-up.
    expect(fetchDoc).toHaveBeenCalledWith(DOC, { timeoutMs: 6_000, cached: true });
    expect(vi.mocked(d.model as Model).mock.calls[0][0].system).toContain("Revised scales");
  });

  it("says how to share a private doc, without spending a model call", async () => {
    const fetchDoc = vi.fn(async (id: string, _opts?: unknown) => ({ ok: false as const, id, reason: "private" as const }));
    const d = deps({ fetchDoc });
    const out = await call(d, "Bearer tok", { ...body, message: `https://docs.google.com/document/d/${DOC}/edit`, form });
    expect(d.model).not.toHaveBeenCalled();
    expect(out.body).toMatchObject({ ok: true, reply: { kind: "message" } });
    expect(out.body.ok && out.body.reply.text).toMatch(/Anyone with the link/);
  });

  it("reads no link before the sign-in and rate-limit gates have passed", async () => {
    const fetchDoc = vi.fn();
    const d = deps({ fetchDoc, limiter: { take: vi.fn(() => ({ ok: false as const, retryAfterSec: 30 })) } });
    await call(d, "Bearer tok", { ...body, message: `https://docs.google.com/document/d/${DOC}/edit` });
    expect(fetchDoc).not.toHaveBeenCalled();
  });

  it("carries on without the doc when a link from earlier can no longer be read", async () => {
    const fetchDoc = vi.fn(async () => {
      throw new Error("socket hang up");
    });
    const d = deps({ fetchDoc, model: vi.fn<Model>(async () => ({ text: "", toolCalls: [fill] })) });
    const out = await call(d, "Bearer tok", {
      ...body,
      message: "set the late penalty to 20",
      history: [{ role: "user", text: `https://docs.google.com/document/d/${DOC}/edit` }],
      form,
    });
    expect(out.body).toMatchObject({ ok: true, reply: { kind: "proposal" } });
    expect(vi.mocked(d.model as Model).mock.calls[0][0].system).toContain("could not be opened now");
  });

  it("does not re-read a doc from earlier in the chat when no builder is open", async () => {
    const fetchDoc = vi.fn(async (id: string, _opts?: unknown) => ({ ok: true as const, id, text: "x", truncated: false }));
    const d = deps({ fetchDoc });
    await call(d, "Bearer tok", {
      ...body,
      message: "Move Alan to Team 1",
      history: [{ role: "user", text: `https://docs.google.com/document/d/${DOC}/edit` }],
    });
    expect(fetchDoc).not.toHaveBeenCalled();
    // A link in this very message is still read, builder or not.
    await call(d, "Bearer tok", { ...body, message: `https://docs.google.com/document/d/${DOC}/edit` });
    expect(fetchDoc).toHaveBeenCalledTimes(1);
  });
});

describe("handleAssistant — an activity's rubric", () => {
  const rubric = {
    kind: "criteria",
    activity: { title: "Week 3 Combo", type: "combo", total: 20, completion: false },
    questions: [{ ref: "q1", label: "1", points: 3 }],
    items: [{ ref: "r1", question: "q1", description: "Work is complete", award: 3 }],
    canAuthor: true,
  };
  const edit = { name: "edit_criteria", input: { summary: "Makes question 1 out of 5.", questions: [{ question: "q1", points: 5 }] } };

  it("offers edit_criteria, and shows the rubric, only while it is open", async () => {
    const d = deps({ model: vi.fn<Model>(async () => ({ text: "", toolCalls: [edit] })) });
    await call(d);
    const closed = vi.mocked(d.model as Model).mock.calls[0][0];
    expect(closed.tools.map((t) => t.name)).not.toContain("edit_criteria");
    expect(closed.system).not.toContain("The activity's questions and criteria on screen");

    const out = await call(d, "Bearer tok", { ...body, message: "make question 1 out of 5", form: rubric });
    const open = vi.mocked(d.model as Model).mock.calls[1][0];
    expect(open.tools.map((t) => t.name)).toContain("edit_criteria");
    expect(open.tools.map((t) => t.name)).not.toContain("fill_team_eval");
    expect(open.system).toContain(`=== The activity's questions and criteria on screen ===\nShe has the rubric of the activity "Week 3 Combo"`);
    expect(out.body).toMatchObject({
      ok: true,
      reply: { kind: "proposal", proposals: [{ kind: "criteria", questions: [{ question: "q1", label: null, points: 5 }] }] },
    });
  });

  it("refuses a rubric that is not well-formed before the model is called", async () => {
    const d = deps();
    const out = await call(d, "Bearer tok", { ...body, form: { ...rubric, items: [{ ...rubric.items[0], question: "q7" }] } });
    expect(out.status).toBe(400);
    expect(d.model).not.toHaveBeenCalled();
  });
});

describe("handleAssistant — a project's rubric", () => {
  const rubric = {
    kind: "rubric",
    project: "Final project",
    categories: [{ name: "Design", levels: ["1", "2", "3", "4", "5"], measured: false, unit: "" }],
    graded: false,
  };
  const teamwork = {
    name: "fill_rubric",
    input: { summary: "Adds a Teamwork category.", category_edits: [{ category: 2, name: "Teamwork" }] },
  };

  it("offers fill_rubric, and shows the rubric, only while it is open", async () => {
    const d = deps({ model: vi.fn<Model>(async () => ({ text: "", toolCalls: [teamwork] })) });
    await call(d);
    const closed = vi.mocked(d.model as Model).mock.calls[0][0];
    expect(closed.tools.map((t) => t.name)).not.toContain("fill_rubric");

    const out = await call(d, "Bearer tok", { ...body, message: "add a teamwork category", form: rubric });
    const open = vi.mocked(d.model as Model).mock.calls[1][0];
    expect(open.tools.map((t) => t.name)).toContain("fill_rubric");
    expect(open.tools.map((t) => t.name)).not.toContain("edit_criteria");
    expect(open.tools.map((t) => t.name)).not.toContain("fill_team_eval");
    expect(open.system).toContain('=== The project rubric on screen ===\nShe has the rubric of the project "Final project" open');
    expect(out.body).toMatchObject({
      ok: true,
      reply: { kind: "proposal", proposals: [{ kind: "rubric", categoryEdits: [{ position: 2, name: "Teamwork" }] }] },
    });
  });
});
