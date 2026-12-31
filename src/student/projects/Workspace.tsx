"use client";

// A student's workspace on a project (0074).
//
// Nothing opens before they have accepted that what they do here is recorded
// and who reads it. Then it is their canvas, their own ledger, and their
// teammates' canvases to look at. Their canvas stays mounted behind the other
// two: a reply on its way, or a sentence half typed, is still there after.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Enrolment } from "@/checkins/studentData";
import { listStudentProjects } from "@/projects/data";
import type { Project } from "@/projects/types";
import { LinkBody, TextBody } from "@/workspace/BlockBody";
import { ChatBody } from "@/workspace/ChatBody";
import { CanvasView, nextTitle, type CanvasEdit } from "@/workspace/CanvasView";
import { StudentLedger } from "@/workspace/StudentLedger";
import { acceptRecording, loadWorkspace } from "@/workspace/data";
import type { Block, Workspace as Row } from "@/workspace/types";
import { useMyCanvas, useWatchedCanvas } from "@/workspace/useCanvas";
import { ConfirmDialog } from "../ConfirmDialog";
import { SIcon } from "../icons";
import { onTeam, useProjectTeam } from "./TeamVideo";
import "@/workspace/workspace.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** How soon typing is saved. Its row in the ledger is the database's business (0074). */
const TYPING_MS = 1000;

type Load = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; project: Project; row: Row | null };

export function Workspace({
  enrolment,
  projectId,
  onBack,
}: {
  enrolment: Enrolment;
  projectId: string;
  onBack: () => void;
}) {
  const studentId = enrolment.student.id;
  const courseId = enrolment.course.id;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const read = useCallback(() => {
    let alive = true;
    setLoad({ kind: "loading" });
    Promise.all([listStudentProjects(courseId), loadWorkspace(projectId, studentId)]).then(
      ([projects, row]) => {
        if (!alive) return;
        const project = projects.find((p) => p.project.id === projectId)?.project;
        setLoad(project ? { kind: "ready", project, row } : { kind: "failed", message: "That project isn’t available." });
      },
      (e: unknown) => alive && setLoad({ kind: "failed", message: messageOf(e) }),
    );
    return () => {
      alive = false;
    };
  }, [courseId, projectId, studentId]);
  useEffect(read, [read]);

  const back = (label: string) => (
    <button type="button" className="sv-btn link" onClick={onBack} style={{ gap: 4 }}>
      <SIcon name="chevronLeft" size={15} />
      {label}
    </button>
  );

  if (load.kind !== "ready") {
    return (
      <section className="sv-screen wk">
        <div className="wk-top">{back("Project")}</div>
        {load.kind === "loading" ? (
          <p>Loading…</p>
        ) : (
          <>
            <p role="alert">{load.message}</p>
            <div>
              <button type="button" className="wk-btn" onClick={read}>
                Try again
              </button>
            </div>
          </>
        )}
      </section>
    );
  }
  const { project, row } = load;
  if (!row) {
    return (
      <section className="sv-screen wk">
        <div className="wk-top">{back(project.title)}</div>
        <Notice projectId={projectId} onAccepted={(r) => setLoad({ kind: "ready", project, row: r })} />
      </section>
    );
  }
  return <Desk row={row} enrolment={enrolment} back={back(project.title)} />;
}

// ----------------------------------------------------------- the notice

function Notice({ projectId, onAccepted }: { projectId: string; onAccepted: (row: Row) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      onAccepted(await acceptRecording(projectId, crypto.randomUUID()));
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <div className="wk-notice">
      <h2>What you do in this workspace is recorded</h2>
      <h3>What is recorded</h3>
      <ul>
        <li>Every prompt you send Claude, and every reply</li>
        <li>Each block you add, move, rename, write in or remove, and each link you open</li>
        <li>What each doc and note said along the way, as you write it</li>
        <li>When you did it</li>
      </ul>
      <h3>Who can see it</h3>
      <ul>
        <li>The course staff: your canvas, your chats and this record, which they can replay</li>
        <li>Your teammates: your canvas and your chats</li>
        <li>You: your own record, under My ledger</li>
        <li>Anthropic, which runs Claude: what you write in a Claude chat</li>
      </ul>
      <h3>How long it is kept</h3>
      <ul>
        <li>Until the whole course is deleted, even if this project is deleted or you leave the class</li>
      </ul>
      {error ? <p role="alert">{error}</p> : null}
      <button type="button" className="wk-btn primary" disabled={busy} onClick={() => void accept()}>
        {busy ? "Opening…" : "Accept and open my workspace"}
      </button>
    </div>
  );
}

// ------------------------------------------------------------ the desk

type Showing = "canvas" | "ledger" | { mate: string };

function Desk({ row, enrolment, back }: { row: Row; enrolment: Enrolment; back: React.ReactNode }) {
  const [showing, setShowing] = useState<Showing>("canvas");
  const mine = useMyCanvas(row.id);
  const { add, edit, remove, report, flush } = mine;
  const [removing, setRemoving] = useState<Block | null>(null);
  /** The session being replayed, under My ledger. */
  const [session, setSession] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const blocks = mine.blocks;
  const canvas = useMemo<CanvasEdit>(
    () => ({
      add: (kind, box, z) => add({ kind, title: nextTitle(kind, blocks ?? []), ...box, z }),
      change: edit,
      remove: setRemoving,
      opened: (id, open) => report(open ? "block_opened" : "block_closed", id),
    }),
    [add, edit, report, blocks],
  );

  const team = useProjectTeam(row.project_id, true);
  const mates =
    team.kind === "ready" && team.teamId
      ? (onTeam(enrolment, team.teamId)?.members ?? []).filter((m) => m.id !== enrolment.student.id)
      : [];
  const mateId = typeof showing === "object" ? showing.mate : null;
  const mate = mates.find((m) => m.id === mateId) ?? null;
  const onCanvas = showing === "canvas" || (mateId !== null && !mate);

  return (
    <section className="sv-screen wk">
      <div className="wk-top">
        {back}
        <h1>Workspace</h1>
        <div className="wk-tabs" role="group" aria-label="Show">
          <button type="button" aria-pressed={showing !== "ledger"} onClick={() => setShowing("canvas")}>
            Canvas
          </button>
          <button type="button" aria-pressed={showing === "ledger"} onClick={() => setShowing("ledger")}>
            My ledger
          </button>
        </div>
      </div>
      {mine.unsaved ? (
        <div className="wk-alert" role="alert">
          Not saved yet. Trying again…
        </div>
      ) : mine.error ? (
        <div className="wk-alert" role="alert">
          {mine.error}
        </div>
      ) : null}

      <div className="wk-pane" hidden={!onCanvas}>
        {blocks ? (
          <CanvasView
            blocks={blocks}
            edit={canvas}
            body={(b, fresh) =>
              b.kind === "link" ? (
                <LinkBody
                  block={b}
                  fresh={fresh}
                  onLink={(url) => edit(b.id, { body: url }, 0)}
                  onOpen={() => report("link_opened", b.id)}
                />
              ) : b.kind === "chat" ? (
                <ChatBody block={b} fresh={fresh} asker="You" session={mine.session} />
              ) : (
                <TextBody
                  block={{ ...b, kind: b.kind }}
                  fresh={fresh}
                  onText={(body) => edit(b.id, { body }, TYPING_MS)}
                />
              )
            }
          />
        ) : mine.error ? null : (
          <p>Loading…</p>
        )}
      </div>
      {showing === "ledger" ? (
        <div className="wk-pane">
          <StudentLedger
            projectId={row.project_id}
            studentId={row.student_id}
            title="My ledger"
            asker="You"
            button="wk-btn"
            before={flush}
            session={session}
            onSession={setSession}
          />
        </div>
      ) : null}
      {mate ? (
        <div className="wk-pane">
          <TheirCanvas key={mate.id} projectId={row.project_id} studentId={mate.id} name={firstName(mate.name)} />
        </div>
      ) : null}

      {showing !== "ledger" && mates.length ? (
        <div className="wk-mates" role="group" aria-label="Whose canvas">
          <button type="button" aria-pressed={onCanvas} onClick={() => setShowing("canvas")}>
            My canvas
          </button>
          {mates.map((m) => (
            <button key={m.id} type="button" aria-pressed={mate?.id === m.id} onClick={() => setShowing({ mate: m.id })}>
              {firstName(m.name)}
            </button>
          ))}
        </div>
      ) : null}

      {removing ? (
        <ConfirmDialog
          title={`Remove ${removing.title}?`}
          body="It comes off your canvas for good. What you did with it stays in your ledger."
          confirmLabel="Remove"
          busy={busy}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            setBusy(true);
            void remove(removing.id).finally(() => {
              setBusy(false);
              setRemoving(null);
            });
          }}
        />
      ) : null}
    </section>
  );
}

// ----------------------------------------------------- a teammate's canvas

function TheirCanvas({ projectId, studentId, name }: { projectId: string; studentId: string; name: string }) {
  const [load, setLoad] = useState<{ row: Row | null } | { error: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () =>
      loadWorkspace(projectId, studentId).then(
        (row) => alive && setLoad({ row }),
        (e: unknown) => alive && setLoad({ error: messageOf(e) }),
      );
    void read();
    // They may open it while this waits.
    window.addEventListener("focus", read);
    return () => {
      alive = false;
      window.removeEventListener("focus", read);
    };
  }, [projectId, studentId]);
  if (!load) return <p>Loading…</p>;
  if ("error" in load) return <p role="alert">{load.error}</p>;
  if (!load.row) return <p>{name} hasn’t opened a workspace yet.</p>;
  return <Watched key={load.row.id} workspaceId={load.row.id} name={name} />;
}

function Watched({ workspaceId, name }: { workspaceId: string; name: string }) {
  const { blocks, error } = useWatchedCanvas(workspaceId);
  if (!blocks) return error ? <p role="alert">{error}</p> : <p>Loading…</p>;
  return (
    <CanvasView
      blocks={blocks}
      body={(b) =>
        b.kind === "link" ? (
          <LinkBody block={b} fresh={false} />
        ) : b.kind === "chat" ? (
          <ChatBody block={b} fresh={false} asker={name} />
        ) : (
          <TextBody block={{ ...b, kind: b.kind }} fresh={false} />
        )
      }
    />
  );
}
