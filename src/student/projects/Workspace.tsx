"use client";

// A student's workspace on a project (0074).
//
// Nothing opens before they have accepted that what they do here is recorded
// and who reads it. Then it is their canvas, their own ledger, and the canvases
// of their teammates, and of classmates who shared one, to look at. Their canvas stays mounted behind the other
// two: a reply on its way, or a sentence half typed, is still there after.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { Enrolment } from "@/checkins/studentData";
import { singleFlight } from "@/live/singleFlight";
import { listStudentProjects } from "@/projects/data";
import type { Project } from "@/projects/types";
import { LinkBody, NoteBody, linkTitle } from "@/workspace/BlockBody";
import { ChatBody } from "@/workspace/ChatBody";
import { CanvasView, type CanvasEdit } from "@/workspace/CanvasView";
import { DocBody } from "@/workspace/DocBody";
import { ShareDialog } from "@/workspace/ShareDialog";
import { MyLedger } from "@/workspace/StudentLedger";
import { MyTab } from "@/workspace/TabBody";
import { WatchedCanvas } from "@/workspace/WatchedCanvas";
import { acceptRecording, loadSharedWithMe, loadWorkspace, watchSharedWithMe } from "@/workspace/data";
import { History, type Change, type Step } from "@/workspace/history";
import { WIcon } from "@/workspace/icons";
import type { Block, BlockKind, Classmate, Workspace as Row } from "@/workspace/types";
import { Avatar, Menu, Recorded, RecordedDialog, firstName, useToast, type MenuItem } from "@/workspace/ui";
import { useMyCanvas } from "@/workspace/useCanvas";
import { SIcon } from "../icons";
import { onTeam, useProjectTeam } from "./TeamVideo";
import "@/workspace/wk.css";
import "@/workspace/workspace.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** What a new block is called. A link is called by its site, and a chat by its first prompt once it has one. */
const TITLES: Record<Exclude<BlockKind, "link">, string> = {
  chat: "Claude",
  tab: "My Claude tab",
  doc: "Untitled doc",
  note: "Note",
  ink: "Drawing",
};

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
              <button type="button" className="wk-b" onClick={read}>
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
    <div className="wk-card wk-notice">
      <h2>Your work here is recorded</h2>
      <p>So your instructor can see how you and AI worked together.</p>
      <Recorded />
      {error ? (
        <p className="wk-err" role="alert">
          {error}
        </p>
      ) : null}
      <button type="button" className="wk-b p" disabled={busy} onClick={() => void accept()}>
        {busy ? "Opening…" : "Accept and open my workspace"}
      </button>
    </div>
  );
}

// ------------------------------------------------------------ the desk

type Showing = "canvas" | "ledger" | { mate: string };

/** The classmates outside the team whose canvas is shared with this student, followed as that changes. */
function useSharedWithMe(projectId: string, studentId: string): Classmate[] {
  const [people, setPeople] = useState<Classmate[]>([]);
  useEffect(() => {
    let alive = true;
    const read = singleFlight(() =>
      loadSharedWithMe(projectId).then(
        (got) => {
          if (alive) setPeople(got);
        },
        // The list stays as it was until the next change: the database decides what opens.
        () => undefined,
      ),
    );
    void read();
    const stop = watchSharedWithMe(studentId, () => void read());
    return () => {
      alive = false;
      stop();
    };
  }, [projectId, studentId]);
  return people;
}

/** How many faces fit beside Share before the rest are a number. */
const FACES = 4;

function Desk({ row, enrolment, back }: { row: Row; enrolment: Enrolment; back: React.ReactNode }) {
  const [showing, setShowing] = useState<Showing>("canvas");
  const mine = useMyCanvas(row.id);
  const { add, copy, edit, remove, restore, draw, report, flush } = mine;
  const [sharing, setSharing] = useState(false);
  const [recorded, setRecorded] = useState(false);
  const [switching, setSwitching] = useState<HTMLElement | null>(null);
  const [bring, setBring] = useState<Block | null>(null);
  const { toast, say, clear } = useToast();

  const blocks = mine.blocks;
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;

  // ------------------------------------------------- undo and redo
  const [history] = useState(() => new History());
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const apply = useCallback(
    async (steps: Step[]) => {
      for (const step of steps) {
        if (step.do === "patch") edit(step.id, step.to, 0);
        else if (step.do === "remove") await remove(step.id);
        else await restore(step.id);
      }
    },
    [edit, remove, restore],
  );
  // One at a time: a block put back has to be back before the next step moves it.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const run = useCallback(
    (steps: Step[] | null) => {
      redraw();
      // An Undo offered for an earlier change would now take back this one.
      clear();
      if (steps) queue.current = queue.current.then(() => apply(steps)).catch(() => undefined);
    },
    [apply, clear],
  );
  const undo = useCallback(() => run(history.undo()), [history, run]);
  const redo = useCallback(() => run(history.redo()), [history, run]);
  /** A change now on the history, which ends any Undo offered for the one before it. */
  const did = useCallback(
    (change: Change) => {
      clear();
      history.push(change);
      redraw();
    },
    [history, clear],
  );

  const { canUndo, canRedo } = history;
  const canvas = useMemo<CanvasEdit>(() => {
    const made_ = (id: string) => did({ undo: [{ do: "remove", id }], redo: [{ do: "restore", id }] });
    return {
      add: async (kind, box, z, url) => {
        const made = await add({ kind, title: kind === "link" ? linkTitle(url ?? "") || "Link" : TITLES[kind], ...box, z });
        if (!made) return null;
        if (url) edit(made.id, { body: url }, 0);
        made_(made.id);
        return made;
      },
      change: (id, patch, wait) => {
        const was = blocksRef.current?.find((b) => b.id === id);
        const { x, y, w, h } = patch;
        if (was && [x, y, w, h].some((n) => n !== undefined)) {
          const to = Object.fromEntries(Object.entries({ x, y, w, h }).filter(([, n]) => n !== undefined)) as Step extends { to: infer T } ? T : never;
          const from = Object.fromEntries(Object.keys(to).map((k) => [k, was[k as "x"]]));
          did({ undo: [{ do: "patch", id, to: from }], redo: [{ do: "patch", id, to }] });
        }
        edit(id, patch, wait);
      },
      remove: (block) =>
        void remove(block.id).then((gone) => {
          if (!gone) return;
          did({ undo: [{ do: "restore", id: block.id }], redo: [{ do: "remove", id: block.id }] });
          say({ text: `${block.title} removed`, action: { label: "Undo", run: undo } });
        }),
      opened: (id, open) => report(open ? "block_opened" : "block_closed", id),
      draw: (box, path) => void draw(box, path).then((drawn) => drawn && made_(drawn.id)),
      tidy: (to) => {
        const all = blocksRef.current ?? [];
        const moved = to.filter((t) => all.some((b) => b.id === t.id && (b.x !== t.x || b.y !== t.y)));
        if (!moved.length) return;
        did({
          undo: moved.map((t) => {
            const was = all.find((b) => b.id === t.id)!;
            return { do: "patch", id: t.id, to: { x: was.x, y: was.y } };
          }),
          redo: moved.map((t) => ({ do: "patch", id: t.id, to: { x: t.x, y: t.y } })),
        });
        for (const t of moved) edit(t.id, { x: t.x, y: t.y }, 0);
        say({ text: "Canvas tidied", action: { label: "Undo", run: undo } });
      },
      undo,
      redo,
      canUndo,
      canRedo,
    };
  }, [add, edit, remove, draw, report, did, undo, redo, say, canUndo, canRedo]);

  // ----------------------------------------------------- whose canvas
  const team = useProjectTeam(row.project_id, true);
  const myTeam = team.kind === "ready" && team.teamId ? onTeam(enrolment, team.teamId) : null;
  const mates = (myTeam?.members ?? []).filter((m) => m.id !== enrolment.student.id);
  const shared = useSharedWithMe(row.project_id, row.student_id).filter((c) => !mates.some((m) => m.id === c.id));
  const others: Classmate[] = [...mates.map((m) => ({ id: m.id, name: m.name })), ...shared];
  const mateId = typeof showing === "object" ? showing.mate : null;
  const mate = others.find((m) => m.id === mateId) ?? null;
  const onCanvas = showing === "canvas" || (mateId !== null && !mate);

  const copyBlock = useCallback(
    (block: Block) =>
      copy(block.id).then(
        (made) =>
          say({
            text: `“${made.title}” is now on your canvas`,
            action: {
              label: "Go to my workspace",
              run: () => {
                setBring(made);
                setShowing("canvas");
              },
            },
          }),
        (e: unknown) => say(messageOf(e)),
      ),
    [copy, say],
  );

  const me = enrolment.student.name;
  const face = (c: Classmate): MenuItem<string> => ({ value: c.id, label: c.name, before: <Avatar name={c.name} /> });
  const chrome = (
    <>
      <div className="wk-board">
        {mate ? (
          <button type="button" className="wk-ib" aria-label="Back to my workspace" data-tip="Back to my workspace" data-at="below" onClick={() => setShowing("canvas")}>
            <WIcon name="ArrowBack" />
          </button>
        ) : null}
        <button
          type="button"
          className="wk-switch"
          aria-haspopup="menu"
          aria-expanded={switching !== null}
          aria-label={`${mate ? `${firstName(mate.name)}’s workspace` : "My workspace"}. Change workspace`}
          onClick={(e) => setSwitching(switching ? null : e.currentTarget)}
        >
          <Avatar name={mate ? mate.name : me} />
          <span>{mate ? `${firstName(mate.name)}’s workspace` : "My workspace"}</span>
          <WIcon name="ExpandMore" />
        </button>
        <i />
        {mate ? (
          <strong className="wk-chip">View only</strong>
        ) : (
          <button type="button" className="wk-b mini" onClick={() => setRecorded(true)}>
            <WIcon name="Visibility" /> <span className="wk-word">Recorded</span>
          </button>
        )}
      </div>
      <div className="wk-who">
        {others.slice(0, FACES).map((m) => (
          <button
            key={m.id}
            type="button"
            className="wk-face"
            aria-label={`Open ${m.name}’s workspace`}
            aria-pressed={mate?.id === m.id}
            data-tip={m.name}
            data-at="below"
            onClick={() => setShowing({ mate: m.id })}
          >
            <Avatar name={m.name} />
          </button>
        ))}
        {others.length > FACES ? (
          <button type="button" className="wk-face more" aria-label={`${others.length - FACES} more workspaces`} onClick={(e) => setSwitching(e.currentTarget)}>
            +{others.length - FACES}
          </button>
        ) : null}
        {mate ? null : (
          <button type="button" className="wk-b p" onClick={() => setSharing(true)}>
            <WIcon name="PersonAdd" /> <span className="wk-word">Share</span>
          </button>
        )}
      </div>
    </>
  );

  return (
    <section className="sv-screen wk wk-screen">
      <div className="wk-top">
        {back}
        <div className="wk-pills" role="group" aria-label="Show">
          <button type="button" aria-pressed={showing !== "ledger"} onClick={() => setShowing("canvas")}>
            Workspace
          </button>
          <button type="button" aria-pressed={showing === "ledger"} onClick={() => setShowing("ledger")}>
            My ledger
          </button>
        </div>
      </div>
      {mine.unsaved ? (
        <div className="wk-tell" role="alert">
          Not saved yet. Trying again…
        </div>
      ) : mine.error ? (
        <div className="wk-tell" role="alert">
          {mine.error}
        </div>
      ) : null}

      <div className="wk-pane" hidden={!onCanvas}>
        {blocks ? (
          <CanvasView
            blocks={blocks}
            edit={canvas}
            bring={bring}
            chrome={onCanvas ? chrome : null}
            empty="Start with Claude, a doc or a link"
            body={(b, { fresh, full }) =>
              b.kind === "link" ? (
                <LinkBody block={b} onOpen={() => report("link_opened", b.id)} />
              ) : b.kind === "chat" ? (
                <ChatBody
                  block={b}
                  fresh={fresh}
                  asker="You"
                  session={mine.session}
                  onFirst={(prompt) => {
                    if (b.title === TITLES.chat) edit(b.id, { title: `Claude: ${prompt.split(/\s+/).slice(0, 3).join(" ")}`.slice(0, 120) }, 0);
                  }}
                />
              ) : b.kind === "tab" ? (
                <MyTab block={b} session={mine.session} />
              ) : b.kind === "doc" ? (
                <DocBody
                  block={b}
                  fresh={fresh}
                  full={full}
                  workspaceId={row.id}
                  onText={(body) => edit(b.id, { body }, TYPING_MS)}
                  onTitle={(title) => edit(b.id, { title }, 0)}
                />
              ) : (
                <NoteBody block={b} fresh={fresh} onText={(body) => edit(b.id, { body }, TYPING_MS)} />
              )
            }
          />
        ) : mine.error ? null : (
          <p>Loading…</p>
        )}
      </div>
      {showing === "ledger" ? (
        <div className="wk-pane scrolls">
          <MyLedger projectId={row.project_id} studentId={row.student_id} name={me} before={flush} />
        </div>
      ) : null}
      {mate ? (
        <div className="wk-pane">
          <WatchedCanvas key={mate.id} projectId={row.project_id} studentId={mate.id} name={firstName(mate.name)} onCopy={copyBlock} chrome={chrome} />
        </div>
      ) : null}

      {switching ? (
        <Menu
          anchor={switching}
          label="Workspaces"
          wide
          picked={mate?.id ?? "me"}
          items={[
            { value: "me", label: "My workspace", before: <Avatar name={me} /> },
            ...(mates.length ? [null, myTeam?.name ?? "My team", ...mates.map(face)] : []),
            ...(shared.length ? [null, "Shared with me", ...shared.map(face)] : []),
          ]}
          onPick={(id) => setShowing(id === "me" ? "canvas" : { mate: id })}
          onClose={() => setSwitching(null)}
        />
      ) : null}
      {sharing ? (
        <ShareDialog
          workspaceId={row.id}
          session={mine.session}
          team={myTeam ? { name: myTeam.name, members: mates } : null}
          onClose={() => setSharing(false)}
        />
      ) : null}
      {recorded ? <RecordedDialog onClose={() => setRecorded(false)} /> : null}
      {toast}
    </section>
  );
}
