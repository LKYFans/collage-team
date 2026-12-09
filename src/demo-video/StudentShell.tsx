"use client";

// The student app's frame (StudentApp's sidebar, by its own classes) around
// the real Progress, Chats and Add chats screens, on the demo store.

import { useMemo } from "react";
import { SIcon } from "@/student/icons";
import { createOfflineAssistant } from "@/student/trace/assistant";
import { TraceChats } from "@/student/trace/TraceChats";
import { TraceImport } from "@/student/trace/TraceImport";
import { TraceProgress } from "@/student/trace/TraceProgress";
import { STUDENT_EMAIL, STUDENT_ID, TEAMS } from "./course";
import { studentLink } from "./extensionStandIn";
import { studentCapture, studentData } from "./traceStore";
import "@/student/student.css";

export type StudentScreen = "progress" | "chats" | "addChats";

export function StudentShell({
  screen,
  chatId,
  visit,
  go,
}: {
  screen: StudentScreen;
  chatId: string | null;
  /** Bumped to open a screen afresh (as the real app does on a new visit). */
  visit: number;
  go: (screen: StudentScreen, chatId?: string | null) => void;
}) {
  const assistant = useMemo(() => createOfflineAssistant(), []);
  const team = TEAMS[0];

  return (
    <div className="sv dv-sv">
      <aside className="sv-sidebar">
        <div className="sv-title">Digital Innovation: Strategy in the Age of AI</div>
        <div className="sv-meta">
          <span>MG486</span>
          <span>· Winter Term 2027</span>
        </div>
        <div className="sv-teamchip">
          <span className="sv-avatar" style={{ width: 28, height: 28, fontSize: 11 }}>
            TA
          </span>
          <span className="sv-ellip" style={{ minWidth: 0, fontSize: "var(--text-xs)", fontWeight: 600 }}>
            {team.name}
          </span>
        </div>
        <nav className="sv-nav">
          <button type="button" className="sv-navbtn">
            <SIcon name="assignment" size={18} />
            <span className="lbl">Assignments</span>
          </button>
          <button type="button" className="sv-navbtn">
            <SIcon name="groups" size={18} />
            <span className="lbl">Team files</span>
          </button>
          <button type="button" className="sv-navbtn">
            <SIcon name="trophy" size={18} />
            <span className="lbl">Projects</span>
          </button>
          <button type="button" className="sv-navbtn on" onClick={() => go("progress")}>
            <SIcon name="progress" size={18} />
            <span className="lbl">Progress</span>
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
          {screen === "progress" ? (
            <TraceProgress data={studentData} assistant={assistant} onOpenChat={(id) => go("chats", id)} onAddChats={() => go("addChats")} />
          ) : null}
          {screen === "chats" ? (
            <TraceChats
              data={studentData}
              chatId={chatId}
              onPick={(id) => go("chats", id)}
              onBack={() => go("progress")}
              onAddChats={() => go("addChats")}
            />
          ) : null}
          {screen === "addChats" ? (
            <TraceImport capture={studentCapture} link={studentLink} studentId={STUDENT_ID} onOpenChats={() => go("chats", null)} onBack={() => go("progress")} />
          ) : null}
        </div>
      </main>
    </div>
  );
}
