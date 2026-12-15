// The Workspace screens on the in-memory boards: the student's toolbox, its
// board and the way back from Progress, and the teaching team's replay of one
// person's steps. [W1-ui]

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BoardScreen, WorkspaceHome } from "@/student/workspace/Workspace";
import { BoardReplay } from "@/faculty/workspace/BoardReplay";
import { TraceProgress } from "@/student/trace/TraceProgress";
import { createOfflineAssistant } from "@/student/trace/assistant";
import { createFixtureTraceData } from "@/trace/fixtureAdapter";
import { createFixtureBoards } from "./fixture";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  host.className = "sv";
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
const button = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === name);
const type = (el: HTMLTextAreaElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("[W1-ui] the student Workspace", () => {
  it("is two tiles, the idea board and Progress, and each opens its tool", async () => {
    const opened: string[] = [];
    await act(async () =>
      root.render(
        <WorkspaceHome eyebrow="MG486 · Team Alpha" onOpenBoard={() => opened.push("board")} onOpenProgress={() => opened.push("progress")} />,
      ),
    );
    const tiles = [...host.querySelectorAll<HTMLButtonElement>(".ws-tool")];
    expect(tiles.map((t) => t.textContent)).toEqual(["Idea board", "Progress"]);
    await act(async () => tiles[1].click());
    await act(async () => tiles[0].click());
    expect(opened).toEqual(["progress", "board"]);
  });

  it("leaves Progress out when there is nowhere to open it", async () => {
    await act(async () => root.render(<WorkspaceHome eyebrow="" onOpenBoard={() => undefined} />));
    expect([...host.querySelectorAll(".ws-tool")].map((t) => t.textContent)).toEqual(["Idea board"]);
  });

  it("Progress, opened from its tile, leads back to the Workspace", async () => {
    let back = 0;
    await act(async () =>
      root.render(
        <TraceProgress
          data={createFixtureTraceData({ role: "student", personId: "ba" })}
          assistant={createOfflineAssistant()}
          onOpenChat={() => undefined}
          back={{ label: "Workspace", onClick: () => back++ }}
        />,
      ),
    );
    await settle();
    expect(host.querySelector("h1")?.textContent).toBe("Progress");
    expect(host.querySelector(".sv-pg-tl")).not.toBeNull();
    await act(async () => button("‹ Workspace")!.click());
    expect(back).toBe(1);
  });

  it("adds a note and spends a vote, with no replay on the student's side", async () => {
    const boards = createFixtureBoards();
    await act(async () => root.render(<BoardScreen data={boards.for({ role: "student", personId: "ba" })} onBack={() => undefined} />));
    await settle();
    expect(host.querySelector(".ws-left")?.textContent).toContain("3 left");
    expect([...host.querySelectorAll(".ib-colname")].map((h) => h.textContent)).toEqual([
      "Ideas",
      "Evidence gaps",
      "Definitions",
      "What the market says",
      "Parked",
    ]);
    expect(host.querySelector(".br-bar, .br-play, input[type=range]")).toBeNull();

    await act(async () => host.querySelector<HTMLButtonElement>(".ib-col .ib-add")!.click());
    const box = host.querySelector<HTMLTextAreaElement>(".ib-compose")!;
    await act(async () => type(box, "Ask three support leads"));
    await act(async () => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    const added = [...host.querySelectorAll(".ib-note")].find((n) => n.textContent?.includes("Ask three support leads"));
    expect(added).toBeTruthy();

    await act(async () => added!.querySelector<HTMLButtonElement>(".ib-vote")!.click());
    await settle();
    expect(host.querySelector(".ws-left")?.textContent).toContain("2 left");
    const seen = await boards.for({ role: "staff", personId: "staff1" }).teamBoard("alpha");
    expect(seen.steps.at(-1)?.event).toMatchObject({ kind: "vote", on: true });
  });
});

describe("[W1-ui] the teaching team's replay", () => {
  it("walks through one person's steps, theirs bright and the rest faded, and can't change anything", async () => {
    host.className = "fv";
    const boards = createFixtureBoards();
    let who: string | null = null;
    const render = () =>
      act(async () =>
        root.render(
          <BoardReplay
            data={boards.for({ role: "staff", personId: "staff1" })}
            teamId="alpha"
            who={who}
            onWho={(w) => {
              who = w;
            }}
          />,
        ),
      );
    await render();
    await settle();
    expect(host.querySelector(".br-cap")?.textContent).toBe("The board as it is now.");
    const people = [...host.querySelectorAll(".br-person")].map((b) => b.textContent);
    expect(people[0]).toContain("Everyone");
    expect(people.some((p) => p?.includes("Mei L.") && p.includes("3 notes"))).toBe(true);

    await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".br-person")].find((b) => b.textContent?.includes("Mei L."))!.click());
    expect(who).toBe("ml");
    await render();
    await settle();
    expect(host.querySelector(".br-count")?.textContent).toBe("1 of 11");
    expect(host.querySelector(".br-cap")?.textContent).toContain("Mei L.");
    expect(host.querySelector(".br-cap")?.textContent).toContain("added “Only one interview so far, and it was a friend”");
    expect(host.querySelectorAll(".ib-note.ring")).toHaveLength(1);
    expect(host.querySelectorAll(".ib-note.dim").length).toBeGreaterThan(0);

    expect(host.querySelectorAll(".ib-add, .ib-addcol, button.ib-vote, .ib-whyin, .ib-compose")).toHaveLength(0);
    expect(button("Play")).toBeTruthy();
  });
});
