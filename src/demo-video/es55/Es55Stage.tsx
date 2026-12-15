"use client";

// The ES 55 demo video's stage: a browser window with Collage in it, the
// student's Workspace (its tiles, the idea board, Progress) and the teaching
// team's Progress, where the board's replay lives, all on the in-memory ES 55
// class (./course, ./traceStore, ./boards). Overlays (cursor, captions,
// chapter cards, callouts, spotlight) are the MG486 stage's, from
// ../stage.css. scripts/demo-video/es55/record.cjs drives it through
// window.__demo and window.__es55; nothing here runs in the product.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CaptureLink } from "@/trace";
import { FIcon } from "@/faculty/icons";
import { ProgressScreen } from "@/faculty/trace/ProgressScreen";
import { SIcon } from "@/student/icons";
import { createOfflineAssistant } from "@/student/trace/assistant";
import { TraceChats } from "@/student/trace/TraceChats";
import { TraceProgress } from "@/student/trace/TraceProgress";
import { BoardScreen, WorkspaceHome } from "@/student/workspace/Workspace";
import { es55Board, LATE_ANALYZE, LIVE_ANALYZE, LIVE_DEFINE, LIVE_IDEATE, LIVE_SELECT, MAYA, studentBoard } from "./boards";
import { COURSE_CODE, COURSE_ID, COURSE_TITLE, URL_COURSE, INSTRUCTOR_INITIALS, INSTRUCTOR_NAME, STUDENT_EMAIL, TABLES, TABLE_ID, TERM } from "./course";
import { FutureWorkspace } from "./FutureWorkspace";
import { staffData, studentData } from "./traceStore";
import "@/student/student.css";
import "@/faculty/faculty.css";
import "../stage.css";
import "../theme-cool.css";
import "./es55.css";

type Persona = "student" | "faculty";
export type StudentScreen = "workspace" | "board" | "progress" | "chats" | "future";
type Chapter = { kicker?: string; title: string; sub?: string; steps?: string[]; tone?: "title" | "chapter" | "outro" } | null;
type Callout = { title: string; items: string[]; foot?: string } | null;
type Spot = { x: number; y: number; w: number; h: number } | null;

const HOST = "collage-team.vercel.app";
const URL_KEYS = ["pteam", "pview", "pchat", "pwho"];

export interface Es55DemoApi {
  setPersona(p: Persona): void;
  studentGo(screen: StudentScreen, chatId?: string | null): void;
  facultyGo(): void;
  /** On the future Workspace: how many of the idea tiles show. */
  ideas(n: number): void;
  /** On the future Workspace: the live tiles turned off for this class, by name. */
  off(names: string[]): void;
  caption(text: string | null): void;
  chapter(c: Chapter): void;
  callout(c: Callout): void;
  spot(s: Spot): void;
  cursorTo(x: number, y: number, ms: number): Promise<void>;
  cursorShow(on: boolean): void;
  press(): void;
}

declare global {
  interface Window {
    __es55?: typeof es55Board & { script: typeof SCRIPT };
  }
}

/** The teammates' steps the recorder plays in, and what Maya does herself. */
const SCRIPT = { LIVE_ANALYZE, LATE_ANALYZE, LIVE_DEFINE, LIVE_IDEATE, LIVE_SELECT, MAYA };

/** Collage Capture's status for the teaching team: every student at the table linked it. */
const staffLink: CaptureLink = {
  accountId: async () => "auth-user-staff",
  statusOf: async (ids) =>
    ids.map((studentId) => ({
      studentId,
      linked: true,
      linkedAt: "2027-01-27T15:00:00Z",
      extensionVersion: "0.1.0",
      autoIncludeProject: true,
      claudeProjectName: "ES 55 design work",
      scanRequestedAt: null,
      lastScanAt: "2027-02-04T23:00:00Z",
      lastScan: { counts: { chats_seen: 6, auto_recorded: 1 }, problem: null },
    })),
  newLinkCode: () => Promise.reject(new Error("Only students link Collage Capture.")),
  requestScan: () => Promise.reject(new Error("Only the student can ask for their own scan.")),
  unlink: async () => undefined,
};

function CollageMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7.5" fill="#002341" />
      <circle cx="11.4" cy="11.4" r="3.4" fill="#FFFCF2" opacity=".6" />
      <circle cx="20.6" cy="11.4" r="3.4" fill="#FFFCF2" opacity=".6" />
      <circle cx="11.4" cy="20.6" r="3.4" fill="#FFFCF2" opacity=".6" />
      <path d="M17.4 20.9 L19.8 23.3 L24.5 17.6" fill="none" stroke="#D6E1EE" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// ------------------------------------------------------------ the student

function StudentShell({
  screen,
  chatId,
  visit,
  ideas,
  off,
  go,
}: {
  screen: StudentScreen;
  chatId: string | null;
  visit: number;
  ideas: number;
  off: string[];
  go: (screen: StudentScreen, chatId?: string | null) => void;
}) {
  const assistant = useMemo(() => createOfflineAssistant(), []);
  const table = TABLES.find((t) => t.id === TABLE_ID)!;
  const toWorkspace = { label: "Workspace", onClick: () => go("workspace") };

  return (
    <div className="sv dv-sv">
      <aside className="sv-sidebar">
        <div className="sv-title">{COURSE_TITLE}</div>
        <div className="sv-meta">
          <span>{COURSE_CODE}</span>
          <span>· {TERM}</span>
        </div>
        <div className="sv-teamchip">
          <span className="sv-avatar" style={{ width: 28, height: 28, fontSize: 11 }}>
            T3
          </span>
          <span className="sv-ellip" style={{ minWidth: 0, fontSize: "var(--text-xs)", fontWeight: 600 }}>
            {table.name}
          </span>
        </div>
        <nav className="sv-nav">
          <button type="button" className="sv-navbtn">
            <SIcon name="assignment" size={18} />
            <span className="lbl">Assignments</span>
          </button>
          <button type="button" className="sv-navbtn on" onClick={() => go("workspace")}>
            <SIcon name="workspace" size={18} />
            <span className="lbl">Workspace</span>
          </button>
          <button type="button" className="sv-navbtn">
            <SIcon name="groups" size={18} />
            <span className="lbl">Team files</span>
          </button>
          <button type="button" className="sv-navbtn">
            <SIcon name="trophy" size={18} />
            <span className="lbl">Projects</span>
          </button>
        </nav>
        <div className="sv-spacer" />
        <div className="sv-foot">
          <div className="sv-acct">
            <span className="sv-ellip" style={{ maxWidth: "100%", fontSize: "var(--text-xs)", color: "var(--muted-foreground)" }}>
              {STUDENT_EMAIL}
            </span>
          </div>
          <button type="button" className="sv-btn outline sm" style={{ height: 26, padding: "0 10px", fontSize: "var(--text-2xs)" }}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="sv-main">
        <div className="sv-panel" key={`${screen}-${visit}`}>
          {screen === "workspace" ? (
            <WorkspaceHome eyebrow={`${COURSE_CODE} · ${table.name}`} onOpenBoard={() => go("board")} onOpenProgress={() => go("progress")} />
          ) : null}
          {screen === "future" ? <FutureWorkspace eyebrow={`${COURSE_CODE} · ${table.name}`} shown={ideas} off={off} /> : null}
          {screen === "board" ? <BoardScreen data={studentBoard} onBack={() => go("workspace")} /> : null}
          {screen === "progress" ? (
            <TraceProgress data={studentData} assistant={assistant} onOpenChat={(id) => go("chats", id)} back={toWorkspace} />
          ) : null}
          {screen === "chats" ? <TraceChats data={studentData} chatId={chatId} onPick={(id) => go("chats", id)} onBack={() => go("progress")} /> : null}
        </div>
      </main>
    </div>
  );
}

// ------------------------------------------------------- the teaching team

const NAV: { id: string; label: string; icon: string }[] = [
  { id: "activities", label: "Activities", icon: "assignment" },
  { id: "projects", label: "Projects", icon: "trophy" },
  { id: "progress", label: "Progress", icon: "timeline" },
  { id: "checkin", label: "Check-in", icon: "check" },
  { id: "review", label: "Review", icon: "assignment" },
  { id: "teams", label: "Teams", icon: "groups" },
  { id: "tfs", label: "TFs", icon: "school" },
];

function FacultyShell({ home, go }: { home: number; go: () => void }) {
  const students = TABLES.reduce((n, t) => n + t.members.length, 0);
  return (
    <div className="fv dv-fv">
      <aside className="fv-sidebar">
        <div className="fv-sidetop">
          <div className="fv-railtop">
            <button type="button" className="fv-collapse" aria-label="Collapse the sidebar">
              <FIcon name="panelLeft" size={17} />
            </button>
          </div>
          <button type="button" className="fv-coursehome">
            <span className="fv-coursetitle">{COURSE_TITLE}</span>
            <span className="fv-meta">
              <span>{students} students</span>
              <span>· {TERM}</span>
            </span>
          </button>
          <nav className="fv-nav">
            {NAV.map((t) => (
              <button key={t.id} type="button" data-nav={t.id} className={`fv-navbtn${t.id === "progress" ? " on" : ""}`} onClick={t.id === "progress" ? go : undefined}>
                <FIcon name={t.icon} size={18} />
                <span className="fv-navlbl">{t.label}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="fv-sidefoot">
          <div className="fv-acct">
            <span className="fv-email">{INSTRUCTOR_NAME} · Instructor</span>
          </div>
          <button type="button" className="fv-btn outline sm fv-signout">
            Sign out
          </button>
        </div>
      </aside>
      <div className="fv-main">
        <ProgressScreen courseId={COURSE_ID} home={home} reads={staffData} captureLink={staffLink} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------- the stage

export function Es55Stage() {
  const [persona, setPersona] = useState<Persona>("student");
  const [student, setStudent] = useState<{ screen: StudentScreen; chatId: string | null; visit: number }>({ screen: "workspace", chatId: null, visit: 0 });
  const [home, setHome] = useState(0);
  const [ideas, setIdeas] = useState(0);
  const [off, setOff] = useState<string[]>([]);
  const [caption, setCaption] = useState<string | null>(null);
  const [chapter, setChapter] = useState<Chapter>(null);
  const [callout, setCallout] = useState<Callout>(null);
  const [spot, setSpot] = useState<Spot>(null);
  const [cursor, setCursor] = useState({ x: 800, y: 470, ms: 0, on: false });
  const [pressed, setPressed] = useState(0);
  const [search, setSearch] = useState("");

  const studentGo = useCallback((screen: StudentScreen, chatId: string | null = null) => {
    setStudent((s) => ({ screen, chatId, visit: s.screen === "chats" && screen === "chats" && chatId ? s.visit : s.visit + 1 }));
  }, []);
  const facultyGo = useCallback(() => {
    window.history.replaceState(null, "", window.location.pathname);
    setHome((h) => h + 1);
  }, []);

  useEffect(() => {
    // The overlays in the app's blue-grey (../theme-cool.css), like the screens.
    document.documentElement.dataset.demoTheme = "cool";
    window.__es55 = { ...es55Board, script: SCRIPT };
    const api: Es55DemoApi = {
      setPersona: (p) => {
        window.history.replaceState(null, "", window.location.pathname);
        setPersona(p);
      },
      studentGo,
      facultyGo,
      ideas: setIdeas,
      off: setOff,
      caption: setCaption,
      chapter: setChapter,
      callout: setCallout,
      spot: setSpot,
      cursorTo: (x, y, ms) =>
        new Promise((done) => {
          setCursor({ x, y, ms, on: true });
          window.setTimeout(done, ms);
        }),
      cursorShow: (on) => setCursor((c) => ({ ...c, on })),
      press: () => setPressed((n) => n + 1),
    };
    (window as unknown as { __demo: Es55DemoApi }).__demo = api;
    const poll = window.setInterval(() => setSearch(window.location.search), 200);
    return () => {
      window.clearInterval(poll);
      delete (window as unknown as { __demo?: Es55DemoApi }).__demo;
      delete window.__es55;
    };
  }, [studentGo, facultyGo]);

  const extra = (() => {
    const q = new URLSearchParams(search);
    const out = new URLSearchParams();
    for (const k of URL_KEYS) {
      const v = q.get(k);
      if (v) out.set(k, v);
    }
    const s = out.toString();
    return s ? `&${s}` : "";
  })();

  const sScreen = student.screen === "future" ? "workspace" : student.screen;
  const address =
    persona === "faculty"
      ? `${HOST}/ck?s=progress&c=${URL_COURSE}${extra}`
      : `${HOST}/ck?s=${sScreen}${student.screen === "chats" && student.chatId ? `&chat=${student.chatId}` : ""}`;
  const title =
    persona === "faculty"
      ? "Progress · Collage"
      : `${{ workspace: "Workspace", future: "Workspace", board: "Idea board", progress: "Progress", chats: "Your chats" }[student.screen]} · Collage`;

  return (
    <div className="dv-stage">
      <div className="dv-window">
        <div className="dv-tabstrip">
          <div className="dv-lights">
            <span />
            <span />
            <span />
          </div>
          <button type="button" className="dv-tab on">
            <CollageMark />
            <span className="dv-tab-title">{title}</span>
            <span className="dv-tab-x">×</span>
          </button>
          <span className="dv-tab-new">+</span>
        </div>

        <div className="dv-toolbar">
          <span className="dv-nav">
            <Icon d="M15 6l-6 6 6 6" />
          </span>
          <span className="dv-nav dim">
            <Icon d="M9 6l6 6-6 6" />
          </span>
          <span className="dv-nav">
            <Icon d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
          </span>
          <div className="dv-address" data-testid="address">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <rect x="5" y="11" width="14" height="9" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            <span>{address}</span>
          </div>
          <div className="dv-exts">
            <span className="dv-nav">
              <Icon d="M10 3.5h4v3a1.5 1.5 0 0 0 3 0h0a1.5 1.5 0 0 1 3 0V10h-3a1.5 1.5 0 0 0 0 3h3v4.5a1.5 1.5 0 0 1-1.5 1.5H14v-3a1.5 1.5 0 0 0-3 0v3H6.5A1.5 1.5 0 0 1 5 17.5V14h3a1.5 1.5 0 0 0 0-3H5V5a1.5 1.5 0 0 1 1.5-1.5z" />
            </span>
            <span className={`dv-me ${persona}`}>{persona === "student" ? "MR" : INSTRUCTOR_INITIALS}</span>
          </div>
        </div>

        <div className="dv-content">
          <div className="dv-pane">
            {persona === "student" ? (
              <StudentShell screen={student.screen} chatId={student.chatId} visit={student.visit} ideas={ideas} off={off} go={studentGo} />
            ) : (
              <FacultyShell home={home} go={facultyGo} />
            )}
          </div>
        </div>
      </div>

      {spot ? <div className="dv-spot" style={{ left: spot.x - 6, top: spot.y - 6, width: spot.w + 12, height: spot.h + 12 }} /> : null}

      {callout ? (
        <aside className="dv-callout">
          <h3>{callout.title}</h3>
          <ul>
            {callout.items.map((it) => (
              <li key={it}>{it}</li>
            ))}
          </ul>
          {callout.foot ? <p>{callout.foot}</p> : null}
        </aside>
      ) : null}

      <div className={`dv-caption${caption ? " on" : ""}`}>{caption ? <span>{caption}</span> : null}</div>

      <div className={`dv-chapter${chapter ? " on" : ""} ${chapter?.tone ?? "chapter"}`}>
        {chapter ? (
          <div className="dv-chapter-in">
            {chapter.tone === "title" || chapter.tone === "outro" ? <CollageMark size={64} /> : null}
            {chapter.kicker ? <div className="dv-kicker">{chapter.kicker}</div> : null}
            <h1>{chapter.title}</h1>
            {chapter.sub ? <p>{chapter.sub}</p> : null}
            {chapter.steps ? (
              <ol className="dv-steps">
                {chapter.steps.map((st, i) => (
                  <li key={st}>
                    <span>{i + 1}</span>
                    {st}
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        ) : null}
      </div>

      <div
        className={`dv-cursor${cursor.on ? " on" : ""}`}
        style={{ transform: `translate(${cursor.x}px, ${cursor.y}px)`, transitionDuration: `${cursor.ms}ms, 200ms` }}
      >
        <span key={pressed} className={pressed ? "dv-ripple" : undefined} />
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 3l14 8.2-6.3 1.4 3.6 6.9-2.6 1.3-3.6-6.9L5 18.3z" fill="#111" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}
