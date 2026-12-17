"use client";

import { bucketDef } from "@/buckets/registry";
import { ruleDef } from "@/classRules/registry";
import { BUCKET_GROUPS, PLANNED, rulesBySet, type AdminClass } from "./model";

/** Every bucket, what it does and needs, and how many classes have it on. */
export function BucketsScreen({ classes }: { classes: AdminClass[] }) {
  const count = (id: string) => classes.filter((c) => c.buckets.includes(id)).length;
  return (
    <div className="fv-panel ad-panel">
      <h1 className="fv-h1 ad-h1">Buckets</h1>
      <p className="ad-lede">
        What a class can have. Each class switches these on and off on its own page; switching one
        off never deletes anything.
      </p>
      <div className="fv-scroll">
        {BUCKET_GROUPS.map((g) => (
          <section key={g.label} className="ad-group">
            <h3 className="ad-eyebrow">{g.label}</h3>
            <ul className="fv-card ad-blist">
              {g.ids.map((id) => {
                const def = bucketDef(id);
                const n = count(id);
                return (
                  <li key={id} className="ad-brow" data-bucket={id}>
                    <div className="ad-browmain">
                      <div className="ad-browname">
                        {def.label} <span className="ad-tag built">Built</span>
                        {def.requires.length ? (
                          <span className="ad-needs">Needs {def.requires.map((r) => bucketDef(r).label).join(", ")}</span>
                        ) : null}
                      </div>
                      <div className="ad-browblurb">{def.blurb}</div>
                    </div>
                    <span className="ad-meta">
                      On in {n} of {classes.length} {classes.length === 1 ? "class" : "classes"}
                    </span>
                  </li>
                );
              })}
              {PLANNED.filter((p) => p.group === g.label).map((p) => (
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
          </section>
        ))}
      </div>
    </div>
  );
}

/** Every class rule, what it does on and off, and how many classes have it. */
export function RulesScreen({ classes }: { classes: AdminClass[] }) {
  const count = (id: string) => classes.filter((c) => c.rules.includes(id)).length;
  return (
    <div className="fv-panel ad-panel">
      <h1 className="fv-h1 ad-h1">Class rules</h1>
      <p className="ad-lede">
        A class rule changes how one bucket works for one class. New classes have none: they work
        the standard way. Switch rules on from a class&rsquo;s page.
      </p>
      <div className="fv-scroll">
        {rulesBySet().map((s) => (
          <section key={s.set} className="ad-group">
            <h3 className="ad-eyebrow">{s.label}</h3>
            <ul className="fv-card ad-blist">
              {s.rules.map((r) => (
                <li key={r.id} className="ad-brow" data-rule={r.id}>
                  <div className="ad-browmain">
                    <div className="ad-browname">
                      {r.label}
                      <span className="ad-needs">{bucketDef(r.bucket).label}</span>
                      {r.needs?.length ? (
                        <span className="ad-needs">Needs {r.needs.map((n) => ruleDef(n).label).join(", ")}</span>
                      ) : null}
                    </div>
                    <div className="ad-browblurb">{r.description}</div>
                    <div className="ad-hint">Off: {r.standard}</div>
                  </div>
                  <span className="ad-meta">
                    On in {count(r.id)} of {classes.length} {classes.length === 1 ? "class" : "classes"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
