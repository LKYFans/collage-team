"use client";

import { useMemo, useState } from "react";
import { BUCKETS, bucketDef } from "@/buckets/registry";
import type { BucketId } from "@/buckets/types";
import { createClass } from "./data";
import { addedFor, BUCKET_GROUPS, looksLikeEmail, PLANNED, withNeeds } from "./model";

/**
 * A class for an instructor: four fields and the buckets. Picking a bucket
 * picks what it needs. Class rules are added afterwards, on the class's page,
 * because most classes have none.
 */
export function NewClassScreen({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [term, setTerm] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [picked, setPicked] = useState<Set<BucketId>>(() => new Set(["assignments"]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const on = useMemo(() => withNeeds(picked), [picked]);
  const added = useMemo(() => addedFor(picked), [picked]);

  const toggle = (id: BucketId) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      // Added only because something else needs it: unticking it would be
      // undone at once, so it stays, and says why.
      else if (!added.has(id)) next.add(id);
      else return prev;
      return next;
    });
  };

  const nameOk = name.trim() !== "";
  const emailOk = looksLikeEmail(email);
  const ready = nameOk && emailOk && !busy;

  const submit = async () => {
    setTried(true);
    if (!nameOk || !emailOk) return;
    setBusy(true);
    setError(null);
    try {
      const id = await createClass({
        name: name.trim(),
        term: term.trim(),
        code: code.trim(),
        instructorEmail: email.trim(),
        buckets: BUCKETS.map((b) => b.id).filter((b) => on.has(b)),
        rules: [],
      });
      onCreated(id);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      setBusy(false);
    }
  };

  const addedNote = [...added.entries()]
    .map(([need, by]) => `${bucketDef(need).label} was added because ${bucketDef(by).label} needs it`)
    .join(" · ");

  return (
    <div className="fv-panel ad-panel">
      <nav className="ad-crumbs" aria-label="Breadcrumb">
        <button type="button" className="fv-pwlink" onClick={onCancel}>
          Classes
        </button>
        <span aria-hidden="true">›</span>
        <span>New class</span>
      </nav>
      <h1 className="fv-h1 ad-h1">New class</h1>
      <p className="ad-lede">
        Fill in four things and pick the buckets. Nothing here is permanent: buckets can be switched
        on or off later without losing anything.
      </p>

      <div className="fv-scroll">
        <form
          id="ad-newclass"
          // Its own messages, beside each field, rather than the browser's bubble.
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="fv-card ad-fields">
            <label className="ad-field">
              <span>Class name</span>
              <input
                className="fv-in"
                id="ad-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={tried && !nameOk}
              />
              {tried && !nameOk ? <span className="ad-err">A class needs a name.</span> : null}
            </label>
            <label className="ad-field">
              <span>Term</span>
              <input className="fv-in" id="ad-term" value={term} placeholder="Spring 2027" onChange={(e) => setTerm(e.target.value)} />
            </label>
            <label className="ad-field">
              <span>Instructor&rsquo;s email</span>
              <input
                className="fv-in"
                id="ad-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={tried && !emailOk}
              />
              {tried && !emailOk ? (
                <span className="ad-err">That email doesn&rsquo;t look right.</span>
              ) : (
                <span className="ad-hint">They get the class when they sign in with it.</span>
              )}
            </label>
            <label className="ad-field">
              <span>
                Course code <span className="ad-hint">(optional)</span>
              </span>
              <input
                className="fv-in"
                id="ad-code"
                value={code}
                placeholder="For your own reference"
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          </div>

          <div className="ad-sechead">
            <h2 className="ad-h2">Buckets</h2>
            <span className="ad-hint">Picking a bucket also picks what it needs.</span>
          </div>

          {BUCKET_GROUPS.map((g) => (
            <section key={g.label} className="ad-group">
              <h3 className="ad-eyebrow">{g.label}</h3>
              <div className="ad-grid">
                {g.ids.map((id) => {
                  const def = bucketDef(id);
                  const isOn = on.has(id);
                  const by = added.get(id);
                  return (
                    <label key={id} className={`ad-pick${isOn ? " on" : ""}`} data-bucket={id}>
                      <input
                        type="checkbox"
                        checked={isOn}
                        onChange={() => toggle(id)}
                        aria-describedby={`ad-pick-${id}`}
                      />
                      <span className="ad-pickbody">
                        <span className="ad-pickname">
                          {def.label} <span className="ad-tag built">Built</span>
                        </span>
                        <span className="ad-pickblurb" id={`ad-pick-${id}`}>
                          {def.blurb}
                          {def.requires.length ? (
                            <span className="ad-needs"> Needs {def.requires.map((r) => bucketDef(r).label).join(", ")}</span>
                          ) : null}
                          {by ? <span className="ad-added"> Added for {bucketDef(by).label}</span> : null}
                        </span>
                      </span>
                    </label>
                  );
                })}
                {PLANNED.filter((p) => p.group === g.label).map((p) => (
                  <div key={p.id} className="ad-pick planned" aria-disabled="true">
                    <input type="checkbox" disabled aria-label={`${p.label}: ${p.status.toLowerCase()}`} />
                    <span className="ad-pickbody">
                      <span className="ad-pickname">
                        {p.label} <span className="ad-tag later">{p.status}</span>
                      </span>
                      <span className="ad-pickblurb">{p.blurb}</span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}

          {error ? (
            <div className="ad-error" role="alert">
              {error}
            </div>
          ) : null}

          <div className="fv-card ad-submitbar">
            <div className="ad-summary">
              <strong>
                {on.size} {on.size === 1 ? "bucket" : "buckets"}
              </strong>
              {addedNote ? ` · ${addedNote}` : ""} · Class rules can be added after the class is created
            </div>
            <div className="ad-btns">
              <button type="button" className="fv-btn outline" onClick={onCancel} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="fv-btn primary" id="ad-create" disabled={!ready && tried}>
                {busy ? "Creating…" : "Create class"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
