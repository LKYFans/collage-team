"use client";

// Making a project, or changing one: its title, what it's about (0073: Collage
// Capture uses it to pick out a student's chats about the project), how many
// graders each team gets, and the rubric — categories, each a 1–5 scale with a sentence saying
// what every point looks like. The grader sees those sentences in the room.
// Categories are in the order they were added. A category can also take a
// number (0062) — "Score + number" — in a unit set here, so a grader timing a
// run types 18.4 and never the unit.
//
//
// A panel of judges (0067) needs more than scores. A category can be a
// requirement the judges say is met or not ("Met / not met"), with a reason
// when it isn't, or a box for their notes ("Notes"), which asks for nothing.
// Any category can say what to look for, which the judges see under its name,
// and can be for judges only, so students never see it, even once results are
// released. A scored category can carry a weight — its share of the mark — and
// a requirement can cap one: while it isn't met, that score can go no higher
// ("one fabricated citation caps grounding at Pass"). A new project can start
// from a project fair's four scores, MG486's panel, or nothing.
//
// Once teams have been graded the rubric can still change. Taking a category
// out deletes its scores; adding one reopens every done grading (0059) —
// except a notes box, which asks nothing of anyone — and so does any change
// that leaves a done grading incomplete: a measured category turned back into
// a score alone, for the gradings that gave it a number and no reason (0062),
// or a new cap over a score already given (0067). The editor says so before
// it saves.

import { useMemo, useState } from "react";
import { AutoTextarea } from "@/teameval/AutoTextarea";
import { createProject, deleteProject, saveCategories, updateProject } from "@/projects/data";
import {
  blankCategory,
  draftOf,
  problemWith,
  TEMPLATES,
  type CategoryDraft,
  type RubricTemplate,
} from "@/projects/defaults";
import {
  isCheck,
  isMeasured,
  isNote,
  isScored,
  nothingLeft,
  outOf,
  weightsOf,
  weightTotal,
  whatsLeft,
  type Draft,
} from "@/projects/model";
import { DESCRIPTION_MAX, GUIDANCE_MAX, UNIT_MAX, type CategoryKind, type ProjectSnapshot } from "@/projects/types";
import { ConfirmDialog } from "../ConfirmDialog";
import type { FacultyData } from "../FacultyApp";
import { FIcon } from "../icons";
import { TopBar } from "./TopBar";

// What 0059 keeps: a title to 200 characters, a category name to 120.
const TITLE_MAX = 200;
const NAME_MAX = 120;
const LEVEL_MAX = 2000;
const SCORES = [5, 4, 3, 2, 1] as const;
const KINDS: [CategoryKind, string][] = [
  ["scale", "Score"],
  ["measured", "Score + number"],
  ["check", "Met / not met"],
  ["note", "Notes"],
];
/** What a requirement can cap a score at: anything below the top. */
const CAPS = [1, 2, 3, 4] as const;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A level's short name, where it starts with one — "Pass: names course concepts…" is "Pass". */
const bandOf = (level: string | undefined): string | null => {
  const m = /^\s*([^:.;,—–]{1,18})[:—–]/.exec(level ?? "");
  return m ? m[1].trim() : null;
};

export function ProjectEditor({
  data,
  snap,
  nextPosition,
  onCancel,
  onSaved,
  onDeleted,
  onError,
}: {
  data: FacultyData;
  /** The project being changed, or null for a new one. */
  snap: ProjectSnapshot | null;
  nextPosition: number;
  onCancel: () => void;
  onSaved: (projectId: string) => void;
  onDeleted: () => void;
  onError: (e: unknown) => void;
}) {
  const fresh = snap === null;
  const [title, setTitle] = useState(snap?.project.title ?? "");
  const [description, setDescription] = useState(snap?.project.description ?? "");
  const [graders, setGraders] = useState(String(snap?.project.graders_per_team ?? TEMPLATES[0].graders));
  const [categories, setCategories] = useState<CategoryDraft[]>(() =>
    snap ? snap.categories.map(draftOf) : TEMPLATES[0].categories(),
  );
  /** A new project's starting point, and whether the rubric has been changed since. */
  const [template, setTemplate] = useState<RubricTemplate["key"]>(TEMPLATES[0].key);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"save" | "delete" | RubricTemplate | null>(null);

  const n = Number(graders);
  const problem = problemWith(title, n, categories);
  const canEdit = data.can.author;

  /** What saving will do to grades already given, in words; null when nothing. */
  const consequences = useMemo(() => {
    if (!snap) return null;
    const kept = new Set(categories.map((c) => c.id));
    const removed = snap.categories.filter((c) => !kept.has(c.id));
    const lostScores = snap.scores.filter((s) => removed.some((c) => c.id === s.category_id) && s.score !== null);
    const was = new Set(snap.categories.map((c) => c.id));
    // A notes box asks nothing of a grading, so it reopens none.
    const added = categories.filter((c) => !was.has(c.id) && !isNote(c));
    const done = snap.gradings.filter((g) => g.done_at).length;
    // Measured, and now a score alone: a number no longer stands in for a reason.
    const unmeasured = categories.filter(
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
    // Anything else that leaves a done grading incomplete: a notes box made a
    // requirement or a score, a new cap over a score already given. The same
    // test the database makes (0067).
    const incomplete = snap.gradings.filter((g) => {
      if (!g.done_at) return false;
      const drafts = new Map<string, Draft>(
        snap.scores
          .filter((x) => x.team_id === g.team_id && x.slot === g.slot)
          .map((x) => [x.category_id, { score: x.score, reason: x.reason, value: x.value, met: x.met }]),
      );
      const complete = (cs: typeof categories) => nothingLeft(whatsLeft(cs, drafts, g.grader_name || "-"));
      // Complete as the rubric is, and not as it would be.
      return complete(snap.categories) && !complete(categories);
    }).length;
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
        } back to in progress until the new ${added.length === 1 ? "category is" : "categories are"} ${
          added.every(isScored) ? "scored" : "filled in"
        }.`,
      );
    } else if (reopened) {
      // (A new category already reopens every done grading.)
      lines.push(
        `${unmeasured.map((c) => c.name || "A category").join(" and ")} will need a reason again, not just a number. ${reopened} done ${
          reopened === 1 ? "grading goes" : "gradings go"
        } back to in progress until ${reopened === 1 ? "it has one" : "they have one"}.`,
      );
    } else if (incomplete) {
      lines.push(
        `${plural(incomplete, "done grading goes", "done gradings go")} back to in progress: with these changes ${
          incomplete === 1 ? "it isn't" : "they aren't"
        } complete — a requirement to answer, or a score above a new cap.`,
      );
    }
    return lines.length ? lines : null;
  }, [snap, categories]);

  const edit = (change: (cs: CategoryDraft[]) => CategoryDraft[]) => {
    setTouched(true);
    setCategories(change);
  };
  const setCat = (id: string, change: Partial<CategoryDraft>) =>
    edit((cs) => cs.map((c) => (c.id === id ? { ...c, ...change } : c)));
  const setLevel = (id: string, score: number, text: string) =>
    edit((cs) => cs.map((c) => (c.id === id ? { ...c, levels: c.levels.map((l, i) => (i === score - 1 ? text : l)) } : c)));
  /** A different kind: a weight is a scored category's, a cap a requirement's. */
  const setKind = (id: string, kind: CategoryKind) =>
    edit((cs) =>
      cs.map((c) => {
        if (c.id !== id) return c;
        const scored = isScored({ kind });
        return {
          ...c,
          kind,
          weight: scored ? c.weight : null,
          caps_category: kind === "check" ? c.caps_category : null,
          cap_score: kind === "check" ? c.cap_score : null,
        };
      }),
    );
  /** Taking a category out takes any cap on it with it. */
  const removeCat = (id: string) =>
    edit((cs) =>
      cs
        .filter((x) => x.id !== id)
        .map((x) => (x.caps_category === id ? { ...x, caps_category: null, cap_score: null } : x)),
    );
  const add = (kind: CategoryKind) => edit((cs) => [...cs, blankCategory(kind)]);
  const useTemplate = (t: RubricTemplate) => {
    setTemplate(t.key);
    setCategories(t.categories());
    setGraders(String(t.graders));
    setTouched(false);
    setAsking(null);
  };

  const scored = categories.filter(isScored);
  const weighted = weightsOf(categories) !== null;
  const weightSum = weightTotal(categories);
  const sub = weighted
    ? `Out of ${outOf(categories)} · weighted, adding up to ${weightSum}%${weightSum === 100 ? "" : " (scaled to 100%)"}`
    : `Out of ${outOf(categories)}`;
  const save = async () => {
    if (problem || busy) return;
    setAsking(null);
    setBusy(true);
    try {
      if (fresh) {
        const p = await createProject(
          { courseId: data.course.id, title, description, gradersPerTeam: n, position: nextPosition },
          categories,
        );
        onSaved(p.id);
        return;
      }
      await updateProject(snap.project.id, {
        title: title.trim(),
        graders_per_team: n,
        // Only when it changed: a database without 0073 has no column for it.
        ...(description.trim() !== snap.project.description.trim() ? { description } : {}),
      });
      await saveCategories(snap.project.id, categories, snap.categories);
      onSaved(snap.project.id);
    } catch (e) {
      onError(e);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!snap) return;
    setBusy(true);
    try {
      await deleteProject(snap.project.id);
      onDeleted();
    } catch (e) {
      onError(e);
      setBusy(false);
      setAsking(null);
    }
  };

  const given = snap ? snap.scores.filter((s) => s.score !== null).length : 0;

  return (
    <div className="fv-panel te-fac pj">
      <TopBar
        onBack={onCancel}
        label={fresh ? "Back to projects" : "Back to the project"}
        title={fresh ? "New project" : "Edit project"}
        sub={sub}
      >
        <span className="te-problem">{problem}</span>
        <button type="button" className="fv-btn ghost sm" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="fv-btn primary sm"
          disabled={!!problem || busy || !canEdit}
          onClick={() => (consequences ? setAsking("save") : void save())}
        >
          {busy && asking !== "delete" ? "Saving…" : fresh ? "Create" : "Save"}
        </button>
      </TopBar>

      <div className="fv-scroll">
        <div className="pj-editbasics">
          <label className="fv-field pj-titlefield">
            <span className="fv-eyebrow">Title</span>
            <input
              className="fv-in"
              value={title}
              maxLength={TITLE_MAX}
              placeholder="Project fair"
              aria-label="Project title"
              autoFocus={fresh}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="fv-field pj-gradersfield">
            <span className="fv-eyebrow">Graders per team</span>
            <input
              className="fv-in"
              type="number"
              min={1}
              max={8}
              step={1}
              value={graders}
              aria-label="Graders per team"
              onChange={(e) => setGraders(e.target.value)}
            />
          </label>
          <label className="fv-field pj-aboutfield">
            <span className="fv-eyebrow">What the project is about</span>
            <AutoTextarea
              className="fv-in"
              rows={2}
              max={DESCRIPTION_MAX}
              value={description}
              placeholder="A few sentences on the problem teams take on and what they hand in (optional)"
              aria-label="What the project is about"
              onChange={setDescription}
            />
            <span className="fv-sub">
              Students who use Collage Capture see the chats that match this first. The matching happens in their
              browser; their chats aren&rsquo;t sent anywhere until they add them.
            </span>
          </label>
        </div>

        {snap && given > 0 ? (
          <div className="pj-note" role="status">
            <FIcon name="assignment" size={15} />
            <span>Teams have been graded. Removing a category deletes its scores.</span>
          </div>
        ) : null}

        {fresh ? (
          <div className="pj-templates" role="radiogroup" aria-label="Start from">
            <span className="fv-eyebrow">Start from</span>
            {TEMPLATES.map((t) => (
              <button
                key={t.key}
                type="button"
                role="radio"
                aria-checked={template === t.key}
                className={`pj-template${template === t.key ? " on" : ""}`}
                onClick={() => (template === t.key ? undefined : touched ? setAsking(t) : useTemplate(t))}
              >
                <span className="pj-templatename">{t.name}</span>
                <span className="pj-templateabout">{t.about}</span>
              </button>
            ))}
          </div>
        ) : null}

        <h2 className="te-h2 pj-h2">Rubric</h2>
        <p className="fv-sub pj-rubrichint">
          <b>Score</b>: 1–5 with a reason, counted in the total. <b>Met / not met</b>: a requirement, with a reason
          when it isn&rsquo;t met. <b>Notes</b>: a box for judges to write in, nothing required.
          {scored.length ? " Give scores a weight to grade by percentage." : ""}
        </p>
        <div className="te-catgrid pj-catgrid">
          {categories.map((c, i) => (
            <div key={c.id} className={`fv-card te-catcard pj-ecat ${c.kind}${c.staff_only ? " staffonly" : ""}`}>
              <div className="te-cathead">
                <AutoTextarea
                  className="fv-in te-catname"
                  rows={1}
                  max={NAME_MAX}
                  value={c.name}
                  placeholder="Category"
                  aria-label={`Category ${i + 1} name`}
                  onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                  onChange={(v) => setCat(c.id, { name: v.replace(/\s*\n\s*/g, " ") })}
                />
                <button
                  type="button"
                  className="fv-iconbtn"
                  aria-label={`Remove ${c.name || `category ${i + 1}`}`}
                  title="Remove"
                  onClick={() => removeCat(c.id)}
                >
                  <FIcon name="close" size={14} />
                </button>
              </div>
              <div className="fv-seg pj-kindseg" role="group" aria-label={`${c.name || `Category ${i + 1}`}: what graders give`}>
                {KINDS.map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    className={c.kind === kind ? "on" : ""}
                    aria-pressed={c.kind === kind}
                    onClick={() => setKind(c.id, kind)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {isMeasured(c) ? (
                <div className="pj-unitrow">
                  <label className="pj-unitfield">
                    <span className="fv-eyebrow">Unit</span>
                    <input
                      className="fv-in pj-unitin"
                      value={c.unit}
                      maxLength={UNIT_MAX}
                      placeholder="seconds"
                      aria-label={`${c.name || `Category ${i + 1}`}: unit`}
                      onChange={(e) => setCat(c.id, { unit: e.target.value })}
                    />
                  </label>
                  <p className="fv-sub pj-unithint">
                    Graders type the number as well as picking a score. It counts as their reason.
                  </p>
                </div>
              ) : null}
              <CategoryExtras
                category={c}
                label={c.name || `Category ${i + 1}`}
                scored={scored.filter((t) => t.id !== c.id)}
                weighted={weighted}
                onChange={(change) => setCat(c.id, change)}
              />
              {isScored(c) ? (
              <div className="te-levels">
                {SCORES.map((score) => (
                  <label key={score} className="te-level">
                    <span className={`te-score s${score}`}>{score}</span>
                    <AutoTextarea
                      className="fv-in te-levelin"
                      rows={2}
                      max={LEVEL_MAX}
                      value={c.levels[score - 1] ?? ""}
                      placeholder={score === 5 ? "What a 5 looks like" : score === 1 ? "What a 1 looks like" : ""}
                      aria-label={`${c.name || `Category ${i + 1}`}: what ${score} means`}
                      onChange={(v) => setLevel(c.id, score, v)}
                    />
                  </label>
                ))}
              </div>
              ) : null}
            </div>
          ))}
          <div className="pj-addcats">
            <button type="button" className="te-addcat" onClick={() => add("scale")}>
              <span className="te-addcircle">
                <FIcon name="add" size={20} />
              </span>
              Add category
            </button>
            <div className="pj-addmore">
              <button type="button" className="fv-btn outline sm" onClick={() => add("check")}>
                <FIcon name="add" size={14} /> Requirement (met / not met)
              </button>
              <button type="button" className="fv-btn outline sm" onClick={() => add("note")}>
                <FIcon name="add" size={14} /> Notes for judges
              </button>
            </div>
          </div>
        </div>

        {snap && canEdit ? (
          <div className="pj-danger">
            <button type="button" className="fv-btn outline sm danger" disabled={busy} onClick={() => setAsking("delete")}>
              Delete project
            </button>
          </div>
        ) : null}
      </div>

      {asking === "save" && consequences ? (
        <ConfirmDialog
          title="Save these changes?"
          body={
            <>
              {consequences.map((l) => (
                <p key={l} style={{ margin: "0 0 8px" }}>
                  {l}
                </p>
              ))}
            </>
          }
          confirmLabel="Save"
          busy={busy}
          busyLabel="Saving…"
          tone={consequences.some((l) => l.startsWith("Removing")) ? "danger" : "primary"}
          onConfirm={() => void save()}
          onCancel={() => setAsking(null)}
        />
      ) : null}

      {typeof asking === "object" && asking !== null ? (
        <ConfirmDialog
          title={`Start from ${asking.name}?`}
          body="The rubric you've written here is replaced. This can't be undone."
          confirmLabel={`Use ${asking.name}`}
          tone="primary"
          onConfirm={() => useTemplate(asking)}
          onCancel={() => setAsking(null)}
        />
      ) : null}

      {asking === "delete" && snap ? (
        <ConfirmDialog
          title={`Delete ${snap.project.title}?`}
          body={
            snap.gradings.length
              ? `Its rubric and all ${snap.gradings.length} ${
                  snap.gradings.length === 1 ? "grading" : "gradings"
                } go with it. This can't be undone.`
              : "Its rubric goes with it. This can't be undone."
          }
          confirmLabel="Delete project"
          busy={busy}
          onConfirm={() => void remove()}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </div>
  );
}

/**
 * Under a category's kind: what to look for, and whether students may see it —
 * for every kind — then a scored category's weight, or a requirement's cap.
 */
function CategoryExtras({
  category: c,
  label,
  scored,
  weighted,
  onChange,
}: {
  category: CategoryDraft;
  label: string;
  /** The other scored categories: what a requirement can cap. */
  scored: CategoryDraft[];
  /** Some category has a weight, so a blank one is an equal share of what's left. */
  weighted: boolean;
  onChange: (change: Partial<CategoryDraft>) => void;
}) {
  const [weightText, setWeightText] = useState(c.weight === null ? "" : String(c.weight));
  const capTarget = scored.find((t) => t.id === c.caps_category) ?? null;
  return (
    <div className="pj-extras">
      {isCheck(c) ? (
        <p className="fv-sub pj-kindhint">Judges say met or not met, and why when it isn&rsquo;t. Not part of the score.</p>
      ) : isNote(c) ? (
        <p className="fv-sub pj-kindhint">A box for judges to write in. Nothing is required, and it isn&rsquo;t scored.</p>
      ) : null}

      <AutoTextarea
        className="fv-in pj-guidancein"
        rows={1}
        max={GUIDANCE_MAX}
        value={c.guidance}
        placeholder={isNote(c) ? "What should judges note here? (optional)" : "What should judges look for? (optional)"}
        aria-label={`${label}: what to look for`}
        onChange={(v) => onChange({ guidance: v })}
      />

      {isScored(c) ? (
        <label className="pj-weightfield">
          <span className="fv-eyebrow">Weight</span>
          <span className="pj-weightbox">
            <input
              className="fv-in pj-weightin"
              inputMode="decimal"
              value={weightText}
              placeholder={weighted ? "equal" : "—"}
              aria-label={`${label}: weight in percent`}
              onChange={(e) => {
                const text = e.target.value.replace(/[^\d.]/g, "");
                setWeightText(text);
                const n = text === "" ? null : Number(text);
                onChange({ weight: n === null || Number.isNaN(n) ? null : n });
              }}
            />
            <span aria-hidden="true">%</span>
          </span>
          <span className="fv-sub pj-weighthint">
            {weighted ? "Blank: an equal share of what's left." : "Optional: grade by percentage."}
          </span>
        </label>
      ) : null}

      {isCheck(c) ? (
        <div className="pj-capfield">
          <span className="fv-eyebrow">If not met</span>
          <select
            className="fv-in pj-capsel"
            value={capTarget ? capTarget.id : ""}
            aria-label={`${label}: score it caps when not met`}
            onChange={(e) =>
              onChange(
                e.target.value
                  ? { caps_category: e.target.value, cap_score: c.cap_score ?? 2 }
                  : { caps_category: null, cap_score: null },
              )
            }
          >
            <option value="">no cap on any score</option>
            {scored.map((t) => (
              <option key={t.id} value={t.id}>
                cap {t.name.trim() || "an unnamed category"}
              </option>
            ))}
          </select>
          {capTarget ? (
            <>
              <span>at</span>
              <select
                className="fv-in pj-capsel num"
                value={String(c.cap_score ?? 2)}
                aria-label={`${label}: highest score allowed when not met`}
                onChange={(e) => onChange({ cap_score: Number(e.target.value) })}
              >
                {CAPS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {bandOf(capTarget.levels[n - 1]) ? ` (${bandOf(capTarget.levels[n - 1])})` : ""}
                  </option>
                ))}
              </select>
            </>
          ) : null}
        </div>
      ) : null}

      <label className="pj-staffonly">
        <input type="checkbox" checked={c.staff_only} onChange={(e) => onChange({ staff_only: e.target.checked })} />
        <span>
          Judges only <span className="fv-sub">— students never see this, even after release</span>
        </span>
      </label>
    </div>
  );
}
