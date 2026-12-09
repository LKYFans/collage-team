"use client";

// The course plan, inside the Progress tab: what every team works to. Week 1
// (every week number on a timeline counts from it), the share of a team's
// sources that should be its own evidence (what a student's "What's weak?"
// checks), and the milestones with their deadlines, which show on every
// team's timeline and as the dots on the course's team cards.
//
// The course's instructor changes it; a TF reads it. It changes no team's
// record: a team's own words, sources and chats are theirs. A milestone a team
// has handed work in for can't be deleted.
//
// Writes go through CoursePlanning (from @/trace), never tables.

import { useCallback, useEffect, useState } from "react";
import {
  DELIVERABLE_INFO,
  DELIVERABLE_TYPES,
  RecordError,
  TraceAccessError,
  formatDay,
  type CoursePlan,
  type CoursePlanning,
  type DeliverableType,
  type MilestoneDraft,
  type PlanMilestone,
} from "@/trace";
import { ConfirmDialog } from "../ConfirmDialog";

const failure = (e: unknown, fallback: string) => (e instanceof RecordError || e instanceof TraceAccessError ? e.message : fallback);

/** An ISO time as a datetime-local input shows it, in this browser's time zone. */
function localInput(at: string | null): string {
  if (!at) return "";
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string): string | null => (v ? new Date(v).toISOString() : null);
const dueWords = (at: string | null) =>
  at ? `Due ${formatDay(at)}, ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "No deadline";

export function CoursePlanPage({ planning, courseId, onBack }: { planning: CoursePlanning; courseId: string; onBack: () => void }) {
  const [plan, setPlan] = useState<CoursePlan | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState("");

  const read = useCallback(async () => {
    try {
      setPlan(await planning.coursePlan(courseId));
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof TraceAccessError ? "You don't teach this course, so there is no plan here for you." : "The course plan didn't load. Reload the page to try again.");
    }
  }, [planning, courseId]);

  useEffect(() => {
    void read();
  }, [read]);

  const changed = async (message: string) => {
    await read();
    setSaved(message);
  };

  return (
    <div className="fv-panel fp">
      <div className="fv-head">
        <div>
          <button type="button" className="fv-btn ghost sm fp-back" onClick={onBack}>
            ← Teams
          </button>
          <h1 className="fv-h1">Course plan</h1>
          <div className="fv-sub">
            What every team works to. Teams see the milestones and deadlines on their Progress tab
            {plan && !plan.canEdit ? ". Only the course's instructor can change the plan." : "."}
          </div>
        </div>
      </div>
      <div className="fv-scroll">
        <p className="fp-visually-hidden" role="status">
          {saved}
        </p>
        {problem ? (
          <div className="pj-note" role="alert">
            {problem}
          </div>
        ) : null}
        {!plan && !problem ? <div className="fv-sub">Loading…</div> : null}
        {plan ? (
          <>
            <TermCard plan={plan} planning={planning} onSaved={() => changed("Saved week 1 and the own-evidence target.")} />
            <section className="fv-card fp-plan" aria-labelledby="fp-plan-ms">
              <h2 className="fp-plantitle" id="fp-plan-ms">
                Milestones
              </h2>
              <p className="fv-sub fp-planlead">
                Each one shows on every team&rsquo;s timeline. A team marks it done by handing work in for it.
              </p>
              {plan.milestones.length === 0 ? <p className="fp-hint">No milestones yet.</p> : null}
              <ol className="fp-planlist">
                {plan.milestones.map((m) => (
                  <MilestoneRow key={m.id} m={m} plan={plan} planning={planning} onChanged={changed} />
                ))}
              </ol>
              {plan.canEdit ? <NewMilestone planning={planning} courseId={plan.courseId} onAdded={(t) => changed(`Added ${t}.`)} /> : null}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the term

function TermCard({ plan, planning, onSaved }: { plan: CoursePlan; planning: CoursePlanning; onSaved: () => Promise<void> }) {
  const [monday, setMonday] = useState(plan.weekOneMonday ?? "");
  const [share, setShare] = useState(plan.ownEvidenceShare === null ? "" : String(Math.round(plan.ownEvidenceShare * 100)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = monday !== (plan.weekOneMonday ?? "") || share !== (plan.ownEvidenceShare === null ? "" : String(Math.round(plan.ownEvidenceShare * 100)));

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError("");
    if (!monday) return setError("Week 1 needs a date.");
    const pct = share.trim() === "" ? null : Number(share);
    if (pct !== null && !(pct >= 0 && pct <= 100)) return setError("The own-evidence share is between 0% and 100%.");
    setBusy(true);
    try {
      await planning.saveTerm(plan.courseId, { weekOneMonday: monday, ownEvidenceShare: pct === null ? null : pct / 100 });
      await onSaved();
    } catch (e) {
      setError(failure(e, "That wasn't saved. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="fv-card fp-plan" aria-labelledby="fp-plan-term" onSubmit={(e) => void save(e)}>
      <h2 className="fp-plantitle" id="fp-plan-term">
        The term
      </h2>
      <div className="fp-planrow">
        <label className="fv-field fp-planfield">
          <span className="fp-label">Week 1 starts on (a Monday)</span>
          <input className="fv-in" type="date" value={monday} onChange={(e) => setMonday(e.target.value)} disabled={!plan.canEdit} />
          <span className="fp-hint">Every week number on a timeline counts from this.</span>
        </label>
        <label className="fv-field fp-planfield">
          <span className="fp-label">Own evidence, as a share of sources</span>
          <span className="fp-pct">
            <input
              className="fv-in"
              type="number"
              min={0}
              max={100}
              step={5}
              value={share}
              onChange={(e) => setShare(e.target.value)}
              disabled={!plan.canEdit}
              aria-describedby="fp-share-hint"
            />
            %
          </span>
          <span className="fp-hint" id="fp-share-hint">
            Interviews, surveys, a team&rsquo;s own data. A student&rsquo;s &ldquo;What&rsquo;s weak?&rdquo; says when their team has less. Blank: no target.
          </span>
        </label>
      </div>
      {error ? (
        <p className="fp-planerr" role="alert">
          {error}
        </p>
      ) : null}
      {plan.canEdit ? (
        <div className="fp-planbtns">
          <button type="submit" className="fv-btn primary sm" disabled={busy || !dirty}>
            {busy ? "Saving…" : "Save the term"}
          </button>
        </div>
      ) : null}
    </form>
  );
}

// ---------------------------------------------------------------- milestones

function MilestoneFields({ draft, onChange, idPrefix }: { draft: MilestoneDraft; onChange: (d: MilestoneDraft) => void; idPrefix: string }) {
  return (
    <div className="fp-msfields">
      <label className="fv-field fp-msgrow">
        <span className="fp-label">Title</span>
        <input className="fv-in" value={draft.title} maxLength={120} onChange={(e) => onChange({ ...draft, title: e.target.value })} id={`${idPrefix}-title`} />
      </label>
      <label className="fv-field">
        <span className="fp-label">Kind</span>
        <select className="fv-in" value={draft.deliverable} onChange={(e) => onChange({ ...draft, deliverable: e.target.value as DeliverableType })}>
          {DELIVERABLE_TYPES.map((d) => (
            <option key={d} value={d}>
              {DELIVERABLE_INFO[d].label}
            </option>
          ))}
        </select>
      </label>
      <label className="fv-field">
        <span className="fp-label">Deadline (optional)</span>
        <input className="fv-in" type="datetime-local" value={localInput(draft.due)} onChange={(e) => onChange({ ...draft, due: fromLocalInput(e.target.value) })} />
      </label>
      <label className="fv-field fp-msgrow">
        <span className="fp-label">What it asks a team for (optional)</span>
        <input className="fv-in" value={draft.asks ?? ""} maxLength={600} onChange={(e) => onChange({ ...draft, asks: e.target.value })} />
      </label>
    </div>
  );
}

function MilestoneRow({
  m,
  plan,
  planning,
  onChanged,
}: {
  m: PlanMilestone;
  plan: CoursePlan;
  planning: CoursePlanning;
  onChanged: (message: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<MilestoneDraft | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      await planning.saveMilestone(plan.courseId, draft);
      setDraft(null);
      await onChanged(`Saved ${draft.title.trim()}.`);
    } catch (e) {
      setError(failure(e, "That wasn't saved. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  };
  const drop = async () => {
    setBusy(true);
    setError("");
    try {
      await planning.deleteMilestone(plan.courseId, m.id);
      setConfirm(false);
      await onChanged(`Deleted ${m.title}.`);
    } catch (e) {
      setConfirm(false);
      setError(failure(e, "It wasn't deleted. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  };

  if (draft) {
    return (
      <li className="fp-ms editing">
        <form onSubmit={(e) => void save(e)} aria-label={`Change ${m.title}`}>
          <MilestoneFields draft={draft} onChange={setDraft} idPrefix={`fp-ms-${m.id}`} />
          {error ? (
            <p className="fp-planerr" role="alert">
              {error}
            </p>
          ) : null}
          <div className="fp-planbtns">
            <button type="button" className="fv-btn outline sm" onClick={() => setDraft(null)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="fv-btn primary sm" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="fp-ms">
      <div className="fp-msmain">
        <span className="fp-mstitle">{m.title}</span>
        <span className="fp-msmeta">
          {DELIVERABLE_INFO[m.deliverable].label} · {dueWords(m.due)}
          {m.handedIn ? ` · ${m.handedIn === 1 ? "1 team has" : `${m.handedIn} teams have`} handed in` : ""}
        </span>
        {m.asks ? <span className="fp-msasks">{m.asks}</span> : null}
        {error ? (
          <span className="fp-planerr" role="alert">
            {error}
          </span>
        ) : null}
      </div>
      {plan.canEdit ? (
        <span className="fp-msbtns">
          <button
            type="button"
            className="fv-btn outline sm"
            onClick={() => setDraft({ id: m.id, deliverable: m.deliverable, title: m.title, asks: m.asks, due: m.due })}
            aria-label={`Change ${m.title}`}
          >
            Change
          </button>
          <button
            type="button"
            className="fv-btn ghost sm"
            onClick={() => setConfirm(true)}
            disabled={m.handedIn > 0}
            title={m.handedIn > 0 ? "Teams have handed work in for it, so it stays." : undefined}
            aria-label={`Delete ${m.title}`}
          >
            Delete
          </button>
        </span>
      ) : null}
      {confirm ? (
        <ConfirmDialog
          title={`Delete ${m.title}?`}
          body="It comes off every team's timeline. No team has handed work in for it yet."
          confirmLabel="Delete milestone"
          busy={busy}
          busyLabel="Deleting…"
          onConfirm={() => void drop()}
          onCancel={() => setConfirm(false)}
        />
      ) : null}
    </li>
  );
}

const BLANK: MilestoneDraft = { deliverable: "checkpoint", title: "", asks: "", due: null };

function NewMilestone({ planning, courseId, onAdded }: { planning: CoursePlanning; courseId: string; onAdded: (title: string) => Promise<void> }) {
  const [draft, setDraft] = useState<MilestoneDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      await planning.saveMilestone(courseId, draft);
      const title = draft.title.trim();
      setDraft(null);
      await onAdded(title);
    } catch (e) {
      setError(failure(e, "It wasn't added. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  };

  if (!draft) {
    return (
      <div className="fp-planbtns start">
        <button type="button" className="fv-btn outline sm" onClick={() => setDraft({ ...BLANK })}>
          + Add a milestone
        </button>
      </div>
    );
  }
  return (
    <form className="fp-ms editing" onSubmit={(e) => void save(e)} aria-label="New milestone">
      <MilestoneFields draft={draft} onChange={setDraft} idPrefix="fp-ms-new" />
      {error ? (
        <p className="fp-planerr" role="alert">
          {error}
        </p>
      ) : null}
      <div className="fp-planbtns">
        <button type="button" className="fv-btn outline sm" onClick={() => setDraft(null)} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="fv-btn primary sm" disabled={busy}>
          {busy ? "Adding…" : "Add milestone"}
        </button>
      </div>
    </form>
  );
}
