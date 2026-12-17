// "+ Activity" offers only the kinds whose buckets the class has (0067).

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddActivityMenu, type NewKind } from "./AddActivityMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function openWith(kinds?: NewKind[]) {
  await act(async () => root.render(<AddActivityMenu disabled={false} kinds={kinds} onPick={vi.fn()} />));
  const toggle = host.querySelector("button") as HTMLButtonElement;
  if (!toggle.disabled) await act(async () => toggle.click());
  return toggle;
}
const items = () => [...host.querySelectorAll('[role="menuitem"] b')].map((b) => b.textContent);

describe("+ Activity", () => {
  it("offers every kind when the class has every bucket", async () => {
    await openWith();
    expect(items()).toEqual(["Activity", "Live questions", "Quiz", "Team evaluation"]);
  });

  it("leaves out the kinds whose buckets are off", async () => {
    await openWith(["activity"]);
    expect(items()).toEqual(["Activity"]);
  });

  it("offers a quiz when the class has formative checks", async () => {
    await openWith(["activity", "quiz"]);
    expect(items()).toEqual(["Activity", "Quiz"]);
  });

  it("can't be opened when the class has no kind of activity on", async () => {
    const toggle = await openWith([]);
    expect(toggle.disabled).toBe(true);
    expect(toggle.title).toBe("This class has no kind of activity switched on.");
  });
});
