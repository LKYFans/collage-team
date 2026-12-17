"use client";

// The class's own names for the check-in sheet's two scores (0068). Shown to
// the class owner when the class doesn't use AP 50's sheet; AP 50's two names
// are fixed by its rule.

import { useState } from "react";
import { STANDARD_SCORE_NAMES, type ScoreNames } from "@/classRules/ap50/checkinSheet";

export function ScoreNamesEditor({
  names,
  onSave,
}: {
  names: ScoreNames;
  /** Resolves once saved; a rejection is shown here and the editor stays open. */
  onSave: (next: [string, string]) => Promise<void>;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState(names.accuracy);
  const [second, setSecond] = useState(names.discussion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <div className="fv-sub" style={{ fontSize: "var(--fv-2xs)", margin: "0 0 10px" }}>
        Scored 1–5 on &ldquo;{names.accuracy}&rdquo; and &ldquo;{names.discussion}&rdquo;.{" "}
        <button
          type="button"
          className="fv-btn ghost sm"
          onClick={() => {
            setFirst(names.accuracy);
            setSecond(names.discussion);
            setError(null);
            setOpen(true);
          }}
        >
          Rename the scores
        </button>
      </div>
    );
  }

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave([first.trim() || STANDARD_SCORE_NAMES[0], second.trim() || STANDARD_SCORE_NAMES[1]]);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fv-card" style={{ padding: 14, margin: "0 0 12px", maxWidth: 560 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div className="fv-field">
          <label className="fv-eyebrow" htmlFor="fv-score-1">
            First score
          </label>
          <input id="fv-score-1" className="fv-in quiet" value={first} onChange={(e) => setFirst(e.target.value)} />
        </div>
        <div className="fv-field">
          <label className="fv-eyebrow" htmlFor="fv-score-2">
            Second score
          </label>
          <input id="fv-score-2" className="fv-in quiet" value={second} onChange={(e) => setSecond(e.target.value)} />
        </div>
        <button type="button" className="fv-btn primary sm" disabled={busy} onClick={() => void save()}>
          Save
        </button>
        <button type="button" className="fv-btn ghost sm" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      <div className="fv-sub" style={{ fontSize: "var(--fv-2xs)", marginTop: 8 }}>
        Renaming changes the headings only. Scores already given keep their numbers.
      </div>
      {error ? (
        <div role="alert" style={{ color: "var(--fv-red, #b91c1c)", fontSize: "var(--fv-2xs)", marginTop: 6 }}>
          {error}
        </div>
      ) : null}
    </div>
  );
}
