// Shared UX checks for Trace journeys. Every journey uses both:
//
//   const j = journey(page, "S1 next step", 2);   // [id] name, action budget
//   await j.act("open the next milestone", () => page.getByRole(...).click());
//   await j.done();                                // fails if over budget
//   await expectAccessible(page, "student progress");
//
// Results go to .trace-eval/*.jsonl, which scripts/trace-eval.mjs reads to
// build the scoreboard and compare with evals/trace/baseline.json.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { appendFileSync, mkdirSync } from "node:fs";

const OUT = ".trace-eval";

function record(file: string, row: object) {
  mkdirSync(OUT, { recursive: true });
  appendFileSync(`${OUT}/${file}`, `${JSON.stringify({ ...row, project: test.info().project.name })}\n`);
}

/** WCAG 2.1 AA on the current page: no serious or critical violations. */
export async function expectAccessible(page: Page, screen: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  record("a11y.jsonl", { screen, serious: bad.length, rules: bad.map((v) => v.id) });
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`), `${screen}: accessibility`).toEqual([]);
}

/**
 * A task as a person does it, counted in actions (click, type, key). `budget`
 * is the most actions the task may take (docs/trace/EVALS.md). Going over fails
 * the journey, so a redesign that buries a task shows up as a failure.
 */
export function journey(page: Page, name: string, budget: number) {
  const started = Date.now();
  let actions = 0;
  return {
    async act(_what: string, fn: () => Promise<unknown>) {
      actions += 1;
      await fn();
    },
    async done() {
      const ms = Date.now() - started;
      record("journeys.jsonl", { name, actions, budget, ms });
      expect(actions, `${name}: took ${actions} actions, budget ${budget}`).toBeLessThanOrEqual(budget);
      void page;
    },
  };
}
