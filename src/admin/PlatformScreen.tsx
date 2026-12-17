"use client";

import { useCallback, useEffect, useState } from "react";
import {
  addAdmin,
  aiSettings,
  allowAi,
  disallowAi,
  listAdmins,
  removeAdmin,
  setAi,
  type AdminRow,
  type AiSettings,
} from "./data";
import { looksLikeAiEntry, looksLikeEmail } from "./model";

/** The platform's own settings: who its admins are, and the AI helper. */
export function PlatformScreen({ myId }: { myId: string }) {
  const [admins, setAdmins] = useState<AdminRow[] | null>(null);
  const [ai, setAiState] = useState<AiSettings | null>(null);
  const [newAdmin, setNewAdmin] = useState("");
  const [newEntry, setNewEntry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [a, s] = await Promise.all([listAdmins(), aiSettings()]);
    setAdmins(a);
    setAiState(s);
  }, []);

  useEffect(() => {
    load().catch((e: unknown) => setError(String((e as Error)?.message ?? e)));
  }, [load]);

  const run = async (work: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      after?.();
      await load();
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fv-panel ad-panel">
      <h1 className="fv-h1 ad-h1">Platform</h1>
      <p className="ad-lede">Who runs the platform, and who may use the AI helper.</p>
      {error ? (
        <div className="ad-error" role="alert">
          {error}
        </div>
      ) : null}
      <div className="fv-scroll">
        <section className="ad-group">
          <h2 className="ad-h2">Platform admins</h2>
          <p className="ad-meta">
            Admins create classes and switch their buckets and rules. They don&rsquo;t see students&rsquo;
            work or grades.
          </p>
          {admins ? (
            <ul className="fv-card ad-blist" id="ad-admins">
              {admins.map((a) => (
                <li key={a.user_id} className="ad-brow">
                  <div className="ad-browmain">
                    <div className="ad-browname">
                      {a.email ?? "An account no longer here"}
                      {a.user_id === myId ? <span className="ad-needs">You</span> : null}
                    </div>
                    <div className="ad-browblurb">Admin since {new Date(a.added_at).toLocaleDateString()}</div>
                  </div>
                  <button
                    type="button"
                    className="fv-btn outline sm"
                    disabled={busy || admins.length < 2}
                    title={admins.length < 2 ? "The platform needs at least one admin." : undefined}
                    onClick={() => void run(() => removeAdmin(a.user_id))}
                  >
                    {a.user_id === myId ? "Step down" : "Remove"}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ad-meta">Loading…</p>
          )}
          <form
            className="ad-inline"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!looksLikeEmail(newAdmin)) {
                setError("That email doesn't look right.");
                return;
              }
              void run(() => addAdmin(newAdmin.trim()), () => setNewAdmin(""));
            }}
          >
            <input
              className="fv-in"
              id="ad-admin-email"
              type="email"
              placeholder="Their email; they must have signed in once"
              aria-label="New admin's email"
              value={newAdmin}
              onChange={(e) => setNewAdmin(e.target.value)}
            />
            <button type="submit" className="fv-btn outline" disabled={busy || !newAdmin.trim()}>
              Add admin
            </button>
          </form>
        </section>

        <section className="ad-group">
          <h2 className="ad-h2">AI helper</h2>
          {ai ? (
            <>
              <div className="fv-card ad-brow" style={{ listStyle: "none" }}>
                <div className="ad-browmain">
                  <div className="ad-browname">On for this platform</div>
                  <div className="ad-browblurb">
                    Off, nobody can use it, whatever the list below says. A class also needs the
                    Instructor AI helper bucket.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  id="ad-ai-switch"
                  aria-checked={ai.enabled}
                  aria-label="AI helper on for this platform"
                  className={`fv-switch${ai.enabled ? " on" : ""}`}
                  disabled={busy}
                  onClick={() => void run(() => setAi(!ai.enabled))}
                />
              </div>
              <h3 className="ad-eyebrow">Who may use it</h3>
              <p className="ad-meta">
                An email address, or @ and a domain for everyone there (subdomains too). The
                server&rsquo;s own ASSISTANT_ALLOWED_EMAILS setting still works beside this list.
              </p>
              {ai.entries.length ? (
                <ul className="fv-card ad-blist" id="ad-ai-list">
                  {ai.entries.map((e) => (
                    <li key={e} className="ad-brow">
                      <div className="ad-browmain">
                        <div className="ad-browname">{e}</div>
                      </div>
                      <button
                        type="button"
                        className="fv-btn outline sm"
                        disabled={busy}
                        onClick={() => void run(() => disallowAi(e))}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ad-meta">Nobody is on the list here.</p>
              )}
              <form
                className="ad-inline"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!looksLikeAiEntry(newEntry)) {
                    setError("Give an email address, or @ and a domain for everyone there.");
                    return;
                  }
                  void run(() => allowAi(newEntry.trim()), () => setNewEntry(""));
                }}
              >
                <input
                  className="fv-in"
                  id="ad-ai-entry"
                  placeholder="name@school.edu or @school.edu"
                  aria-label="Email or domain to allow"
                  value={newEntry}
                  onChange={(e) => setNewEntry(e.target.value)}
                />
                <button type="submit" className="fv-btn outline" disabled={busy || !newEntry.trim()}>
                  Allow
                </button>
              </form>
            </>
          ) : (
            <p className="ad-meta">Loading…</p>
          )}
        </section>
      </div>
    </div>
  );
}
