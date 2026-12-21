"use client";

// The assistant: describe a change to the teams, paste a class list, or attach
// a class spreadsheet and describe the teams you want — and it drafts it. Nothing is written until the instructor presses the button on the
// draft — see src/assistant/types.ts for why the server cannot write at all.
//
// On a team evaluation's builder it also fills in the form — from a rubric
// pasted or a Google Doc linked, or one setting at a time. That draft goes
// straight into the form (see TeamEvalCard for why), and the builder's own
// Save is still the only thing that writes.
//
// On a project's rubric — its Rubric page, or the project editor — it changes
// the rubric the same way: a category written, reworded or removed, or the
// whole rubric laid out from a document.
//
// On an activity's rubric it drafts changes to the criteria and questions.
// Those wait on their card for Apply, which writes through the rubric
// screen's own edits (see CriteriaCard).
//
// Kept mounted while closed, so the conversation survives a trip to another
// screen and back. A course switch starts a new one (FacultyApp keys this on
// the course), because every ref in the old one points at the other class.

import { useEffect, useRef, useState } from "react";
import { decodeRosterFile, isSupportedRosterFile, parseRoster } from "@/checkins/rosterImport";
import { MAX_MESSAGE } from "@/assistant/request";
import type { AttachmentSummary, FormKind, Proposal } from "@/assistant/types";
import type { FacultyData } from "../FacultyApp";
import { FIcon } from "../icons";
import { askAssistant } from "./client";
import { FileImportCard, ImportCard } from "./ImportCard";
import { FormTeamsCard } from "./FormTeamsCard";
import { parseTable, summarize, type Table } from "./table";
import { emailsNotIn, rowsToCsv } from "./importRows";
import { SeatingCard } from "./SeatingCard";
import { SectionsCard } from "./SectionsCard";
import { buildSnapshot } from "./snapshot";
import { contextOf, fillThrough, isFill, undoThrough, useFormBridge, useOpenForm, type FillDraft } from "./formBridge";
import { TeamEvalCard } from "./TeamEvalCard";
import { CriteriaCard } from "./CriteriaCard";
import { historyFor, type DraftStatus, type Entry } from "./thread";
import "./assistant.css";

/** What the importer's preview says the rows came from. */
export const IMPORT_SOURCE = "the assistant's reading of your list";

/**
 * When the panel is a sheet over the screen rather than docked beside it.
 * Mirrors the breakpoint in assistant.css: as a sheet it would cover the
 * importer it just opened, so FacultyApp closes it on a hand-off.
 */
export const SHEET_QUERY = "(max-width: 1279px)";

interface AssistantPanelProps {
  data: FacultyData;
  hidden: boolean;
  onClose: () => void;
  /** A draft was applied; the class needs re-reading. */
  onChanged: () => void;
  /** Hand a class list to the Teams screen's importer. */
  onImport: (text: string, source: string) => void;
}

/** On a builder: what she is told it can do there, examples to start from, and what else is sent. */
const ON_FORM: Record<FormKind, { intro: string; tries: string[]; placeholder: string; sent: string }> = {
  teameval: {
    intro: "Paste a rubric or a Google Doc link, or ask for a change.",
    tries: ["Fill this in from my Google Doc: ", "Set the late penalty to 2 points", "Turn off anonymity"],
    placeholder: "e.g. Fill this in from a Google Doc link — or set the late penalty to 2 points",
    sent: " A Google Doc must be viewable by anyone with the link.",
  },
  rubric: {
    intro: "Ask for a change to this rubric, or paste one or a Google Doc link.",
    tries: ["Add a category for teamwork", "Make the top scores stricter", "Fill this in from my Google Doc: "],
    placeholder: "e.g. Add a category for teamwork — or make Design stricter",
    sent: " A Google Doc must be viewable by anyone with the link.",
  },
  criteria: {
    intro:
      "Ask for a change to this rubric: reword or re-point a criterion, add criteria or questions, or change what a question is out of.",
    tries: [
      "Add a criterion to every question: blank answer, 0 points",
      "Make question 2 out of 5",
      "Reword the criteria so each says what earns the points",
    ],
    placeholder: "e.g. Make question 2 out of 5 — or add a criterion for a blank answer",
    sent: " So are this rubric's questions and criteria.",
  },
};

function tries(data: FacultyData): string[] {
  const someone = data.roster[0]?.name.split(" ")[0];
  const somewhere = data.teams[1]?.name ?? data.teams[0]?.name;
  return [
    "Who isn't on a team yet?",
    someone && somewhere ? `Move ${someone} to ${somewhere}` : "Move a student to another team",
    "Make new teams of 4 so nobody is with a current teammate",
  ];
}

/**
 * What a class-list draft hands the Teams importer: the rows rewritten as the
 * file it expects, or an attached file itself, untouched, so the importer reads
 * it exactly as a drop would. Null for any other draft.
 */
function listFor(proposal: Proposal, table: Table | undefined): { text: string; source: string } | null {
  if (proposal.kind === "import") return { text: rowsToCsv(proposal.rows), source: IMPORT_SOURCE };
  if (proposal.kind === "import-file" && table) return { text: table.text, source: table.name };
  return null;
}

/** The same ceiling the Teams importer puts on a class list — see TeamsScreen. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** On a touch screen Return is the only way to start a new line, so it must not send. */
const touch = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

export function AssistantPanel(props: AssistantPanelProps): JSX.Element {
  const { data, hidden } = props;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** A class spreadsheet: read here, summarised for the model, its rows never sent. */
  const [attached, setAttached] = useState<{ table: Table; summary: AttachmentSummary } | null>(null);
  const nextId = useRef(1);
  const inFlight = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const file = useRef<HTMLInputElement | null>(null);
  /** Read when an answer lands, which may be after she has moved on. */
  const hiddenNow = useRef(hidden);
  hiddenNow.current = hidden;
  /** The builder on screen, when one is: a team evaluation, a project rubric or an activity rubric. */
  const bridge = useFormBridge();
  const openForm = useOpenForm(bridge);

  useEffect(() => () => inFlight.current?.abort(), []);
  useEffect(() => {
    if (!hidden) box.current?.focus();
  }, [hidden]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries, busy]);

  const setStatus = (
    id: number,
    status: DraftStatus,
    outcome?: string,
    written: Pick<Entry, "record" | "sectionsRecord" | "criteriaRecord"> = {},
  ) => setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, status, outcome, ...written } : e)));

  function handOff(entry: Entry) {
    const list = entry.proposal && listFor(entry.proposal, entry.table);
    if (!list) return;
    props.onImport(list.text, list.source);
    setStatus(entry.id, "handed-off");
  }

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    if (text.length > MAX_MESSAGE) {
      setNote("That is too long to send. For a whole term's roster, use Add students on Roster and teams.");
      return;
    }
    const { snapshot, refs } = buildSnapshot({
      course: data.course,
      roster: data.roster,
      teams: data.teams,
      sections: data.sections ?? null,
    });
    const history = historyFor(entries);
    const file = attached;
    const asked = bridge?.get() ?? null;
    const shown = asked ? contextOf(asked, new Date()) : null;
    const form = shown?.form;
    setEntries((prev) => [...prev, { id: nextId.current++, role: "user", text, fileName: file?.table.name }]);
    setDraft("");
    setNote(null);
    setBusy(true);
    const controller = new AbortController();
    inFlight.current = controller;
    const id = nextId.current++;
    try {
      const reply = await askAssistant(
        {
          courseId: data.course.id,
          message: text,
          history,
          snapshot,
          ...(file ? { attachment: file.summary } : {}),
          ...(form ? { form } : {}),
        },
        controller.signal,
      );
      // Addresses she wrote, plus the ones already on the roster: anything else
      // in a class list is the model's own spelling of somebody's login.
      const known = [text, ...entries.filter((e) => e.role === "user").map((e) => e.text)].concat(
        data.roster.flatMap((s) => (s.email ? [s.email] : [])),
      );
      // One entry per draft, each with its own card and button, all drawn
      // against the refs and the file of this one request. What the model said
      // goes on the first, where it reads as the introduction to them all.
      //
      // New teams that came with a class list are for the class the list
      // makes, so the form draft knows who the list names and waits for them.
      const list = reply.kind === "proposal" ? reply.proposals.map((p) => listFor(p, file?.table)).find(Boolean) : null;
      const waitsFor = list ? parseRoster(list.text).students : undefined;
      const drafted: Entry[] =
        reply.kind === "proposal"
          ? reply.proposals.map((proposal, i) => ({
              id: i ? nextId.current++ : id,
              role: "assistant",
              text: i ? "" : reply.text,
              proposal,
              refs,
              status: "open",
              unseen: proposal.kind === "import" ? emailsNotIn(proposal.rows, known) : [],
              table: file?.table,
              ...(proposal.kind === "form" && waitsFor ? { waitsFor } : {}),
              ...(proposal.kind === "criteria" && shown?.criteria ? { criteria: shown.criteria } : {}),
            }))
          : [{ id, role: "assistant", text: reply.text }];
      // Into the form at once — but only the form she asked about, and only
      // while she is looking: closed, she may have changed her mind.
      const sameForm = asked !== null && bridge?.get()?.id === asked.id;
      const added = drafted.map((e) => (isFill(e.proposal) && sameForm && !hiddenNow.current ? filled(e, e.proposal) : e));
      setEntries((prev) => [...prev, ...added]);
      // A list goes straight to the importer: its preview is the next thing
      // she needs to see, and it writes nothing until she presses its button.
      // Not when it carries an address she never wrote — that waits here, named,
      // because the importer's preview counts rows and would not show it.
      // Nor while the panel is hidden: she has gone to grading or the rubric
      // while it thought, and the list can wait for her on its button. The
      // importer holds one list at a time, so only the first goes.
      const first = added.find((e) => e.proposal && listFor(e.proposal, e.table));
      if (first && !first.unseen?.length && !hiddenNow.current) handOff(first);
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      setEntries((prev) => [...prev, { id, role: "assistant", text: "", error: String((e as Error)?.message ?? e) }]);
    } finally {
      setBusy(false);
    }
  }

  /** The entry with its draft put into the open form, or as it was if none of its kind is open. */
  function filled(entry: Entry, draft: FillDraft): Entry {
    const fill = fillThrough(bridge, draft);
    return fill ? { ...entry, status: "applied", fill } : entry;
  }

  function undoFill(entry: Entry) {
    if (entry.fill && undoThrough(bridge, entry.fill)) setStatus(entry.id, "undone");
  }

  /** Only the latest fill can be undone: putting back an older one would lose the newer. */
  const latestFill = entries.findLast((e) => isFill(e.proposal) && e.status === "applied")?.id;
  /** What the panel offers on the builder she has open, or null on any other screen. */
  const onForm = openForm ? ON_FORM[openForm.kind] : null;

  async function attach(f: File | null | undefined) {
    if (!f) return;
    if (!isSupportedRosterFile(f.name)) {
      setNote(`${f.name} is not a text list — export it as .csv and attach that.`);
      return;
    }
    // Before reading it: a wrong file dropped here can be gigabytes.
    if (f.size > MAX_FILE_BYTES) {
      setNote(`${f.name} is far larger than a class list. Check it is the right file, saved as CSV.`);
      return;
    }
    try {
      const { text } = decodeRosterFile(await f.arrayBuffer());
      const table = parseTable(text, f.name);
      if (!table.rows.length) {
        setNote(`${f.name} has a header row and nothing under it.`);
        return;
      }
      setAttached({ table, summary: { name: f.name, rows: table.rows.length, columns: summarize(table) } });
      setNote(null);
      if (!draft.trim()) setDraft("Make new teams of 4. ");
      box.current?.focus();
    } catch (e) {
      setNote(`${f.name} could not be read: ${String((e as Error)?.message ?? e)}`);
    }
  }

  return (
    <aside
      className="fv-assist"
      hidden={hidden}
      aria-label="Assistant"
      onKeyDown={(e) => {
        if (e.key === "Escape") props.onClose();
      }}
    >
      <div className="fv-assist-card">
        <div className="fv-as-head">
          <FIcon name="sparkle" size={18} />
          <span className="fv-as-title">Assistant</span>
          {entries.length ? (
            <button type="button" className="fv-btn ghost sm" disabled={busy} onClick={() => setEntries([])}>
              New chat
            </button>
          ) : null}
          <button type="button" className="fv-iconbtn" style={{ width: 30, height: 30 }} aria-label="Close the assistant" onClick={props.onClose}>
            <FIcon name="close" size={16} />
          </button>
        </div>

        <div className="fv-as-log" ref={log} aria-live="polite">
          {!entries.length ? (
            <div className="fv-as-intro">
              {onForm
                ? onForm.intro
                : data.sections
                  ? "Describe a change to the teams or sections, or paste or attach a class list."
                  : "Describe a team change, or paste or attach a class list."}
              <div className="fv-as-tries">
                {(onForm?.tries ?? tries(data)).map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="fv-as-try"
                    onClick={() => {
                      setDraft(t);
                      box.current?.focus();
                    }}
                  >
                    {t.trim()}
                  </button>
                ))}
              </div>
              <p style={{ marginTop: 14 }}>
                Student names and emails are sent to the AI provider.
                {onForm?.sent ?? ""}
              </p>
            </div>
          ) : null}

          {entries.map((e) =>
            e.role === "user" ? (
              <div key={e.id} className="fv-as-msg user">
                {e.text}
                {e.fileName ? <div className="fv-as-file">📎 {e.fileName}</div> : null}
              </div>
            ) : e.error ? (
              <div key={e.id} className="fv-as-msg error" role="alert">
                {e.error}
              </div>
            ) : (
              <div key={e.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {e.text ? <div className="fv-as-msg">{e.text}</div> : null}
                {e.proposal?.kind === "seat" && e.refs ? (
                  <SeatingCard
                    courseId={data.course.id}
                    proposal={e.proposal}
                    refs={e.refs}
                    roster={data.roster}
                    teams={data.teams}
                    status={e.status ?? "open"}
                    outcome={e.outcome}
                    record={e.record}
                    onApplied={(outcome, record) => {
                      setStatus(e.id, "applied", outcome, { record });
                      props.onChanged();
                    }}
                    onUndone={(outcome) => {
                      setStatus(e.id, "undone", outcome);
                      props.onChanged();
                    }}
                    onRefresh={props.onChanged}
                    onDismiss={() => setStatus(e.id, "dismissed")}
                  />
                ) : null}
                {e.proposal?.kind === "sections" && e.refs ? (
                  <SectionsCard
                    courseId={data.course.id}
                    proposal={e.proposal}
                    refs={e.refs}
                    roster={data.roster}
                    sections={data.sections ?? null}
                    teams={data.teams}
                    tfs={data.tfs}
                    status={e.status ?? "open"}
                    outcome={e.outcome}
                    record={e.sectionsRecord}
                    onApplied={(outcome, sectionsRecord) => {
                      setStatus(e.id, "applied", outcome, { sectionsRecord });
                      props.onChanged();
                    }}
                    onUndone={(outcome) => {
                      setStatus(e.id, "undone", outcome);
                      props.onChanged();
                    }}
                    onRefresh={props.onChanged}
                    onDismiss={() => setStatus(e.id, "dismissed")}
                  />
                ) : null}
                {e.proposal?.kind === "import" ? (
                  <ImportCard
                    proposal={e.proposal}
                    status={e.status ?? "open"}
                    unseen={e.unseen ?? []}
                    onOpen={() => handOff(e)}
                  />
                ) : null}
                {e.proposal?.kind === "import-file" && e.table ? (
                  <FileImportCard table={e.table} status={e.status ?? "open"} onOpen={() => handOff(e)} />
                ) : null}
                {isFill(e.proposal) ? (
                  <TeamEvalCard
                    proposal={e.proposal}
                    status={e.status ?? "open"}
                    changes={e.fill?.changes}
                    skipped={e.fill?.skipped}
                    saveLabel={e.fill?.saveLabel ?? (openForm?.kind === "criteria" ? undefined : openForm?.saveLabel)}
                    canApply={openForm?.kind === e.proposal.kind}
                    canUndo={latestFill === e.id && openForm !== null && openForm.id === e.fill?.handleId}
                    onApply={() => {
                      if (!isFill(e.proposal)) return;
                      // Filled here, not inside the state update: React may run an
                      // updater twice, and a second fill would record the first as "before".
                      const next = filled(e, e.proposal);
                      setEntries((prev) => prev.map((x) => (x.id === e.id ? next : x)));
                    }}
                    onUndo={() => undoFill(e)}
                    onDismiss={() => setStatus(e.id, "dismissed")}
                  />
                ) : null}
                {e.proposal?.kind === "criteria" && e.criteria ? (
                  <CriteriaCard
                    proposal={e.proposal}
                    asked={e.criteria}
                    open={openForm?.kind === "criteria" ? openForm : null}
                    status={e.status ?? "open"}
                    outcome={e.outcome}
                    record={e.criteriaRecord}
                    onApplied={(outcome, criteriaRecord) => {
                      setStatus(e.id, "applied", outcome, { criteriaRecord });
                      props.onChanged();
                    }}
                    onUndone={(outcome) => {
                      setStatus(e.id, "undone", outcome);
                      props.onChanged();
                    }}
                    onRefresh={props.onChanged}
                    onDismiss={() => setStatus(e.id, "dismissed")}
                  />
                ) : null}
                {e.proposal?.kind === "form" ? (
                  <FormTeamsCard
                    courseId={data.course.id}
                    proposal={e.proposal}
                    table={e.table ?? null}
                    waitsFor={e.waitsFor}
                    roster={data.roster}
                    teams={data.teams}
                    sections={data.sections ?? []}
                    log={data.teamLog ?? null}
                    currentSetId={data.teamSetId ?? data.teams[0]?.team_set_id ?? null}
                    // The column is there — even when null — once 0045 is in.
                    canMakeSet={"current_team_set_id" in data.course}
                    status={e.status ?? "open"}
                    outcome={e.outcome}
                    record={e.record}
                    onApplied={(outcome, record) => {
                      setStatus(e.id, "applied", outcome, { record });
                      props.onChanged();
                    }}
                    onUndone={(outcome) => {
                      setStatus(e.id, "undone", outcome);
                      props.onChanged();
                    }}
                    onRefresh={props.onChanged}
                    onDismiss={() => setStatus(e.id, "dismissed")}
                  />
                ) : null}
              </div>
            ),
          )}
          {busy ? <div className="fv-as-working">Working on it</div> : null}
        </div>

        <div className="fv-as-compose">
          {attached ? (
            <div className="fv-as-chip">
              <span>
                📎 <strong>{attached.table.name}</strong> · {attached.table.rows.length} rows ·{" "}
                {attached.table.headers.join(", ")}
              </span>
              <button
                type="button"
                className="fv-iconbtn"
                style={{ width: 22, height: 22 }}
                aria-label={`Remove ${attached.table.name}`}
                disabled={busy}
                onClick={() => setAttached(null)}
              >
                <FIcon name="close" size={13} />
              </button>
            </div>
          ) : null}
          <textarea
            ref={box}
            className="fv-ta"
            rows={3}
            placeholder={
              onForm?.placeholder ?? "e.g. Move Ada to Team 3 — or paste a list with team numbers"
            }
            aria-label="Ask the assistant"
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !touch()) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <input
            ref={file}
            type="file"
            accept=".csv,.tsv,.txt"
            style={{ display: "none" }}
            onChange={(e) => {
              void attach(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="fv-as-row">
            <button type="button" className="fv-btn outline sm" disabled={busy} onClick={() => file.current?.click()}>
              <FIcon name="attachFile" size={14} />
              Attach a file
            </button>
            <span className="fv-as-hint">{note ?? ""}</span>
            <button
              type="button"
              className="fv-btn primary sm"
              disabled={busy || !draft.trim()}
              onClick={() => void send()}
              aria-label="Send"
            >
              <FIcon name="send" size={15} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
