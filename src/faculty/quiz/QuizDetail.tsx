"use client";

// The detail screen for a quiz: loads it, and shows either the builder or the
// quiz's page. Hand-ins trickle in over days, so it re-reads every 30 s
// rather than subscribing to anything.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Activity } from "@/checkins/types";
import { loadQuiz } from "@/quiz/data";
import type { QuizSnapshot } from "@/quiz/types";
import { singleFlight } from "@/live/singleFlight";
import { Ic } from "@/live/ui";
import type { FacultyData } from "../FacultyApp";
import { QuizBuilder } from "./QuizBuilder";
import { QuizPage } from "./QuizPage";
import "@/live/live.css";
import "@/quiz/quiz.css";

const POLL_MS = 30_000;

interface Props {
  data: FacultyData;
  activity: Activity;
  /** Just created: open the builder on its first step. */
  fresh: boolean;
  onBack: () => void;
  onChanged: () => void | Promise<void>;
  onError: (e: unknown) => void;
}

type Loaded =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "missing" }
  | { kind: "ready"; snap: QuizSnapshot };

export function QuizDetail({
  data,
  activity,
  fresh,
  onBack,
  onChanged,
  onError,
}: Props) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [building, setBuilding] = useState<0 | 1 | null>(null);
  const [justPublished, setJustPublished] = useState(false);
  const errorRef = useRef(onError);
  errorRef.current = onError;
  const failing = useRef(false);
  const open = useRef(activity.id);
  open.current = activity.id;

  const read = useCallback(async () => {
    try {
      const snap = await loadQuiz(activity.id);
      if (open.current !== activity.id) return;
      failing.current = false;
      setLoaded(snap ? { kind: "ready", snap } : { kind: "missing" });
    } catch (e) {
      if (open.current !== activity.id) return;
      setLoaded((l) => (l.kind === "ready" ? l : { kind: "failed" }));
      if (!failing.current) errorRef.current(e);
      failing.current = true;
    }
  }, [activity.id]);
  // The poll, a save and "Put in the gradebook" can overlap; one read at a time.
  const reload = useMemo(() => singleFlight(read), [read]);

  useEffect(() => {
    setLoaded({ kind: "loading" });
    void reload();
    const t = window.setInterval(() => void reload(), POLL_MS);
    return () => window.clearInterval(t);
  }, [reload]);

  const snap = loaded.kind === "ready" ? loaded.snap : null;
  const empty = snap !== null && snap.questions.length === 0;
  useEffect(() => {
    if (!data.can.author || building !== null || !snap) return;
    if (fresh || empty)
      setBuilding(fresh || activity.title === "Untitled" ? 0 : 1);
    // Only on arrival: once they've left the builder, it stays left.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap !== null]);

  const back = (
    <div className="fv-topbar">
      <button
        type="button"
        className="fv-back"
        aria-label="Back to Activities"
        onClick={onBack}
      >
        <Ic name="chevronLeft" size={16} />
      </button>
    </div>
  );

  if (loaded.kind === "loading") {
    return (
      <div className="fv-panel lq-panel">
        <div className="fv-sub">Loading…</div>
      </div>
    );
  }
  if (loaded.kind === "failed") {
    return (
      <div className="fv-panel lq-panel">
        {back}
        <p className="fv-sub">
          Couldn’t load this quiz.{" "}
          <button
            type="button"
            className="fv-btn ghost sm"
            onClick={() => void reload()}
          >
            Retry
          </button>
        </p>
      </div>
    );
  }
  if (!snap) {
    return (
      <div className="fv-panel lq-panel">
        {back}
        <p className="fv-sub">
          This database hasn’t been set up for quizzes yet (migration 0074).
        </p>
      </div>
    );
  }

  return (
    <div className="lq-fac lq-host">
      {building !== null ? (
        <QuizBuilder
          key={building}
          data={data}
          activity={activity}
          snapshot={snap}
          startStep={building}
          onLeave={() => {
            setBuilding(null);
            if (empty) onBack();
          }}
          onDone={async (published) => {
            await Promise.all([reload(), onChanged()]);
            setJustPublished(published);
            setBuilding(null);
          }}
          onError={onError}
        />
      ) : (
        <QuizPage
          data={data}
          activity={activity}
          snap={snap}
          justPublished={justPublished}
          onDismissPublished={() => setJustPublished(false)}
          onBack={onBack}
          onEdit={() => setBuilding(1)}
          onEditDetails={() => setBuilding(0)}
          reload={reload}
          onChanged={onChanged}
          onError={onError}
        />
      )}
    </div>
  );
}
