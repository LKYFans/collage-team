"use client";

import { useMemo, useState } from "react";
import { FIcon } from "@/faculty/icons";
import { bucketDef } from "@/buckets/registry";
import { filterClasses, isBucketId, ruleCounts, termsOf, type AdminClass } from "./model";

/** Every class on the platform, searchable, with a way to make one. */
export function ClassesScreen({
  classes,
  onOpen,
  onNew,
}: {
  classes: AdminClass[];
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState<string | null>(null);
  const terms = useMemo(() => termsOf(classes), [classes]);
  const shown = useMemo(() => filterClasses(classes, query, term), [classes, query, term]);

  return (
    <div className="fv-panel ad-panel">
      <div className="ad-head">
        <div>
          <h1 className="fv-h1 ad-h1">Classes</h1>
          <p className="ad-lede">
            Every class on the platform. Create one for an instructor, choose its buckets, and they
            sign in to a class that&rsquo;s ready.
          </p>
        </div>
        <button type="button" className="fv-btn primary" id="ad-new" onClick={onNew}>
          <FIcon name="add" size={16} /> New class
        </button>
      </div>

      <div className="ad-filters">
        <input
          className="fv-in ad-search"
          type="search"
          placeholder="Search classes or instructors"
          aria-label="Search classes or instructors"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className="fv-in ad-term"
          aria-label="Term"
          value={term ?? ""}
          onChange={(e) => setTerm(e.target.value || null)}
        >
          <option value="">Term: All terms</option>
          {terms.map((t) => (
            <option key={t} value={t}>
              Term: {t}
            </option>
          ))}
        </select>
      </div>

      <div className="fv-scroll">
        {classes.length === 0 ? (
          <div className="ad-empty">
            No classes yet. <button type="button" className="fv-pwlink" onClick={onNew}>Create the first one.</button>
          </div>
        ) : shown.length === 0 ? (
          <div className="ad-empty">No class matches that.</div>
        ) : (
          <table className="ad-table" id="ad-classes">
            <thead>
              <tr>
                <th>Class</th>
                <th>Instructor</th>
                <th className="num">Students</th>
                <th>Buckets on</th>
                <th>Class rules</th>
                <th aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const on = c.buckets.filter(isBucketId);
                const rules = ruleCounts(c.rules);
                return (
                  <tr key={c.id} className="ad-row" onClick={() => onOpen(c.id)}>
                    <td>
                      <button
                        type="button"
                        className="ad-rowlink"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(c.id);
                        }}
                      >
                        {c.name}
                      </button>
                      <div className="ad-meta">
                        {[c.term, c.code ? `code ${c.code}` : null].filter(Boolean).join(" · ") || "No term"}
                      </div>
                    </td>
                    <td>
                      <div>{c.instructor_name || c.instructor_email || "Nobody"}</div>
                      <div className={c.waiting_for_instructor ? "ad-meta ad-warn" : "ad-meta"}>
                        {c.waiting_for_instructor ? "Hasn't signed in yet" : "Ready"}
                      </div>
                    </td>
                    <td className="num">{c.students}</td>
                    <td>
                      <div className="ad-chips">
                        {on.slice(0, 2).map((b) => (
                          <span key={b} className="ad-chip">
                            {bucketDef(b).label}
                          </span>
                        ))}
                        {on.length > 2 ? <span className="ad-chip">+{on.length - 2}</span> : null}
                        {on.length === 0 ? <span className="ad-meta">None</span> : null}
                      </div>
                    </td>
                    <td>
                      {rules.length ? (
                        <div className="ad-chips">
                          {rules.map((r) => (
                            <span key={r} className="ad-chip soft">
                              {r}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="ad-meta">None</span>
                      )}
                    </td>
                    <td className="ad-chev">
                      <FIcon name="chevronRight" size={18} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
