"use client";

// Somebody else's canvas as it is now, to look at: a teammate's, one a classmate
// shared, or a student's for the course staff. It follows along and changes
// nothing. A student can copy blocks off it; staff have no canvas to copy to.

import { useEffect, useState } from "react";
import { LinkBody, TextBody } from "./BlockBody";
import { CanvasView } from "./CanvasView";
import { ChatBody } from "./ChatBody";
import { loadWorkspace } from "./data";
import { WatchedTab } from "./TabBody";
import type { Block, Workspace } from "./types";
import { useWatchedCanvas } from "./useCanvas";
import "./workspace.css";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

export function WatchedCanvas({
  projectId,
  studentId,
  name,
  onCopy,
}: {
  projectId: string;
  studentId: string;
  name: string;
  onCopy?: (block: Block) => Promise<void>;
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
  if (!load) return <p>Loading…</p>;
  if ("error" in load) return <p role="alert">{load.error}</p>;
  if (!load.row) return <p>{name} hasn’t opened a workspace yet.</p>;
  return <Watched key={load.row.id} workspaceId={load.row.id} name={name} onCopy={onCopy} />;
}

function Watched({ workspaceId, name, onCopy }: { workspaceId: string; name: string; onCopy?: (block: Block) => Promise<void> }) {
  const { blocks, error } = useWatchedCanvas(workspaceId);
  if (!blocks) return error ? <p role="alert">{error}</p> : <p>Loading…</p>;
  return (
    <CanvasView
      blocks={blocks}
      onCopy={onCopy}
      body={(b) =>
        b.kind === "link" ? (
          <LinkBody block={b} fresh={false} />
        ) : b.kind === "chat" ? (
          <ChatBody block={b} fresh={false} asker={name} />
        ) : b.kind === "tab" ? (
          <WatchedTab block={b} />
        ) : (
          <TextBody block={{ ...b, kind: b.kind }} fresh={false} />
        )
      }
    />
  );
}
