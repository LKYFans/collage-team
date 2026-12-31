"use client";

// Somebody else's canvas as it is now, to look at: a teammate's, one a classmate
// shared, or a student's for the course staff. It follows along and changes
// nothing. A student can copy blocks off it; staff have no canvas to copy to.

import { useEffect, useState, type ReactNode } from "react";
import { LinkBody, NoteBody } from "./BlockBody";
import { CanvasView } from "./CanvasView";
import { ChatBody } from "./ChatBody";
import { loadWorkspace } from "./data";
import { DocRead } from "./DocBody";
import { WatchedTab } from "./TabBody";
import type { Block, Workspace } from "./types";
import { useWatchedCanvas } from "./useCanvas";
import "./wk.css";
import "./workspace.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

export function WatchedCanvas({
  projectId,
  studentId,
  name,
  onCopy,
  chrome,
}: {
  projectId: string;
  studentId: string;
  name: string;
  onCopy?: (block: Block) => Promise<void>;
  /** The panels along the top, over the canvas. */
  chrome?: ReactNode;
}) {
  const [load, setLoad] = useState<{ row: Workspace | null } | { error: string } | null>(null);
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
  if (!load) return <Wait chrome={chrome}><p>Loading…</p></Wait>;
  if ("error" in load) return <Wait chrome={chrome}><p role="alert">{load.error}</p></Wait>;
  if (!load.row) return <Wait chrome={chrome}><p>{name} hasn’t opened a workspace yet</p></Wait>;
  return <Watched key={load.row.id} workspaceId={load.row.id} name={name} onCopy={onCopy} chrome={chrome} />;
}

function Watched({ workspaceId, name, onCopy, chrome }: { workspaceId: string; name: string; onCopy?: (block: Block) => Promise<void>; chrome?: ReactNode }) {
  const { blocks, error } = useWatchedCanvas(workspaceId);
  if (!blocks) return <Wait chrome={chrome}>{error ? <p role="alert">{error}</p> : <p>Loading…</p>}</Wait>;
  return (
    <CanvasView
      blocks={blocks}
      onCopy={onCopy}
      chrome={chrome}
      empty={`${name} has nothing on the canvas`}
      body={(b) =>
        b.kind === "link" ? (
          <LinkBody block={b} />
        ) : b.kind === "chat" ? (
          <ChatBody block={b} fresh={false} asker={name} />
        ) : b.kind === "tab" ? (
          <WatchedTab block={b} />
        ) : b.kind === "doc" ? (
          <DocRead body={b.body} title={b.title} />
        ) : (
          <NoteBody block={b} />
        )
      }
    />
  );
}

/** The stage with nothing on it yet but the panels and a word. */
function Wait({ chrome, children }: { chrome?: ReactNode; children: ReactNode }) {
  return (
    <div className="wk-stage">
      {chrome}
      <div className="wk-empty">{children}</div>
    </div>
  );
}
