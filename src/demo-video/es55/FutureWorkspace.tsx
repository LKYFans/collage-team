"use client";

// The ES 55 video's "where it could go": the Workspace as it is (the idea
// board and Progress, the real tiles' markup from src/student/workspace), each
// tagged "On" for this class with where it came from (Progress was built for
// another class), and tools from the course outline beside them as dashed
// "idea" tiles. None of those exists; they are suggestions for the instructor
// to react to, and the video says so. Only the demo video shows this.

import "@/student/workspace/workspace.css";

const TIMELINE: { color: string; width: string }[] = [
  { color: "#0e7c57", width: "56%" },
  { color: "#6d28d9", width: "78%" },
  { color: "#0369a1", width: "64%" },
  { color: "#b45309", width: "46%" },
];

const INK = "#5d7288";
const SOFT = "#b9cbe0";

/** Tools from the ES 55 outline, with where each comes in. */
export const IDEA_TILES: { name: string; when: string; art: JSX.Element }[] = [
  {
    name: "Problem statement",
    when: "Lecture 5",
    art: (
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        <rect x="14" y="14" width="92" height="7" rx="3.5" fill={SOFT} />
        <rect x="14" y="29" width="78" height="7" rx="3.5" fill={INK} opacity=".55" />
        <rect x="14" y="44" width="86" height="7" rx="3.5" fill={SOFT} />
        <rect x="14" y="59" width="54" height="7" rx="3.5" fill={SOFT} />
      </svg>
    ),
  },
  {
    name: "Specs & statistics",
    when: "Lecture 7",
    art: (
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        {[10, 22, 38, 52, 40, 24, 12].map((h, i) => (
          <rect key={i} x={18 + i * 12} y={66 - h} width="9" height={h} rx="2" fill={i === 3 ? INK : SOFT} opacity={i === 3 ? 0.6 : 1} />
        ))}
        <path d="M14 66h92" stroke={INK} strokeWidth="1.5" opacity=".5" />
      </svg>
    ),
  },
  {
    name: "Prototype log",
    when: "Practica 1",
    art: (
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        <rect x="16" y="22" width="26" height="36" rx="3" fill="none" stroke={INK} strokeDasharray="3 3" opacity=".6" />
        <rect x="47" y="22" width="26" height="36" rx="3" fill={SOFT} />
        <rect x="78" y="22" width="26" height="36" rx="3" fill={INK} opacity=".55" />
        <path d="M42 40h5M73 40h5" stroke={INK} strokeWidth="1.5" opacity=".5" />
      </svg>
    ),
  },
  {
    name: "House of Quality",
    when: "Lecture 12",
    art: (
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        <path d="M38 30 L64 10 L90 30 Z" fill={SOFT} />
        {[0, 1, 2, 3].map((r) =>
          [0, 1, 2, 3].map((c) => (
            <rect key={`${r}${c}`} x={38 + c * 13} y={32 + r * 11} width="11" height="9" rx="1.5" fill={(r + c) % 3 === 0 ? INK : SOFT} opacity={(r + c) % 3 === 0 ? 0.55 : 1} />
          )),
        )}
        {[0, 1, 2, 3].map((r) => (
          <rect key={r} x={16} y={32 + r * 11} width="19" height="9" rx="1.5" fill={SOFT} />
        ))}
      </svg>
    ),
  },
  {
    name: "Morph chart",
    when: "Lecture 13",
    art: (
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        {[0, 1, 2].map((r) =>
          [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} x={18 + c * 22} y={12 + r * 20} width="18" height="15" rx="3" fill={SOFT} />),
        )}
        <path d="M49 19.5 L71 39.5 L49 59.5" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" opacity=".7" />
      </svg>
    ),
  },
  {
    name: "System map",
    when: "Lecture 14",
    art: (
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        <path d="M34 24 L60 42 L88 22 M60 42 L44 62 M60 42 L82 60" fill="none" stroke={INK} strokeWidth="1.6" opacity=".5" />
        <circle cx="34" cy="24" r="8" fill={SOFT} />
        <circle cx="88" cy="22" r="8" fill={SOFT} />
        <circle cx="44" cy="62" r="8" fill={SOFT} />
        <circle cx="82" cy="60" r="8" fill={SOFT} />
        <circle cx="60" cy="42" r="10" fill={INK} opacity=".55" />
      </svg>
    ),
  },
  {
    name: "Design review",
    when: "Peer critique",
    art: (
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">
        <path d="M16 16h52a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6H34l-9 8v-8h-3a6 6 0 0 1-6-6V22a6 6 0 0 1 6-6z" fill={SOFT} />
        <path d="M104 32H56a6 6 0 0 0-6 6v16a6 6 0 0 0 6 6h28l9 8v-8h5a6 6 0 0 0 6-6V38a6 6 0 0 0-6-6z" fill={INK} opacity=".5" />
      </svg>
    ),
  },
];

/** The tiles this class has now, each with where it came from. */
const LIVE: { name: string; from: string; art: JSX.Element }[] = [
  {
    name: "Idea board",
    from: "Practica 0",
    art: (
      <span className="ws-art" aria-hidden="true">
        <i style={{ background: "#dcecfa", transform: "rotate(-5deg)" }} />
        <i style={{ background: "#ffe9b3", transform: "rotate(4deg)" }} />
        <i style={{ background: "#d9f2e3", transform: "rotate(3deg)" }} />
        <i style={{ background: "#fbe0ec", transform: "rotate(-3deg)" }} />
      </span>
    ),
  },
  {
    name: "Progress",
    from: "From another class",
    art: (
      <span className="ws-art tl" aria-hidden="true">
        {TIMELINE.map((t) => (
          <span key={t.color} className="ws-tl-row">
            <span className="ws-tl-dot" style={{ background: t.color }} />
            <span className="ws-tl-bar" style={{ width: t.width }} />
          </span>
        ))}
      </span>
    ),
  },
];

export function FutureWorkspace({ eyebrow, shown, off = [] }: { eyebrow: string; shown: number; off?: string[] }) {
  return (
    <section className="sv-screen" aria-label="Workspace">
      <div className="sv-head ws-head">
        <div className="sv-eyebrow">{eyebrow}</div>
        <h1 className="sv-h1">Workspace</h1>
      </div>
      <div className="sv-scroll">
        <ul className="ws-tools" aria-label="Tools">
          {LIVE.map((t) => {
            const isOff = off.includes(t.name);
            return (
              <li key={t.name}>
                <button type="button" className={`ws-tool es-live${isOff ? " es-off" : ""}`}>
                  {t.art}
                  <span className="es-idea-name">
                    <b>{t.name}</b>
                    <span className={`es-idea-tag ${isOff ? "es-offtag" : "es-on"}`}>{isOff ? "Off" : "On"}</span>
                  </span>
                  <span className="es-idea-when">{t.from}</span>
                </button>
              </li>
            );
          })}
          {IDEA_TILES.map((t, i) => (
            <li key={t.name} className={`es-idea${i < shown ? " on" : ""}`} data-idea={t.name}>
              <div className="ws-tool es-idea-tool">
                <span className="ws-art es-idea-art">{t.art}</span>
                <span className="es-idea-name">
                  <b>{t.name}</b>
                  <span className="es-idea-tag">Idea</span>
                </span>
                <span className="es-idea-when">{t.when}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
