"use client";

// What saving a changed rubric does to grades already given, and the question
// that says so before it happens. The project editor and the Rubric page both
// save a rubric, and both ask this.
//
// Taking a category out deletes its scores; adding one reopens every done
// grading (0059), and so does turning a measured one back into a score alone,
// for the gradings that gave it a number and no reason (0062).

import type { CategoryDraft } from "@/projects/defaults";
import { isMeasured } from "@/projects/model";
import type { ProjectSnapshot } from "@/projects/types";
import { ConfirmDialog } from "../ConfirmDialog";

export interface RubricConsequences {
  /** Each consequence, in words. */
  lines: string[];
  /** Scores already given would be deleted. */
  deletes: boolean;
}

/** What saving `drafts` over the saved rubric does to grades already given; null when nothing. */
export function rubricConsequences(
  snap: Pick<ProjectSnapshot, "categories" | "gradings" | "scores">,
  drafts: CategoryDraft[],
): RubricConsequences | null {
  const kept = new Set(drafts.map((c) => c.id));
  const removed = snap.categories.filter((c) => !kept.has(c.id));
  const lostScores = snap.scores.filter((s) => removed.some((c) => c.id === s.category_id) && s.score !== null);
  const was = new Set(snap.categories.map((c) => c.id));
  const added = drafts.filter((c) => !was.has(c.id));
  const done = snap.gradings.filter((g) => g.done_at).length;
  // Measured, and now a score alone: a number no longer stands in for a reason.
  const unmeasured = drafts.filter(
    (c) => !isMeasured(c) && isMeasured(snap.categories.find((o) => o.id === c.id) ?? {}),
  );
  const reopened = snap.gradings.filter(
    (g) =>
      g.done_at &&
      unmeasured.some((c) => {
        const s = snap.scores.find((x) => x.team_id === g.team_id && x.slot === g.slot && x.category_id === c.id);
        return !s?.reason.trim();
      }),
  ).length;
  const lines: string[] = [];
  if (lostScores.length) {
    lines.push(
      `Removing ${removed.map((c) => c.name || "a category").join(" and ")} deletes ${lostScores.length} ${
        lostScores.length === 1 ? "score" : "scores"
      } already given.`,
    );
  }
  if (added.length && done) {
    lines.push(
      `${done} ${done === 1 ? "grading is" : "gradings are"} marked done. ${
        done === 1 ? "It goes" : "They go"
      } back to in progress until the new ${added.length === 1 ? "category is" : "categories are"} scored.`,
    );
  } else if (reopened) {
    // (A new category already reopens every done grading.)
    lines.push(
      `${unmeasured.map((c) => c.name || "A category").join(" and ")} will need a reason again, not just a number. ${reopened} done ${
        reopened === 1 ? "grading goes" : "gradings go"
      } back to in progress until ${reopened === 1 ? "it has one" : "they have one"}.`,
    );
  }
  return lines.length ? { lines, deletes: lostScores.length > 0 } : null;
}

/** "Save these changes?", with what they do. Red when scores would be deleted. */
export function ConsequencesDialog({
  consequences,
  busy,
  onConfirm,
  onCancel,
}: {
  consequences: RubricConsequences;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      title="Save these changes?"
      body={
        <>
          {consequences.lines.map((l) => (
            <p key={l} style={{ margin: "0 0 8px" }}>
              {l}
            </p>
          ))}
        </>
      }
      confirmLabel="Save"
      busy={busy}
      busyLabel="Saving…"
      tone={consequences.deletes ? "danger" : "primary"}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
