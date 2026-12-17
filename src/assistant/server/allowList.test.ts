import { describe, expect, it, vi } from "vitest";
import { aiVerdict, allowListFrom } from "./allowList";
import { activityAiBucketOn, aiAccess, aiBucketOn } from "./verify";

describe("allowListFrom", () => {
  it("reads addresses separated by commas, spaces or new lines, in any case", () => {
    const allowed = allowListFrom(" Kelly@Harvard.edu, tf@harvard.edu\ncaleb@x.edu ", "production");
    expect(allowed.on).toBe(true);
    expect(allowed.may("kelly@harvard.edu")).toBe(true);
    expect(allowed.may("CALEB@X.EDU")).toBe(true);
    expect(allowed.may("student@harvard.edu")).toBe(false);
    expect(allowed.may(null)).toBe(false);
  });

  it("is off in production without a list — the safe default is nobody", () => {
    const allowed = allowListFrom(undefined, "production");
    expect(allowed.on).toBe(false);
    expect(allowed.may("kelly@harvard.edu")).toBe(false);
  });

  it("lets everyone in with *, in production too — a deliberate choice, never a default", () => {
    const allowed = allowListFrom("*", "production");
    expect(allowed.on).toBe(true);
    expect(allowed.may("anyone@anywhere.com")).toBe(true);
    expect(allowed.may(null)).toBe(false);
  });

  it("lets in a whole domain with @domain, and its subdomains, but nothing that only looks like it", () => {
    const allowed = allowListFrom("@harvard.edu, caleb@collage-ai.com", "production");
    expect(allowed.may("kelly@harvard.edu")).toBe(true);
    expect(allowed.may("tf@SEAS.Harvard.edu")).toBe(true);
    expect(allowed.may("caleb@collage-ai.com")).toBe(true);
    expect(allowed.may("someone@fakeharvard.edu")).toBe(false);
    expect(allowed.may("someone@harvard.edu.evil.com")).toBe(false);
    expect(allowed.may("other@collage-ai.com")).toBe(false);
  });

  it("lets any course owner in while developing locally, so testing needs no setup", () => {
    const allowed = allowListFrom("", "development");
    expect(allowed.on).toBe(true);
    expect(allowed.may("anyone@x.edu")).toBe(true);
  });
});

// The admin page's list and switch (0069) beside the site's own setting.
describe("aiVerdict", () => {
  const nobody = () => false;
  const everyone = () => true;

  it("lets in someone on either list", () => {
    expect(aiVerdict(nobody, { email: "a@x.edu", access: "listed" })).toBe("yes");
    expect(aiVerdict(everyone, { email: "a@x.edu", access: "unlisted" })).toBe("yes");
    expect(aiVerdict(nobody, { email: "a@x.edu", access: "unlisted" })).toBe("unlisted");
  });

  it("keeps everyone out when the admin page has it off, the site's list included", () => {
    expect(aiVerdict(everyone, { email: "a@x.edu", access: "off" })).toBe("off");
  });

  it("leaves the site's list to decide when the database can't say", () => {
    expect(aiVerdict(everyone, { email: "a@x.edu", access: null })).toBe("yes");
    expect(aiVerdict(nobody, { email: "a@x.edu" })).toBe("unlisted");
  });

  it("keeps a class without the AI helper bucket out, whoever is listed", () => {
    expect(aiVerdict(everyone, { email: "a@x.edu", access: "listed", classOn: false })).toBe("class_off");
    expect(aiVerdict(everyone, { email: "a@x.edu", access: "off", classOn: false })).toBe("off");
    expect(aiVerdict(everyone, { email: "a@x.edu", classOn: true })).toBe("yes");
    expect(aiVerdict(everyone, { email: "a@x.edu", classOn: null })).toBe("yes");
  });
});

describe("aiBucketOn", () => {
  const sb = (answer: { data: unknown; error: unknown } | Error) => ({
    rpc: vi.fn(async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    }),
  });

  it("asks bucket_on for the class's Instructor AI helper", async () => {
    const client = sb({ data: false, error: null });
    expect(await aiBucketOn(client as never, "c1")).toBe(false);
    expect(client.rpc).toHaveBeenCalledWith("bucket_on", { cid: "c1", bid: "instructor_ai" });
    expect(await aiBucketOn(sb({ data: true, error: null }) as never, "c1")).toBe(true);
  });

  it("is null when it can't tell: no 0067, an error, or an odd answer", async () => {
    expect(await aiBucketOn(sb({ data: null, error: { message: "Could not find the function" } }) as never, "c1")).toBeNull();
    expect(await aiBucketOn(sb(new Error("network")) as never, "c1")).toBeNull();
    expect(await aiBucketOn(sb({ data: "yes", error: null }) as never, "c1")).toBeNull();
  });

  it("finds an activity's class first", async () => {
    const maybeSingle = vi.fn(async () => ({ data: { course_id: "c9" }, error: null }));
    const eq = vi.fn(() => ({ maybeSingle }));
    const client = {
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq })) })),
      rpc: vi.fn(async () => ({ data: false, error: null })),
    };
    expect(await activityAiBucketOn(client as never, "a1")).toBe(false);
    expect(client.from).toHaveBeenCalledWith("activities");
    expect(eq).toHaveBeenCalledWith("id", "a1");
    expect(client.rpc).toHaveBeenCalledWith("bucket_on", { cid: "c9", bid: "instructor_ai" });

    const missing = { ...client, from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) })) };
    expect(await activityAiBucketOn(missing as never, "a1")).toBeNull();
  });
});

describe("aiAccess", () => {
  const sb = (answer: { data: unknown; error: unknown } | Error) => ({
    rpc: vi.fn(async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    }),
  });

  it("reads my_ai_access", async () => {
    const client = sb({ data: "listed", error: null });
    expect(await aiAccess(client as never)).toBe("listed");
    expect(client.rpc).toHaveBeenCalledWith("my_ai_access");
    expect(await aiAccess(sb({ data: "off", error: null }) as never)).toBe("off");
  });

  it("is null when it can't tell: no 0069, an error, or an answer it doesn't know", async () => {
    expect(await aiAccess(sb({ data: null, error: { message: "Could not find the function" } }) as never)).toBeNull();
    expect(await aiAccess(sb(new Error("network")) as never)).toBeNull();
    expect(await aiAccess(sb({ data: "maybe", error: null }) as never)).toBeNull();
  });
});
