"use client";

// One grader's sheet for one team: who's grading, then every category of the
// rubric — what a 5 down to a 1 looks like, pick one, and say why. Reasons
// given before in the same category are offered underneath, so a grader who
// wrote "7 parts, cool pulley that actuates" for one team can use it again for
// the next. It saves as they go. "Mark done" needs a name, a score and a
// reason in every category (0059 checks too); once done the sheet is locked
// until it's reopened.
//
// A measured category (0062) has a box for the number too — the run's time —
// with the unit the instructor set beside it. The number stands in for the
// reason, which is there for anything else worth saying, or for why there's
// no number at all.
//
// A panel's rubric (0067) has two more kinds. A requirement is Met or Not met,
// with a reason when it isn't. A notes box is somewhere to write — who answered
// which question, the news item, what the audit flagged — and asks for nothing.
// Under each name is what to look for, and a "Judges only" tag on anything
// students will never see. A requirement can cap a score while it isn't met:
// the levels above the cap can't be picked, and one already picked has to come
// down before the grading can be marked done.
//
// What's on screen is this sheet's own copy, saved from here in order, per
// category. The project around it re-reads whenever anyone writes, and the
// copy takes those changes in — except where this grader has something of
// their own not yet saved, which wins until it is. A read-only sheet simply
// shows what's saved. If someone else starts writing to the same slot (two
// graders both took "Grader 1"), the sheet says so and offers a free one,
// if the team has one.
//
// Taking a slot by mistake isn't a commitment. A sheet this visit opened and
// then emptied again — a score tapped and untapped — is let go on the way
// out, so the team shows nobody grading it. Any other sheet that isn't done
// has "Remove grader", which gives the slot back, scores and all.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TeamWithMembers } from "@/checkins/types";
import { AutoTextarea } from "@/teameval/AutoTextarea";
import { clearGrading, releaseGrading, saveGraderName, saveScore, setGradingDone } from "@/projects/data";
import {
  capOn,
  earlierReasons,
  fmtMeasure,
  fmtPercent,
  gradingOf,
  isCheck,
  isMeasured,
  isNote,
  isScored,
  nothingLeft,
  outOf,
  scoresOf,
  slotsFor,
  weightedPercent,
  weightsOf,
  whatsLeft,
  type Cap,
  type Draft,
} from "@/projects/model";
import {
  REASON_MAX,
  type GradingKey,
  type ProjectCategory,
  type ProjectGrading,
  type ProjectScore,
  type ProjectSnapshot,
} from "@/projects/types";
import { ConfirmDialog } from "../ConfirmDialog";
import type { FacultyData } from "../FacultyApp";
import { FIcon } from "../icons";
import { MeasureField } from "./MeasureField";
import { TopBar } from "./TopBar";

/** Best first, left to right, the way the rubric is read. */
const SCORES = [5, 4, 3, 2, 1] as const;
const TYPING_MS = 700;
const NAME_MAX = 120;
/** How long Back waits for saves still on their way before going anyway. */
const BACK_WAIT_MS = 5000;

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved" } | { kind: "failed"; message: string };

const same = (a: Draft | undefined, b: Draft | undefined) =>
  (a?.score ?? null) === (b?.score ?? null) &&
  (a?.reason ?? "") === (b?.reason ?? "") &&
  (a?.value ?? null) === (b?.value ?? null) &&
  (a?.met ?? null) === (b?.met ?? null);

/** Nothing picked, nothing measured, no verdict and nothing said. */
const blank = (d: Draft | undefined) =>
  !d || (d.score === null && !d.reason.trim() && (d.value ?? null) === null && (d.met ?? null) === null);

const draftOf = (r: Pick<ProjectScore, "score" | "reason" | "value"> & Partial<Pick<ProjectScore, "met">>): Draft => ({
  score: r.score,
  reason: r.reason,
  value: r.value ?? null,
  met: r.met ?? null,
});

const draftsFrom = (rows: ProjectScore[]) => new Map<string, Draft>(rows.map((r) => [r.category_id, draftOf(r)]));

const norm = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function GradingSheet({
  data,
  snap,
  team,
  slot,
  me,
  canGrade,
  onBack,
  onTeams,
  onSlot,
  onGrading,
  onScore,
  onError,
}: {
  data: FacultyData;
  snap: ProjectSnapshot;
  team: TeamWithMembers;
  slot: number;
  me: string;
  canGrade: boolean;
  onBack: () => void;
  /** Straight to the project's team list: where a grader goes next once done. */
  onTeams: () => void;
  /** Open another slot on this team. */
  onSlot: (slot: number) => void;
  /** A grading row saved — or, with null, thrown away. */
  onGrading: (row: ProjectGrading | null, key?: { team_id: string; slot: number }) => void;
  onScore: (row: ProjectScore) => void;
  onError: (e: unknown) => void;
}) {
  const { categories } = snap;
  const key: GradingKey = useMemo(
    () => ({ projectId: snap.project.id, teamId: team.id, slot }),
    [snap.project.id, team.id, slot],
  );
  const grading = gradingOf(snap.gradings, team.id, slot);
  const done = Boolean(grading?.done_at);
  const readOnly = !canGrade || done;

  // ----------------------------------------------------- this sheet's copy
  const initialScores = useRef(scoresOf(snap.scores, team.id, slot));
  const [drafts, setDrafts] = useState<Map<string, Draft>>(() => draftsFrom(initialScores.current));
  const [name, setName] = useState(() => grading?.grader_name || (canGrade ? me : ""));
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const nameRef = useRef(name);
  nameRef.current = name;
  /** What the database last said, per category, and for the name. */
  const saved = useRef(draftsFrom(initialScores.current));
  const savedName = useRef(grading?.grader_name ?? "");
  /** Whether the grading row exists yet. */
  const opened = useRef(Boolean(grading));
  /** It existed before this visit: someone's, so leaving never lets it go. */
  const foundOpen = useRef(Boolean(grading));
  /** This visit wrote to it. */
  const wrote = useRef(false);

  /** What's saved for this grading, as the project last read it. */
  const serverRows = useMemo(() => scoresOf(snap.scores, team.id, slot), [snap.scores, team.id, slot]);

  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [busy, setBusy] = useState<"done" | "reopen" | "clear" | null>(null);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  /** What didn't save, while Back is asking whether to leave without it. */
  const [unsaved, setUnsaved] = useState<string | null>(null);

  // ------------------------------------------------------------- saving
  /** One queue per category (and one for the name), so writes land in order. */
  const chains = useRef(new Map<string, Promise<void>>());
  const inFlight = useRef(0);
  const timers = useRef(new Map<string, { t: ReturnType<typeof setTimeout>; run: () => void }>());
  /**
   * Lanes whose last save failed. They stay "Not saved" until a save of that
   * same lane works — a later success somewhere else says nothing about them —
   * and they're tried again on the next edit, on Retry, on leaving, and
   * before Mark done.
   */
  const failed = useRef(new Set<string>());
  const lastError = useRef("That didn't save.");
  /** False once the sheet is gone, and its "Not saved" with it. */
  const alive = useRef(true);
  /** Lanes already reported after it went (or let go by Leave anyway): said once, not per retry. */
  const reported = useRef(new Set<string>());

  /** A lane as a person would name it. */
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const laneName = useCallback(
    (lane: string) =>
      lane === "name" ? "The grader's name" : (categoriesRef.current.find((c) => c.id === lane)?.name ?? "A score"),
    [],
  );
  /** A save that failed after the sheet closed: said in the app's banner, which is still there. */
  const lostRef = useRef<(lane: string) => void>(() => undefined);
  lostRef.current = (lane) =>
    onError(new Error(`${team.name}, Grader ${slot}: ${laneName(lane)} didn't save. ${lastError.current}`));

  const report = useCallback(() => {
    if (failed.current.size) setSave({ kind: "failed", message: lastError.current });
    else if (inFlight.current > 0) setSave({ kind: "saving" });
    else setSave({ kind: "saved" });
  }, []);

  const enqueue = useCallback(
    (lane: string, job: () => Promise<void>): Promise<void> => {
      const next = (chains.current.get(lane) ?? Promise.resolve()).then(async () => {
        inFlight.current += 1;
        report();
        try {
          await job();
          failed.current.delete(lane);
        } catch (e) {
          failed.current.add(lane);
          lastError.current = e instanceof Error ? e.message : "That didn't save.";
          if (!alive.current && !reported.current.has(lane)) {
            reported.current.add(lane);
            lostRef.current(lane);
          }
        } finally {
          inFlight.current -= 1;
          report();
        }
      });
      chains.current.set(lane, next);
      return next;
    },
    [report],
  );

  const writeName = useCallback(async () => {
    const want = nameRef.current.trim();
    if (want === savedName.current) return;
    const row = await saveGraderName(key, want);
    savedName.current = row.grader_name;
    opened.current = true;
    wrote.current = true;
    onGrading(row);
  }, [key, onGrading]);

  const saveName = useCallback(() => enqueue("name", writeName), [enqueue, writeName]);

  const saveCategory = useCallback(
    (categoryId: string) =>
      enqueue(categoryId, async () => {
        const d = draftsRef.current.get(categoryId) ?? { score: null, reason: "" };
        if (same(d, saved.current.get(categoryId))) return;
        // The name goes first, so a grading never shows up on other phones as
        // somebody nameless.
        if (nameRef.current.trim() && nameRef.current.trim() !== savedName.current) await writeName();
        // Only a measured category's write carries its number, and only a
        // requirement's its verdict: a scale's leaves both alone, and works on
        // a database without 0062 or 0067.
        const c = categoriesRef.current.find((x) => x.id === categoryId) ?? {};
        const row = await saveScore(
          key,
          categoryId,
          isMeasured(c)
            ? { score: d.score, reason: d.reason, value: d.value ?? null }
            : isCheck(c)
              ? { score: null, reason: d.reason, met: d.met ?? null }
              : { score: d.score, reason: d.reason },
        );
        saved.current.set(categoryId, draftOf(row));
        opened.current = true;
        wrote.current = true;
        onScore(row);
      }),
    [enqueue, key, onScore, writeName],
  );

  const later = (lane: string, run: () => void) => {
    const was = timers.current.get(lane);
    if (was) clearTimeout(was.t);
    const t = setTimeout(() => {
      timers.current.delete(lane);
      run();
    }, TYPING_MS);
    timers.current.set(lane, { t, run });
  };
  const now = (lane: string) => {
    const was = timers.current.get(lane);
    if (!was) return;
    clearTimeout(was.t);
    timers.current.delete(lane);
    was.run();
  };
  const flushAll = () => [...timers.current.keys()].forEach(now);
  const settled = () => Promise.all([...chains.current.values()]);
  /** Try every failed lane again. */
  const retryFailed = useCallback(() => {
    for (const lane of [...failed.current]) {
      if (timers.current.has(lane)) continue;
      void (lane === "name" ? saveName() : saveCategory(lane));
    }
  }, [saveName, saveCategory]);
  const retryRef = useRef(retryFailed);
  retryRef.current = retryFailed;

  // ------------------------------------------------------ letting it go
  const doneRef = useRef(done);
  doneRef.current = done;
  const serverRowsRef = useRef(serverRows);
  serverRowsRef.current = serverRows;

  /**
   * This visit opened the grading and has since emptied it again — a score
   * tapped and tapped back, a reason typed and deleted. That isn't grading
   * anyone, so the slot goes back to not started. Only once everything has
   * saved, and only if the database agrees it's empty and still under this
   * sheet's name: a slot that was already open, or that someone else has
   * written to, stays as it is.
   */
  const letGoIfEmpty = async (): Promise<void> => {
    if (!wrote.current || foundOpen.current || !opened.current || doneRef.current) return;
    if (failed.current.size || inFlight.current > 0 || timers.current.size) return;
    if (![...draftsRef.current.values()].every(blank) || !serverRowsRef.current.every(blank)) return;
    wrote.current = false;
    try {
      if (!(await releaseGrading(key, savedName.current))) return;
      opened.current = false;
      savedName.current = "";
      saved.current = new Map();
      onGrading(null, { team_id: team.id, slot });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      onError(new Error(`${team.name}, Grader ${slot} is still down as in progress: ${why}`));
    }
  };
  const letGoRef = useRef(letGoIfEmpty);
  letGoRef.current = letGoIfEmpty;

  // Leaving with something still waiting to be typed out, or not yet saved:
  // save it on the way. This is every way out that isn't the sheet's own Back
  // (the sidebar, the browser's Back, another slot), so a save that fails
  // from here on is reported, not shown. A sheet left empty is let go once
  // those saves are in.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const { t, run } of timers.current.values()) {
        clearTimeout(t);
        run();
      }
      timers.current.clear();
      retryRef.current();
      void Promise.all([...chains.current.values()]).then(() => letGoRef.current());
    };
  }, []);

  // ---------------------------------------------- what others have written
  // Take in what's saved for each category this grader has nothing unsaved
  // in — someone grading the same slot elsewhere, or this grader on another
  // device. A category with an edit still on its way keeps the edit.
  useEffect(() => {
    let next: Map<string, Draft> | null = null;
    for (const row of serverRows) {
      const server = draftOf(row);
      const was = saved.current.get(row.category_id);
      if (same(server, was)) continue;
      const mine = draftsRef.current.get(row.category_id);
      if (!same(mine, was) || timers.current.has(row.category_id) || failed.current.has(row.category_id)) continue;
      saved.current.set(row.category_id, server);
      next ??= new Map(draftsRef.current);
      next.set(row.category_id, server);
    }
    if (next) {
      draftsRef.current = next;
      setDrafts(next);
    }
  }, [serverRows]);

  /**
   * Somebody else has put their name on this slot since this sheet last saved
   * or loaded it: two graders on one slot write over each other. A name that
   * matches this sheet's is the same person, and isn't anyone else.
   */
  const serverName = grading?.grader_name ?? "";
  const clash =
    canGrade &&
    !done &&
    norm(serverName) !== "" &&
    norm(serverName) !== norm(savedName.current) &&
    norm(serverName) !== norm(name);
  /** A slot of this team's that nobody has taken, if there is one: a team gets no more than the project asks for. */
  const freeSlot = useMemo(() => {
    const used = new Set(snap.gradings.filter((g) => g.team_id === team.id).map((g) => g.slot));
    return slotsFor(snap.project, snap.gradings, team.id).find((n) => n !== slot && !used.has(n)) ?? null;
  }, [snap.project, snap.gradings, team.id, slot]);

  // --------------------------------------------------------------- edits
  // The ref is updated here, synchronously, not inside a state updater: the
  // save queued right after reads it, and React may not have run an updater
  // by then — a second tap would then save what the first one left.
  const setDraft = (categoryId: string, change: Partial<Draft>) => {
    const next = new Map(draftsRef.current);
    const was = next.get(categoryId) ?? { score: null, reason: "" };
    next.set(categoryId, { ...was, ...change });
    draftsRef.current = next;
    setDrafts(next);
  };

  const pick = (categoryId: string, n: number) => {
    if (readOnly) return;
    const was = draftsRef.current.get(categoryId)?.score ?? null;
    // Pressing the picked score again unpicks it: a mis-tap isn't permanent.
    setDraft(categoryId, { score: was === n ? null : n });
    const pending = timers.current.get(categoryId);
    if (pending) {
      clearTimeout(pending.t);
      timers.current.delete(categoryId);
    }
    void saveCategory(categoryId);
    retryFailed();
  };

  /** A requirement's verdict. Pressing it again takes it back, as a score does. */
  const judge = (categoryId: string, met: boolean) => {
    if (readOnly) return;
    const was = draftsRef.current.get(categoryId)?.met ?? null;
    setDraft(categoryId, { met: was === met ? null : met });
    const pending = timers.current.get(categoryId);
    if (pending) {
      clearTimeout(pending.t);
      timers.current.delete(categoryId);
    }
    void saveCategory(categoryId);
    retryFailed();
  };

  const write = (categoryId: string, reason: string) => {
    if (readOnly) return;
    setDraft(categoryId, { reason });
    later(categoryId, () => void saveCategory(categoryId));
    retryFailed();
  };

  /** A measured category's number, saved once they stop typing, as a reason is. */
  const measure = (categoryId: string, value: number | null) => {
    if (readOnly) return;
    setDraft(categoryId, { value });
    later(categoryId, () => void saveCategory(categoryId));
    retryFailed();
  };

  const reuse = (categoryId: string, reason: string) => {
    if (readOnly) return;
    setDraft(categoryId, { reason });
    const pending = timers.current.get(categoryId);
    if (pending) {
      clearTimeout(pending.t);
      timers.current.delete(categoryId);
    }
    void saveCategory(categoryId);
    retryFailed();
  };

  const rename = (v: string) => {
    if (readOnly) return;
    setName(v);
    nameRef.current = v;
    // Typing a name saves it, which opens the grading. The name filled in
    // for them isn't saved until their first score: opening a sheet to look
    // isn't a claim on the slot.
    later("name", () => void saveName());
  };

  // ------------------------------------------------------ done, and back
  const left = whatsLeft(categories, drafts, name);
  const ready = nothingLeft(left);
  const unscored = new Set(left.unscored);
  const unexplained = new Set(left.unexplained);
  const overCap = new Set(left.overCap);

  /** Bring the first thing still missing into view, and into focus. */
  const showMissing = () => {
    const c = categories.find((x) => unscored.has(x.id) || unexplained.has(x.id) || overCap.has(x.id));
    const target = left.name ? "pj-name" : c ? `pj-cat-${c.id}` : null;
    const el = target ? document.getElementById(target) : null;
    if (!el) return;
    el.scrollIntoView?.({ block: "center", behavior: "smooth" });
    // Unexplained and measured: the number is what's usually missing.
    const missing = c && unexplained.has(c.id) ? `pj-${isMeasured(c) ? "measure" : "why"}-${c.id}` : null;
    const field = left.name ? el : missing ? document.getElementById(missing) : null;
    (field as HTMLElement | null)?.focus({ preventScroll: true });
  };

  const markDone = async () => {
    setTried(true);
    if (!ready) {
      // Pressing it early is how a grader finds out what's missing: take them
      // to it rather than describe it.
      showMissing();
      return;
    }
    if (busy || clash) return;
    setBusy("done");
    try {
      flushAll();
      await settled();
      // Anything a failed save left behind goes again, before the database
      // is asked to check it.
      if (nameRef.current.trim() !== savedName.current) await saveName();
      for (const c of categories) {
        if (!same(draftsRef.current.get(c.id), saved.current.get(c.id))) await saveCategory(c.id);
      }
      await settled();
      // Still not saved: say why, rather than let the database refuse the
      // done for a reason that isn't the real one.
      if (failed.current.size) throw new Error(`Some of this sheet isn't saved: ${lastError.current}`);
      const row = await setGradingDone(key, true);
      onGrading(row);
      setSave({ kind: "saved" });
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
    }
  };

  const reopen = async () => {
    setBusy("reopen");
    try {
      onGrading(await setGradingDone(key, false));
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
    }
  };

  /**
   * Give the slot back. Confirmed, it goes whatever is on it. Unconfirmed —
   * the sheet looked empty, so there was nothing to ask about — it goes only
   * if the database agrees; something written meanwhile, here or on another
   * phone, is something to lose, and then they're asked.
   */
  const discard = async (confirmed: boolean) => {
    setBusy("clear");
    try {
      for (const { t } of timers.current.values()) clearTimeout(t);
      timers.current.clear();
      await settled();
      if (confirmed) {
        await clearGrading(key);
      } else if (!(await releaseGrading(key))) {
        setBusy(null);
        setAsking(true);
        return;
      }
      // A failed save retried on the way out would write the grading back.
      failed.current.clear();
      wrote.current = false;
      onGrading(null, { team_id: team.id, slot });
      onBack();
    } catch (e) {
      onError(e);
      setBusy(null);
      setAsking(false);
    }
  };

  /** True once every save has landed, false if `ms` runs out first. */
  const settledWithin = (ms: number) =>
    new Promise<boolean>((resolve) => {
      const t = setTimeout(() => resolve(false), ms);
      void settled().then(() => {
        clearTimeout(t);
        resolve(true);
      });
    });

  const backing = useRef(false);
  /**
   * Back waits for what's on its way, which is usually already in. Anything
   * that has failed keeps them here, with it still on screen to retry. A
   * request that just never answers doesn't: past the wait they go, and a
   * failure after that is reported.
   */
  const back = async () => {
    if (backing.current) return;
    backing.current = true;
    try {
      flushAll();
      retryFailed();
      await settledWithin(BACK_WAIT_MS);
      if (!alive.current) return;
      if (failed.current.size) {
        setUnsaved(`${[...failed.current].map(laneName).join(", ")} didn't save: ${lastError.current}`);
        return;
      }
      onBack();
    } finally {
      backing.current = false;
    }
  };

  /** Their call: what didn't save stays unsaved, and isn't tried again on the way out. */
  const leaveAnyway = () => {
    for (const lane of failed.current) reported.current.add(lane);
    failed.current.clear();
    setUnsaved(null);
    onBack();
  };

  // ------------------------------------------------------------- names
  const suggestions = useMemo(() => {
    const names = [
      data.instructor ?? "",
      ...data.tfs.map((t) => t.name),
      ...snap.gradings.map((g) => g.grader_name),
    ]
      .map((n) => n.trim())
      .filter(Boolean);
    return [...new Set(names)];
  }, [data.instructor, data.tfs, snap.gradings]);

  // A read-only sheet has nothing of its own to keep: it shows what's saved.
  const shown = readOnly ? draftsFrom(serverRows) : drafts;
  // Over the rubric as it is now: a category taken out keeps its draft here.
  const scored = categories.filter(isScored);
  const totalNow = scored.reduce((n, c) => n + (shown.get(c.id)?.score ?? 0), 0);
  const weights = weightsOf(categories);
  // Only once every score is in: a percentage of half a sheet reads as a mark.
  const percentNow =
    weights && scored.every((c) => shown.get(c.id)?.score != null)
      ? weightedPercent(weights, new Map(scored.map((c) => [c.id, shown.get(c.id)?.score ?? null])))
      : null;
  /** Everything a grading needs something in: all but the notes boxes. */
  const required = categories.filter((c) => !isNote(c)).length;
  const complete = required - left.unscored.length - left.unexplained.length;
  /** Nothing on this sheet, typed here or saved: removing the grader loses nothing. */
  const empty = [...drafts.values()].every(blank) && serverRows.every(blank);
  const removing = (serverName.trim() || name.trim()) || null;

  return (
    <div className="fv-panel te-fac pj">
      <TopBar
        onBack={() => void back()}
        label={`Back to ${team.name}`}
        title={`${team.name} — Grader ${slot}`}
        sub={team.members.length ? team.members.map((m) => m.name).join(", ") : undefined}
      >
        <SaveNote save={save} onRetry={retryFailed} />
        {/* Up here, away from Mark done: it gives the slot back, sheet and all. */}
        {canGrade && !done && grading ? (
          <button
            type="button"
            className="fv-btn outline sm"
            disabled={busy !== null}
            title="Take this grader off the team, so the slot is free again"
            onClick={() => (empty ? void discard(false) : setAsking(true))}
          >
            <FIcon name="close" size={14} /> {busy === "clear" && !asking ? "Removing…" : "Remove grader"}
          </button>
        ) : null}
      </TopBar>

      <div className="fv-scroll pj-sheet">
        {!canGrade ? (
          <div className="pj-note" role="note">
            <FIcon name="assignment" size={15} />
            <span>Grading is turned off for TFs on this course, so this sheet is read-only.</span>
          </div>
        ) : null}

        {readOnly ? (
          // Nothing to type into: the name is a fact about the sheet.
          <div className="pj-namerow">
            <span className="fv-eyebrow">Graded by</span>
            <span className="pj-nameread">{(readOnly ? serverName : name).trim() || "—"}</span>
          </div>
        ) : (
        <label className="pj-namerow">
          <span className="fv-eyebrow">Graded by</span>
          <input
            id="pj-name"
            className="fv-in pj-namein"
            value={name}
            maxLength={NAME_MAX}
            placeholder="Who's grading?"
            list={`pj-graders-${slot}`}
            aria-invalid={tried && left.name}
            onChange={(e) => rename(e.target.value)}
            onBlur={() => now("name")}
          />
          <datalist id={`pj-graders-${slot}`}>
            {suggestions.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        )}

        {clash ? (
          <div className="pj-note pj-clash" role="alert">
            <span>
              <strong>{serverName.trim()}</strong> is grading this slot too, so you&rsquo;d write over each
              other.{freeSlot === null ? " Agree between you who grades it." : " Take another one."}
            </span>
            {freeSlot !== null ? (
              <button type="button" className="fv-btn primary sm" onClick={() => onSlot(freeSlot)}>
                Use Grader {freeSlot}
              </button>
            ) : null}
          </div>
        ) : null}

        {categories.length === 0 ? (
          <div className="fv-card pj-empty">
            <div className="pj-emptytitle">No rubric yet</div>
            <p className="fv-sub">The instructor adds the categories to grade on this project&rsquo;s page.</p>
          </div>
        ) : null}

        {categories.length ? (
        <div className="fv-card pj-rubric">
        {categories.map((c) => (
          <CategoryRow
            key={c.id}
            category={c}
            draft={shown.get(c.id)}
            readOnly={readOnly}
            missingScore={tried && unscored.has(c.id)}
            missingReason={tried && unexplained.has(c.id)}
            cap={isScored(c) ? capOn(categories, shown, c.id) : null}
            suggestion={
              // A measured category's reason is the exception, not something to
              // copy round; a requirement's and a note's are about one team.
              readOnly || !isScored(c) || isMeasured(c)
                ? null
                : (earlierReasons(snap.scores, snap.gradings, {
                    categoryId: c.id,
                    teamId: team.id,
                    slot,
                    graderName: name,
                    score: drafts.get(c.id)?.score ?? null,
                    current: drafts.get(c.id)?.reason ?? "",
                    limit: 1,
                  })[0]?.reason ?? null)
            }
            onPick={(n) => pick(c.id, n)}
            onJudge={(met) => judge(c.id, met)}
            onMeasure={(v) => measure(c.id, v)}
            onWrite={(v) => write(c.id, v)}
            onBlur={() => now(c.id)}
            onReuse={(r) => reuse(c.id, r)}
          />
        ))}
        </div>
        ) : null}
      </div>

      {categories.length ? (
        <div className="pj-sheetfoot">
          {scored.length ? (
            <span className="pj-running">
              <b>{totalNow}</b> / {outOf(categories)}
              {percentNow !== null ? <span className="pj-runningpct"> · {fmtPercent(percentNow)}</span> : null}
            </span>
          ) : null}
          {done ? (
            <span className="pj-doneword">
              <span className="pj-dot done" aria-hidden="true" /> Done{grading?.done_at ? ` at ${fmtTime(grading.done_at)}` : ""}
            </span>
          ) : (
            <span className={`pj-left${tried && !ready ? " warn" : ""}`} aria-live="polite">
              {complete} of {required} {required === 1 ? "category" : "categories"} complete
              {left.name ? " · add your name" : ""}
              {left.overCap.length ? " · a score is above its cap" : ""}
            </span>
          )}
          <div style={{ flex: 1 }} />
          {canGrade ? (
            done ? (
              <>
                <button type="button" className="fv-btn outline sm" disabled={busy !== null} onClick={() => void reopen()}>
                  {busy === "reopen" ? "Opening…" : "Edit"}
                </button>
                {/* The next team is two backs away otherwise, and at a fair
                    the next team is the whole point of being done. */}
                <button type="button" className="fv-btn primary sm" disabled={busy !== null} onClick={onTeams}>
                  Back to teams
                </button>
              </>
            ) : (
              <button
                type="button"
                // Dimmed, not disabled, until it's ready: pressing it early is
                // how a grader finds out what's still missing.
                className={`fv-btn primary sm pj-donebtn${ready && !clash ? "" : " notready"}`}
                disabled={busy !== null}
                onClick={() => void markDone()}
              >
                <FIcon name="check" size={15} /> {busy === "done" ? "Saving…" : "Mark done"}
              </button>
            )
          ) : null}
        </div>
      ) : null}

      {asking ? (
        <ConfirmDialog
          title={
            removing
              ? `Remove ${removing} as Grader ${slot} for ${team.name}?`
              : `Remove Grader ${slot} from ${team.name}?`
          }
          body="Every score and reason on this sheet goes with them, and the slot is free again. This can't be undone."
          confirmLabel="Remove grader"
          busy={busy === "clear"}
          busyLabel="Removing…"
          onConfirm={() => void discard(true)}
          onCancel={() => setAsking(false)}
        />
      ) : null}
      {unsaved !== null ? (
        <ConfirmDialog
          title="Leave without saving?"
          body={unsaved}
          confirmLabel="Leave anyway"
          cancelLabel="Stay"
          onConfirm={leaveAnyway}
          onCancel={() => setUnsaved(null)}
        />
      ) : null}
    </div>
  );
}

function SaveNote({ save, onRetry }: { save: SaveState; onRetry: () => void }) {
  if (save.kind === "idle") return null;
  if (save.kind === "failed") {
    return (
      <span className="fv-sub pj-save failed" role="alert" title={save.message}>
        Not saved{" "}
        <button type="button" className="pj-retry" onClick={onRetry}>
          Retry
        </button>
      </span>
    );
  }
  return (
    <span className="fv-sub pj-save" role="status">
      {save.kind === "saving" ? "Saving…" : "Saved"}
    </span>
  );
}

/**
 * One category: its rubric row — what a 5 looks like down to a 1, side by
 * side as on paper — then why. Pressing a level is the score. A measured
 * category has its number first, beside the why. A requirement is Met or Not
 * met, then why; a notes box is only the box.
 */
function CategoryRow({
  category,
  draft,
  readOnly,
  missingScore,
  missingReason,
  cap,
  suggestion,
  onPick,
  onJudge,
  onMeasure,
  onWrite,
  onBlur,
  onReuse,
}: {
  category: ProjectCategory;
  draft: Draft | undefined;
  readOnly: boolean;
  /** No score — or, for a requirement, no verdict. */
  missingScore: boolean;
  /** No reason — and, measured, no number either. */
  missingReason: boolean;
  /** A requirement not met holds this score down (0067). */
  cap: Cap | null;
  /** A reason given before in this category, to use again. */
  suggestion: string | null;
  onPick: (n: number) => void;
  onJudge: (met: boolean) => void;
  onMeasure: (v: number | null) => void;
  onWrite: (v: string) => void;
  onBlur: () => void;
  onReuse: (reason: string) => void;
}) {
  const score = draft?.score ?? null;
  const reason = draft?.reason ?? "";
  const measured = isMeasured(category);
  const value = draft?.value ?? null;
  const unit = category.unit.trim();
  const guidance = (category.guidance ?? "").trim();
  const over = cap !== null && score !== null && score > cap.max;
  const head = (
    <>
      <h3 className="pj-catname">
        {category.name}
        {category.staff_only ? (
          <span className="pj-staffonlytag" title="Students never see this, even once results are released">
            Judges only
          </span>
        ) : null}
      </h3>
      {guidance ? <p className="pj-guidance">{guidance}</p> : null}
    </>
  );

  if (isNote(category)) {
    return (
      <section id={`pj-cat-${category.id}`} className="pj-cat note" aria-label={category.name}>
        {head}
        {readOnly ? (
          <p className={`pj-whyread${reason.trim() ? "" : " none"}`}>{reason.trim() || "Nothing written."}</p>
        ) : (
          <AutoTextarea
            id={`pj-why-${category.id}`}
            className="fv-in pj-whyin pj-notein"
            rows={3}
            max={REASON_MAX}
            value={reason}
            placeholder="Notes"
            aria-label={`${category.name}: notes`}
            onChange={onWrite}
            onBlur={onBlur}
          />
        )}
      </section>
    );
  }

  if (isCheck(category)) {
    const met = draft?.met ?? null;
    return (
      <section
        id={`pj-cat-${category.id}`}
        className={`pj-cat check${missingScore || missingReason ? " missing" : ""}`}
        aria-label={category.name}
      >
        {head}
        <div className="pj-verdict" role="radiogroup" aria-label={`${category.name}: met or not`}>
          {([true, false] as const).map((v) => (
            <button
              key={String(v)}
              type="button"
              role="radio"
              aria-checked={met === v}
              className={`pj-verdictbtn ${v ? "met" : "notmet"}${met === v ? " on" : ""}`}
              disabled={readOnly && met !== v}
              onClick={() => onJudge(v)}
            >
              <FIcon name={v ? "check" : "close"} size={14} /> {v ? "Met" : "Not met"}
            </button>
          ))}
        </div>
        {missingScore ? <p className="pj-miss">Say whether it&rsquo;s met.</p> : null}
        {readOnly ? (
          reason.trim() ? <p className="pj-whyread">{reason}</p> : null
        ) : (
          <AutoTextarea
            id={`pj-why-${category.id}`}
            className="fv-in pj-whyin"
            rows={1}
            max={REASON_MAX}
            value={reason}
            placeholder={met === false ? "Why isn't it met?" : met === true ? "Anything to add? (optional)" : "Why?"}
            aria-label={`Why ${category.name} ${met === false ? "isn't met" : met === true ? "is met" : "is or isn't met"}`}
            aria-invalid={missingReason}
            onChange={onWrite}
            onBlur={onBlur}
          />
        )}
        {missingReason ? <p className="pj-miss">Say why it isn&rsquo;t met before marking it done.</p> : null}
      </section>
    );
  }

  return (
    <section
      id={`pj-cat-${category.id}`}
      className={`pj-cat${missingScore || missingReason || over ? " missing" : ""}`}
      aria-label={category.name}
    >
      {head}
      <div className="pj-opts" role="radiogroup" aria-label={`${category.name} score`}>
        {SCORES.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={score === n}
            className={`pj-opt s${n}${score === n ? " on" : ""}${cap && n > cap.max ? " capped" : ""}`}
            // Above a cap in force: not to be picked, though one already
            // picked can still be pressed to take it back.
            disabled={(readOnly && score !== n) || (!readOnly && cap !== null && n > cap.max && score !== n)}
            onClick={() => onPick(n)}
          >
            <span className="pj-optnum">{n}</span>
            <span className="pj-optdesc">{(category.levels[n - 1] ?? "").trim() || "—"}</span>
          </button>
        ))}
      </div>
      {missingScore ? <p className="pj-miss">Pick a score.</p> : null}
      {cap ? (
        <p className={over ? "pj-miss" : "pj-capnote"} role={over ? "alert" : undefined}>
          {over
            ? `Lower this to ${cap.max} or less: “${cap.name}” isn't met.`
            : `At most ${cap.max} while “${cap.name}” isn't met.`}
        </p>
      ) : null}

      {readOnly ? (
        <>
          {measured ? <p className="pj-measureread">{fmtMeasure(value, unit)}</p> : null}
          {reason.trim() ? <p className="pj-whyread">{reason}</p> : null}
        </>
      ) : (
        <div className={measured ? "pj-whyrow" : undefined}>
          {measured ? (
            <MeasureField
              id={`pj-measure-${category.id}`}
              value={value}
              unit={unit}
              label={unit ? `${category.name} in ${unit}` : `${category.name}, measured`}
              invalid={missingReason}
              onChange={onMeasure}
              onBlur={onBlur}
            />
          ) : null}
          <AutoTextarea
            id={`pj-why-${category.id}`}
            className="fv-in pj-whyin"
            rows={1}
            max={REASON_MAX}
            value={reason}
            placeholder={measured ? undefined : score ? `Why a ${score}?` : "Why?"}
            aria-label={
              measured
                ? `Notes on ${category.name}`
                : `Why ${category.name} ${score ? `got a ${score}` : "got its score"}`
            }
            aria-invalid={missingReason && !measured}
            onChange={onWrite}
            onBlur={onBlur}
          />
        </div>
      )}
      {missingReason ? (
        <p className="pj-miss">
          {measured
            ? "Type in the measurement, or say why there isn't one."
            : "Say why before marking it done."}
        </p>
      ) : null}

      {/* A reason given before, while the box is empty: one tap to use it. */}
      {!readOnly && !reason.trim() && suggestion ? (
        <button type="button" className="pj-reuse" title={suggestion} onClick={() => onReuse(suggestion)}>
          <span className="pj-reuselbl">Reuse:</span>
          <span className="pj-reusetext">{suggestion}</span>
        </button>
      ) : null}
    </section>
  );
}
