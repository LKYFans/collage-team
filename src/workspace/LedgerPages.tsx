"use client";

// The two pages a row of the ledger opens: one prompt with the reply it got and
// what the student did next, and the pictures kept of one shared tab.

import { useEffect, useState, type ReactNode } from "react";
import { WIcon } from "./icons";
import { loadShareShots, type Seen } from "./ledgerData";
import { clock, said, sayAct, sayWhen, type ViewRow } from "./ledgerView";

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** "Prompt 2 of 9", with the way to the ones either side. */
export function Turner({
  what,
  place,
  onPrevious,
  onNext,
}: {
  what: string;
  place: { at: number; of: number } | null;
  onPrevious?: () => void;
  onNext?: () => void;
}) {
  if (!place) return null;
  return (
    <>
      <span className="end lg-cnt">
        {what} {place.at} of {place.of}
      </span>
      <button type="button" className="wk-b" disabled={!onPrevious} onClick={onPrevious}>
        Previous
      </button>
      <button type="button" className="wk-b" disabled={!onNext} onClick={onNext}>
        Next
      </button>
    </>
  );
}

function Head({ name, line, back = "Back to ledger", onBack, children }: { name: string; line: string; back?: string; onBack: () => void; children?: ReactNode }) {
  return (
    <div className="wk-hd">
      <button type="button" className="wk-b" autoFocus onClick={onBack}>
        <WIcon name="ArrowBack" />
        {back}
      </button>
      <div className="wk-ti">
        <h2>{name}</h2>
        <p>{line}</p>
      </div>
      {children}
    </div>
  );
}

export function PromptPage({
  row,
  name,
  next,
  place,
  onPrevious,
  onNext,
  onBack,
}: {
  row: Extract<ViewRow, { k: "prompt" | "reply" }>;
  /** Whose prompt it is. */
  name: string;
  /** What they did next that day. */
  next: ViewRow[];
  place: { at: number; of: number } | null;
  onPrevious?: () => void;
  onNext?: () => void;
  onBack: () => void;
}) {
  return (
    <div className="lg-page one">
      <Head name={name} line={`${sayWhen(row.at)}, in ${row.item}`} onBack={onBack}>
        <Turner what="Prompt" place={place} onPrevious={onPrevious} onNext={onNext} />
      </Head>
      <div>
        <section>
          <h3>Prompt</h3>
          <p className="say">{row.k === "prompt" ? row.prompt : "The prompt isn’t in this ledger."}</p>
        </section>
        <section>
          <h3>Claude’s reply</h3>
          <p className="say">{row.reply ?? "No reply yet."}</p>
        </section>
        <section>
          <h3>What happened next</h3>
          {next.length ? (
            <ul className="lg-nx">
              {next.map((x) => (
                <li key={x.id}>
                  <span>{clock(x.at)}</span>
                  <b>{sayAct(x)}</b>
                  <span>{said(x).replace(/\s+/g, " ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="say">Nothing else that day.</p>
          )}
        </section>
      </div>
    </div>
  );
}

export function PicturesPage({ row, name, onBack }: { row: Extract<ViewRow, { k: "tab" }>; name: string; onBack: () => void }) {
  const [shots, setShots] = useState<Seen[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadShareShots(row.share).then(
      (got) => alive && setShots(got),
      (e: unknown) => alive && setError(messageOf(e)),
    );
    return () => {
      alive = false;
    };
  }, [row.share]);
  return (
    <div className="lg-page one pics">
      <Head name={name} line={`${sayWhen(row.at)}. Shared a Claude tab, ${said(row)}.`} onBack={onBack} />
      <p className="wk-tell">
        <WIcon name="ScreenShare" />
        A picture is kept each time the tab changes. Prompts here can’t be searched or counted.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {!shots ? (
        error ? null : <p>Loading…</p>
      ) : shots.length ? (
        <div className="lg-shots">
          {shots.map((s, i) => (
            <figure key={s.id}>
              {s.url ? (
                <a href={s.url} target="_blank" rel="noreferrer" aria-label={`Open picture ${i + 1} full size`}>
                  <img src={s.url} width={s.width} height={s.height} loading="lazy" alt={`Picture ${i + 1} of the shared Claude tab`} />
                </a>
              ) : (
                <div>This picture can’t be shown</div>
              )}
              <figcaption>{clock(s.taken_at)}</figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <p>No pictures were kept.</p>
      )}
    </div>
  );
}
