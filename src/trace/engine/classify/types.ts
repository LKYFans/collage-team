// SYNCED from calebynhan/collage-trace@ac9c0aecaa06:web/lib/classify/types.ts
// Do not edit here. Change it in collage-trace, pass its evals, then run
// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.
// Relevance suggestion for one claude.ai conversation, relative to a team's
// group project. Only a suggestion: the student decides what is stored.

export const LABELS = ['on_task', 'off_task', 'personal'] as const;
export type Label = (typeof LABELS)[number];

export interface ClassifyMessage {
  sender: 'human' | 'assistant' | string;
  text: string;
}

export interface ClassifyInput {
  title: string | null;
  messages: ClassifyMessage[];
  /** The conversation sits inside the team's Claude Project. */
  inTeamProject: boolean;
  /** Course and project brief (markdown). */
  brief: string;
  /** Course glossary (markdown). */
  glossary: string;
}

export interface Classification {
  label: Label;
  /** Confidence in the label, 0–1. */
  score: number;
  /** One short sentence a student can read. */
  reason: string;
  /** Which classifier produced the label. */
  via: 'model' | 'rules' | 'model+personal-guard';
}

export interface ClassifierUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
}
