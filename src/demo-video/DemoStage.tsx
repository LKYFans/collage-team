"use client";

// The demo video's stage: one page that looks like a browser window, with a
// chat tab and a Collage tab, the Collage Capture icon in the toolbar and its
// popup, and the overlays the video needs (cursor, captions, chapter cards).
// scripts/demo-video/record.cjs drives it through window.__demo and records
// it; nothing here runs in the product.

import { useCallback, useEffect, useRef, useState } from "react";
import { ClaudeTab } from "./ClaudeTab";
import { CHAT_PROJECT_ID } from "./claudeChats";
import { CLASS_CSV, CLASS_FILE_NAME } from "./classList";
import { COURSE_ID } from "./course";
import { extension } from "./extensionStandIn";
import { FacultyShell, type FacultyScreen, type Staff } from "./FacultyShell";
import { StudentShell, type StudentScreen } from "./StudentShell";
import "./stage.css";
import "./theme-cool.css";

type Persona = "student" | "faculty";
type Tab = "chat" | "collage";
type Chapter = { kicker?: string; title: string; sub?: string; steps?: string[]; tone?: "title" | "chapter" | "outro" } | null;
type Callout = { title: string; items: string[]; foot?: string } | null;
type Spot = { x: number; y: number; w: number; h: number } | null;
/** Where real claude.ai footage goes: a slate the editor replaces with the clip. */
type Slot = { label: string; title: string; lines: string[] } | null;

const HOST = "collage-team.vercel.app";
const URL_KEYS = ["pteam", "pview", "pchat", "proj", "team", "slot", "edit", "board"];

export interface DemoApi {
  setPersona(p: Persona): void;
  setTab(t: Tab): void;
  studentGo(screen: StudentScreen, chatId?: string | null): void;
  facultyGo(screen: FacultyScreen): void;
  /** Who is signed in on the faculty side: the instructor, or the seminar leader who forms the teams. */
  setStaff(who: Staff): void;
  popup(open: boolean): void;
  openImport(): void;
  caption(text: string | null): void;
  chapter(c: Chapter): void;
  callout(c: Callout): void;
  spot(s: Spot): void;
  slot(s: Slot): void;
  cursorTo(x: number, y: number, ms: number): Promise<void>;
  cursorShow(on: boolean): void;
  press(): void;
}

declare global {
  interface Window {
    __demo?: DemoApi;
    __demoExtension?: typeof extension;
    /** The seminar leader's class spreadsheet, for the recorder to attach in the team scene. */
    __demoClassFile?: { name: string; text: string };
  }
}

function CollageMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7.5" fill="#002341" />
      <circle cx="11.4" cy="11.4" r="3.4" fill="#FFFCF2" opacity=".6" />
      <circle cx="20.6" cy="11.4" r="3.4" fill="#FFFCF2" opacity=".6" />
      <circle cx="11.4" cy="20.6" r="3.4" fill="#FFFCF2" opacity=".6" />
      <path d="M17.4 20.9 L19.8 23.3 L24.5 17.6" fill="none" stroke="#EFDFAD" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChatMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="6" fill="#5b5bd6" />
      <path d="M7 8h10v6h-5l-3 2.5V14H7z" fill="#fff" />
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

function useWaiting(): number {
  const [n, setN] = useState(extension.waitingCount);
  useEffect(() => extension.subscribe(() => setN(extension.waitingCount)), []);
  return n;
}

/** The popup: the real panel.html, served by the recorder at /demo-ext/, as tall as its content. */
function Popup({ onClose }: { onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(300);

  const onLoad = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    const fit = () => setHeight(Math.ceil(doc.documentElement.scrollHeight));
    new ResizeObserver(fit).observe(doc.body);
    fit();
  };

  return (
    <>
      <div className="dv-popup-scrim" onClick={onClose} />
      <div className="dv-popup" style={{ height }}>
        <iframe ref={frame} className="dv-popup-frame" src="/demo-ext/panel.html" title="Collage Capture" onLoad={onLoad} />
      </div>
    </>
  );
}

export function DemoStage() {
  const [persona, setPersona] = useState<Persona>("student");
  const [tab, setTab] = useState<Tab>("chat");
  const [student, setStudent] = useState<{ screen: StudentScreen; chatId: string | null; visit: number }>({ screen: "progress", chatId: null, visit: 0 });
  const [faculty, setFaculty] = useState<{ screen: FacultyScreen; home: number }>({ screen: "progress", home: 0 });
  const [staff, setStaff] = useState<Staff>("instructor");
  const [popup, setPopup] = useState(false);
  const [chatTitle, setChatTitle] = useState<string | null>(null);
  const [caption, setCaption] = useState<string | null>(null);
  const [chapter, setChapter] = useState<Chapter>(null);
  const [callout, setCallout] = useState<Callout>(null);
  const [spot, setSpot] = useState<Spot>(null);
  const [slot, setSlot] = useState<Slot>(null);
  const [cursor, setCursor] = useState({ x: 800, y: 470, ms: 0, on: false });
  const [pressed, setPressed] = useState(0);
  const [search, setSearch] = useState("");
  const waiting = useWaiting();

  const studentGo = useCallback((screen: StudentScreen, chatId: string | null = null) => {
    // Picking another chat inside Your chats keeps the screen, as the real app does (it only sets the chat).
    setStudent((s) => ({ screen, chatId, visit: s.screen === "chats" && screen === "chats" && chatId ? s.visit : s.visit + 1 }));
  }, []);

  const facultyGo = useCallback((screen: FacultyScreen) => {
    window.history.replaceState(null, "", window.location.pathname);
    setFaculty((f) => ({ screen, home: f.home + 1 }));
  }, []);

  // A colour theme for the recording (theme-cool.css), from ?theme= on the stage's URL.
  useEffect(() => {
    const theme = new URLSearchParams(window.location.search).get("theme");
    if (theme) document.documentElement.dataset.demoTheme = theme;
  }, []);

  useEffect(() => {
    window.__demoExtension = extension;
    window.__demoClassFile = { name: CLASS_FILE_NAME, text: CLASS_CSV };
    const stop = extension.listen();
    const api: DemoApi = {
      setPersona: (p) => {
        window.history.replaceState(null, "", window.location.pathname);
        setPopup(false);
        setPersona(p);
        setTab(p === "faculty" ? "collage" : "chat");
      },
      setTab,
      studentGo,
      facultyGo,
      setStaff,
      popup: setPopup,
      openImport: () => {
        setPopup(false);
        setTab("collage");
        studentGo("addChats");
      },
      caption: setCaption,
      chapter: setChapter,
      callout: setCallout,
      spot: setSpot,
      slot: setSlot,
      cursorTo: (x, y, ms) =>
        new Promise((done) => {
          setCursor({ x, y, ms, on: true });
          window.setTimeout(done, ms);
        }),
      cursorShow: (on) => setCursor((c) => ({ ...c, on })),
      press: () => setPressed((n) => n + 1),
    };
    window.__demo = api;
    // The screens keep their place on the URL; the address bar shows it.
    const poll = window.setInterval(() => setSearch(window.location.search), 200);
    return () => {
      stop();
      window.clearInterval(poll);
      delete window.__demo;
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

  const address =
    tab === "chat"
      ? chatTitle
        ? "claude.ai/chat/4f2c8e1a-63b0-4d7e-9a51-2c0d7b8e93f4"
        : `claude.ai/project/${CHAT_PROJECT_ID}`
      : persona === "faculty"
        ? `${HOST}/ck?s=${faculty.screen}&c=${COURSE_ID}${extra}`
        : student.screen === "addChats"
          ? `${HOST}/s/import`
          : student.screen === "chats"
            ? `${HOST}/ck?s=chats${student.chatId ? `&chat=${student.chatId}` : ""}`
            : `${HOST}/ck?s=progress`;

  const collageTitle =
    persona === "faculty"
      ? `${faculty.screen === "projects" ? "Projects" : faculty.screen === "teams" ? "Roster & teams" : "Progress"} · Collage`
      : student.screen === "addChats"
        ? "Add chats · Collage"
        : student.screen === "chats"
          ? "Your chats · Collage"
          : "Progress · Collage";

  const tabs: { id: Tab; title: string; icon: JSX.Element }[] =
    persona === "student"
      ? [
          { id: "chat", title: chatTitle ?? "New chat", icon: <ChatMark /> },
          { id: "collage", title: collageTitle, icon: <CollageMark /> },
        ]
      : [{ id: "collage", title: collageTitle, icon: <CollageMark /> }];

  return (
    <div className="dv-stage">
      <div className="dv-window">
        <div className="dv-tabstrip">
          <div className="dv-lights">
            <span />
            <span />
            <span />
          </div>
          {tabs.map((t) => (
            <button key={t.id} type="button" className={`dv-tab${tab === t.id ? " on" : ""}`} data-tab={t.id} onClick={() => setTab(t.id)}>
              {t.icon}
              <span className="dv-tab-title">{t.title}</span>
              <span className="dv-tab-x">×</span>
            </button>
          ))}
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
            {persona === "student" ? (
              <button
                type="button"
                className={`dv-ext${popup ? " on" : ""}`}
                data-testid="ext-icon"
                aria-label="Collage Capture"
                onClick={() => setPopup((p) => !p)}
              >
                <CollageMark size={18} />
                {waiting > 0 ? <span className="dv-ext-badge">{waiting}</span> : null}
              </button>
            ) : null}
            <span className="dv-nav">
              <Icon d="M10 3.5h4v3a1.5 1.5 0 0 0 3 0h0a1.5 1.5 0 0 1 3 0V10h-3a1.5 1.5 0 0 0 0 3h3v4.5a1.5 1.5 0 0 1-1.5 1.5H14v-3a1.5 1.5 0 0 0-3 0v3H6.5A1.5 1.5 0 0 1 5 17.5V14h3a1.5 1.5 0 0 0 0-3H5V5a1.5 1.5 0 0 1 1.5-1.5z" />
            </span>
            <span className={`dv-me ${persona}`}>{persona === "student" ? "BA" : staff === "leader" ? "SL" : "Y"}</span>
          </div>
        </div>

        <div className="dv-content">
          {persona === "student" ? (
            <>
              <div className="dv-pane" hidden={tab !== "chat"}>
                <ClaudeTab onTitle={setChatTitle} />
              </div>
              <div className="dv-pane" hidden={tab !== "collage"}>
                <StudentShell screen={student.screen} chatId={student.chatId} visit={student.visit} go={studentGo} />
              </div>
            </>
          ) : (
            <div className="dv-pane">
              <FacultyShell screen={faculty.screen} home={faculty.home} go={facultyGo} staff={staff} />
            </div>
          )}
        </div>

        {popup ? <Popup onClose={() => setPopup(false)} /> : null}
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

      <div className={`dv-slot${slot ? " on" : ""}`}>
        {slot ? (
          <div className="dv-slot-in">
            <div className="dv-kicker">{slot.label}</div>
            <h2>{slot.title}</h2>
            <ul>
              {slot.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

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
