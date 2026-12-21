# Collage-Team

## Rules and what enforces them

Each rule is paired with the check that fails when it is broken. A rule with no check is a judgment call. When a correction repeats a rule that has no check, add the check in the same change.

| Rule | Enforced by |
| --- | --- |
| No small gray text and no orange text. A screen must be understandable without a caption explaining it: use a clear label, a button, a selected state, or a number. Words that are needed are body text at `--fv-sm` or larger in the normal colour. | `src/smallPrint.test.ts` (in `npm test`) fails when any file holds more small print than `src/smallPrint.baseline.json` allows. The baseline only goes down: `node scripts/small-print.mjs --lower`. |
