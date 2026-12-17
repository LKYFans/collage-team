"use client";

import { useCallback, useEffect, useState } from "react";
import { BUCKETS, bucketDef } from "@/buckets/registry";
import type { BucketId } from "@/buckets/types";
import { RULES, ruleDef } from "@/classRules/registry";
import type { RuleId } from "@/classRules/types";
import { ConfirmDialog } from "@/faculty/ConfirmDialog";
import { classChanges, classStaff, setBucket, setRule } from "./data";
import {
  dependents,
  itemLabel,
  missingNeeds,
  PLANNED,
  ruleDependents,
  rulesBySet,
  type AdminClass,
  type ChangeRow,
  type StaffRow,
} from "./model";

type Tab = "buckets" | "rules" | "people" | "log";

const TABS: { id: Tab; label: string }[] = [
  { id: "buckets", label: "Buckets" },
  { id: "rules", label: "Class rules" },
  { id: "people", label: "People" },
  { id: "log", label: "Change log" },
];

/**
 * One class: its buckets and rules, switched here, its staff and its change
 * log. Class details only; a student's name or work is never on this page.
 */
export function ClassScreen({
  cls,
  onBack,
  onChanged,
}: {
  cls: AdminClass;
  onBack: () => void;
  /** A switch moved: re-read the class list, which this page reads from. */
  onChanged: () => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("buckets");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState<BucketId | null>(null);

  const on = new Set(cls.buckets);
  const rulesOn = new Set(cls.rules);

  const run = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await work();
      await onChanged();
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  };

  /** On: the bucket and anything it needs that's off, needs first. */
  const turnOn = (id: BucketId) =>
    run(id, async () => {
      for (const need of bucketDef(id).requires) {
        if (!on.has(need)) await setBucket(cls.id, need, true);
      }
      await setBucket(cls.id, id, true);
    });

  const meta = [
    cls.instructor_name || cls.instructor_email,
    cls.term,
    `${cls.students} ${cls.students === 1 ? "student" : "students"}`,
    `${cls.tfs} ${cls.tfs === 1 ? "TF" : "TFs"}`,
  ].filter(Boolean);

  const offDef = confirmOff ? bucketDef(confirmOff) : null;
  const offDeps = confirmOff ? dependents(confirmOff, on) : [];

  return (
    <div className="fv-panel ad-panel">
      <nav className="ad-crumbs" aria-label="Breadcrumb">
        <button type="button" className="fv-pwlink" onClick={onBack}>
          Classes
        </button>
        <span aria-hidden="true">›</span>
        <span>{cls.name}</span>
      </nav>
      <h1 className="fv-h1 ad-h1">{cls.name}</h1>
      <p className="ad-lede">
        {meta.join(" · ")}
        {cls.student_code ? (
          <>
            {" "}· student join code <strong className="ad-code">{cls.student_code}</strong>
          </>
        ) : null}
        {cls.waiting_for_instructor ? (
          <span className="ad-warn"> · waiting for {cls.instructor_email} to sign in</span>
        ) : null}
      </p>

      <div className="ad-tabs" role="tablist" aria-label="Class">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`ad-tab-${t.id}`}
            aria-selected={tab === t.id}
            className={tab === t.id ? "on" : ""}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="ad-error" role="alert">
          {error}
        </div>
      ) : null}

      <div className="fv-scroll" role="tabpanel" aria-labelledby={`ad-tab-${tab}`}>
        {tab === "buckets" ? (
          <BucketsTab
            on={on}
            busy={busy}
            onTurnOn={(id) => void turnOn(id)}
            onTurnOff={(id) => setConfirmOff(id)}
          />
        ) : null}
        {tab === "rules" ? (
          <RulesTab
            on={rulesOn}
            busy={busy}
            onSwitch={(id, next) => void run(id, () => setRule(cls.id, id, next))}
          />
        ) : null}
        {tab === "people" ? <PeopleTab cls={cls} /> : null}
        {tab === "log" ? <LogTab courseId={cls.id} version={cls.buckets.join() + cls.rules.join()} /> : null}
      </div>

      {confirmOff && offDef ? (
        <ConfirmDialog
          title={`Turn off ${offDef.label} for this class?`}
          tone="primary"
          busy={busy === confirmOff}
          busyLabel="Turning off…"
          confirmLabel="Turn off"
          body={
            <>
              <p>
                Nothing is deleted. Its work, grades and files stay where they are, hidden, and come
                back as they were when it&rsquo;s switched on again.
              </p>
              {offDeps.length ? (
                <p>
                  {offDeps.map((d) => bucketDef(d).label).join(" and ")}{" "}
                  {offDeps.length === 1 ? "needs" : "need"} it, so {offDeps.length === 1 ? "it is" : "they are"}{" "}
                  hidden too while it&rsquo;s off.
                </p>
              ) : null}
            </>
          }
          onCancel={() => setConfirmOff(null)}
          onConfirm={() => {
            const id = confirmOff;
            void run(id, () => setBucket(cls.id, id, false)).then(() => setConfirmOff(null));
          }}
        />
      ) : null}
    </div>
  );
}

function BucketsTab({
  on,
  busy,
  onTurnOn,
  onTurnOff,
}: {
  on: ReadonlySet<string>;
  busy: string | null;
  onTurnOn: (id: BucketId) => void;
  onTurnOff: (id: BucketId) => void;
}) {
  const onList = BUCKETS.filter((b) => on.has(b.id));
  const offList = BUCKETS.filter((b) => !on.has(b.id));
  const row = (id: BucketId) => {
    const def = bucketDef(id);
    const isOn = on.has(id);
    const missing = def.requires.filter((r) => !on.has(r));
    return (
      <li key={id} className={`ad-brow${isOn ? "" : " off"}`} data-bucket={id}>
        <div className="ad-browmain">
          <div className="ad-browname">
            {def.label}
            {def.requires.length ? (
              <span className="ad-needs">Needs {def.requires.map((r) => bucketDef(r).label).join(", ")}</span>
            ) : null}
          </div>
          <div className="ad-browblurb">
            {def.blurb}
            {!isOn && missing.length ? (
              <span className="ad-hint">
                {" "}Switching it on also switches on {missing.map((m) => bucketDef(m).label).join(" and ")}.
              </span>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={isOn}
          aria-label={`${def.label} in this class`}
          className={`fv-switch${isOn ? " on" : ""}`}
          disabled={busy !== null}
          onClick={() => (isOn ? onTurnOff(id) : onTurnOn(id))}
        />
      </li>
    );
  };

  return (
    <>
      <div className="ad-note">
        <strong>Switching a bucket off hides it. It never deletes anything.</strong> Its activities,
        grades and files stay where they are, and switching it back on brings everything back as it
        was.
      </div>
      <h3 className="ad-eyebrow">
        On in this class <span className="ad-count">{onList.length} of {BUCKETS.length}</span>
      </h3>
      {onList.length ? <ul className="fv-card ad-blist">{onList.map((b) => row(b.id))}</ul> : <p className="ad-meta">None.</p>}
      {offList.length ? (
        <>
          <h3 className="ad-eyebrow">Off</h3>
          <ul className="fv-card ad-blist">{offList.map((b) => row(b.id))}</ul>
        </>
      ) : null}
      <h3 className="ad-eyebrow">Not built yet</h3>
      <ul className="fv-card ad-blist">
        {PLANNED.map((p) => (
          <li key={p.id} className="ad-brow off">
            <div className="ad-browmain">
              <div className="ad-browname">
                {p.label} <span className="ad-tag later">{p.status}</span>
                {p.needs ? <span className="ad-needs">Needs {p.needs}</span> : null}
              </div>
              <div className="ad-browblurb">{p.blurb}</div>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function RulesTab({
  on,
  busy,
  onSwitch,
}: {
  on: ReadonlySet<string>;
  busy: string | null;
  onSwitch: (id: RuleId, next: boolean) => void;
}) {
  return (
    <>
      <div className="ad-note">
        A class rule changes how one bucket works in this class. Off, the class works the standard
        way, which is how every new class starts.
      </div>
      {rulesBySet().map((s) => (
        <section key={s.set} className="ad-group">
          <h3 className="ad-eyebrow">{s.label}</h3>
          <ul className="fv-card ad-blist">
            {s.rules.map((r) => {
              const isOn = on.has(r.id);
              const missing = missingNeeds(r.id, on);
              const needed = ruleDependents(r.id, on);
              const blocked = isOn ? needed.length > 0 : missing.length > 0;
              return (
                <li key={r.id} className={`ad-brow${isOn ? "" : " off"}`} data-rule={r.id}>
                  <div className="ad-browmain">
                    <div className="ad-browname">
                      {r.label}
                      <span className="ad-needs">{bucketDef(r.bucket).label}</span>
                    </div>
                    <div className="ad-browblurb">{r.description}</div>
                    <div className="ad-hint">Off: {r.standard}</div>
                    {blocked ? (
                      <div className="ad-hint ad-warn">
                        {isOn
                          ? `${needed.map((n) => ruleDef(n).label).join(" and ")} ${needed.length === 1 ? "needs" : "need"} it: switch ${needed.length === 1 ? "that" : "those"} off first.`
                          : `Needs ${missing.map((n) => ruleDef(n).label).join(" and ")}: switch ${missing.length === 1 ? "that" : "those"} on first.`}
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    aria-label={`${r.label} in this class`}
                    className={`fv-switch${isOn ? " on" : ""}`}
                    disabled={busy !== null || blocked}
                    onClick={() => onSwitch(r.id, !isOn)}
                  />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="ad-meta">
        Need a rule that isn&rsquo;t here? Rules are written into the platform, one at a time, so
        that each is tested. There are {RULES.length} so far.
      </p>
    </>
  );
}

function PeopleTab({ cls }: { cls: AdminClass }) {
  const [staff, setStaff] = useState<StaffRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    classStaff(cls.id)
      .then((s) => alive && setStaff(s))
      .catch((e: unknown) => alive && setError(String((e as Error)?.message ?? e)));
    return () => {
      alive = false;
    };
  }, [cls.id]);

  if (error) return <div className="ad-error" role="alert">{error}</div>;
  if (!staff) return <p className="ad-meta">Loading…</p>;
  return (
    <>
      <ul className="fv-card ad-blist" id="ad-staff">
        {staff.map((p, i) => (
          <li key={`${p.role}-${p.email ?? i}`} className="ad-brow">
            <div className="ad-browmain">
              <div className="ad-browname">
                {p.name || p.email || "Unnamed"}
                <span className="ad-needs">{p.role === "instructor" ? "Instructor" : "Teaching fellow"}</span>
              </div>
              <div className="ad-browblurb">
                {p.email}
                {p.signed_in ? "" : " · hasn't signed in yet"}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="ad-meta">
        {cls.students} {cls.students === 1 ? "student" : "students"}. Students&rsquo; names and work
        aren&rsquo;t shown on the admin page; their instructor sees them in the class.
      </p>
    </>
  );
}

function LogTab({ courseId, version }: { courseId: string; version: string }) {
  const [rows, setRows] = useState<ChangeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    let alive = true;
    classChanges(courseId)
      .then((r) => alive && setRows(r))
      .catch((e: unknown) => alive && setError(String((e as Error)?.message ?? e)));
    return () => {
      alive = false;
    };
  }, [courseId]);
  // Read again whenever a switch moved.
  useEffect(load, [load, version]);

  if (error) return <div className="ad-error" role="alert">{error}</div>;
  if (!rows) return <p className="ad-meta">Loading…</p>;
  if (!rows.length) return <p className="ad-meta">Nothing has been switched in this class yet.</p>;
  return (
    <table className="ad-table" id="ad-log">
      <thead>
        <tr>
          <th>When</th>
          <th>What</th>
          <th>Change</th>
          <th>By</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${r.changed_at}-${i}`}>
            <td>{new Date(r.changed_at).toLocaleString()}</td>
            <td>
              {itemLabel(r.kind, r.item_id)} <span className="ad-meta">{r.kind === "bucket" ? "bucket" : "rule"}</span>
            </td>
            <td>{r.enabled ? "Switched on" : "Switched off"}</td>
            <td>{r.changed_by ?? "Someone no longer here"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
