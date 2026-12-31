// Choosing a team (0075) as a student reads it: what each team offers them,
// and what is left once choosing is over. The database decides who gets a
// seat; this is what the screen makes of its answer.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamPick } from "@/checkins/picks";

const joinTeam = vi.fn(async (_id: string) => undefined);
const leaveTeam = vi.fn(async (_id: string) => undefined);
vi.mock("@/checkins/picks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/checkins/picks")>()),
  joinTeam,
  leaveTeam,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { TeamPicks, pickLabel } = await import("./TeamPicks");

const ada = { id: "ada", name: "Ada Lovelace" };
const bo = { id: "bo", name: "Bo Diaz" };
const open: TeamPick = {
  set_id: "set1",
  name: "Chosen by students",
  whole_class: true,
  project_ids: [],
  team_size: 2,
  closes_at: null,
  refusal: null,
  my_team_id: "t2",
  teams: [
    { id: "t1", name: "Team 1", members: [bo, { id: "cy", name: "Cy" }], refusal: "Team 1 is full." },
    { id: "t2", name: "Team 2", members: [ada], refusal: null },
    { id: "t3", name: "Team 3", members: [{ id: "dee", name: "Dee" }], refusal: "Team 3 is in another section." },
    { id: "t4", name: "Team 4", members: [], refusal: null },
  ],
};

let host: HTMLDivElement;
let root: Root;
const reload = vi.fn(async () => undefined);
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
const mount = (picks: TeamPick[]) =>
  act(async () => root.render(<TeamPicks picks={picks} error={null} studentId="ada" reload={reload} />));
const card = (name: string) => host.querySelector(`section[aria-label="${name}"]`) as HTMLElement;
const button = (name: string) => card(name).querySelector("button");

describe("choosing a team", () => {
  it("offers a switch where there is a seat, and says why where there isn't", async () => {
    await mount([open]);
    expect(button("Team 2")?.textContent).toBe("Leave");
    expect(button("Team 4")?.textContent).toBe("Switch here");
    expect(button("Team 1")?.textContent).toBe("Full");
    expect(button("Team 1")?.disabled).toBe(true);
    expect(button("Team 3")).toBeNull();
    expect(card("Team 3").textContent).toContain("Team 3 is in another section.");
    await act(async () => button("Team 4")?.click());
    expect(joinTeam).toHaveBeenCalledWith("t4");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("shows what the database said when a seat has gone, and reads the list again", async () => {
    joinTeam.mockRejectedValueOnce(new Error("Team 4 is full."));
    await mount([open]);
    await act(async () => button("Team 4")?.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Team 4 is full.");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("leaves nothing to press once it is closed", async () => {
    await mount([{ ...open, refusal: "Choosing teams is closed.", teams: [open.teams[1]] }]);
    expect(host.querySelector("h1")?.textContent).toBe("Your team");
    expect(host.textContent).toContain("Choosing teams is closed.");
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("the way in", () => {
  it("is to choose while any open set has no team of theirs, then to change one", () => {
    expect(pickLabel([open])).toBe("Change team");
    expect(pickLabel([open, { ...open, my_team_id: null }])).toBe("Choose your team");
    expect(pickLabel([{ ...open, my_team_id: null, refusal: "Choosing teams is closed." }])).toBeNull();
  });
});
