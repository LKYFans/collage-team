"use client";

// How the assistant panel reaches the builder on screen.
//
// The panel sits beside every screen (FacultyApp), and the builders it works
// on — a team evaluation's form, an activity's rubric — are components deep
// in one of them. Rather than lift a builder's state up to where both can see
// it, the builder registers a handle here while it is mounted: a way to read
// it as it stands and a way to change it. The panel reads the handle when she
// sends a message, and changes the builder through it when a draft comes back.
//
// Registering is by a ref-backed handle, not by state: the team evaluation's
// form changes on every keystroke, and only whether a builder is open — not
// what is typed in it — should make the panel draw again. The rubric
// re-registers when a change is SAVED, which is on blur, so a rubric draft's
// preview is drawn against what the rubric holds.

import { createContext, useContext, useSyncExternalStore } from "react";
import type { TeamEvalProposal } from "@/assistant/types";
import type { MarkCounts, CriteriaOps, CriteriaState } from "./criteriaEdit";
import { fillForm, revertFill, type FormLimits, type TeamEvalForm } from "./teamEvalFill";
import type { FormFill } from "./thread";

export interface TeamEvalFormHandle {
  kind: "teameval";
  /** One open builder, as opposed to the next one — an Undo belongs to the builder it filled. */
  id: string;
  /** The form as it stands, unsaved edits included. */
  read: () => TeamEvalForm;
  /** Replace the form with this. Writes nothing; her Save does. */
  fill: (next: TeamEvalForm, opts: { showForm: boolean }) => void;
  limits: FormLimits;
  /** What the builder's save button says, for "press Finish to keep it". */
  saveLabel: string;
}

/**
 * An activity's rubric. Not a form to fill: every edit on that screen is
 * written as it is made, so a draft waits on its card for Apply, and Apply
 * runs the screen's own edits — one way to write a rubric, and the screen
 * shows each change as it lands.
 */
export interface CriteriaHandle {
  kind: "criteria";
  /** The activity. A draft's Apply and Undo belong to its rubric, on this visit or a later one. */
  id: string;
  /** The rubric as it stands. */
  read: () => CriteriaState;
  ops: CriteriaOps;
  /** Who is marked with what — for the preview, and for what Undo may remove. */
  marks: MarkCounts;
  /** She owns the course, so what the activity is out of is hers to change. */
  canAuthor: boolean;
}

export type FormHandle = TeamEvalFormHandle | CriteriaHandle;

export interface FormBridge {
  get: () => FormHandle | null;
  /** Register the open builder. */
  open: (handle: FormHandle) => void;
  /** Unregister it — only if it is still the one registered. */
  close: (handle: FormHandle) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createFormBridge(): FormBridge {
  let current: FormHandle | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    get: () => current,
    open: (handle) => {
      current = handle;
      emit();
    },
    close: (handle) => {
      // A builder unmounting after the next one mounted must not close that one.
      // By the handle itself, not its id: a rubric's id is its activity, which
      // a second visit to the same rubric shares.
      if (current !== handle) return;
      current = null;
      emit();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const FormBridgeContext = createContext<FormBridge | null>(null);

export function useFormBridge(): FormBridge | null {
  return useContext(FormBridgeContext);
}

const nothing = () => () => undefined;
const none = () => null;

/** The builder open right now, or null — re-rendering only when that changes. */
export function useOpenForm(bridge: FormBridge | null): FormHandle | null {
  return useSyncExternalStore(bridge?.subscribe ?? nothing, bridge?.get ?? none, none);
}

/**
 * Put a draft into the team evaluation open now. Null when none is: the card
 * then waits, with its Fill in button, for her to open one.
 */
export function fillThrough(bridge: FormBridge | null, draft: TeamEvalProposal): FormFill | null {
  const handle = bridge?.get();
  if (handle?.kind !== "teameval") return null;
  const before = handle.read();
  const out = fillForm(before, draft, handle.limits);
  if (out.changes.length) handle.fill(out.next, { showForm: out.showForm });
  return {
    before,
    handleId: handle.id,
    fields: out.fields,
    changes: out.changes,
    skipped: out.skipped,
    saveLabel: handle.saveLabel,
  };
}

/** Put back what `fill` changed — only into the builder it filled, and nothing typed since. */
export function undoThrough(bridge: FormBridge | null, fill: FormFill): boolean {
  const handle = bridge?.get();
  if (handle?.kind !== "teameval" || handle.id !== fill.handleId) return false;
  handle.fill(revertFill(handle.read(), fill.before, fill.fields), { showForm: false });
  return true;
}
