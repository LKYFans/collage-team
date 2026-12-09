"use client";

// One demo student (Bilal A.) for every preview route, so a message redacted
// on the Chats screen stays redacted when you go back to Progress. Nothing is
// saved: a reload starts over.
//
// "Add chats from claude.ai" starts with Bilal's export from a week earlier
// already on the record, so a new upload of the demo export shows every kind
// of chat: new, grown, changed, unchanged, one that needs a look.
//
// ?state= shows the screens' other states on the same demo data, for design
// review: "empty" (nothing recorded yet), "loading" (never finishes), "error"
// (the load fails).

import { useRouter } from "next/navigation";
import {
  FIXTURE_STUDENT,
  getTraceCapture,
  getTraceData,
  getTraceRecord,
  importedChatOf,
  parseClaudeExport,
  type StudentCapture,
  type TraceData,
} from "@/trace";
import { createOfflineAssistant } from "@/student/trace/assistant";
import { TraceChats } from "@/student/trace/TraceChats";
import { TraceImport } from "@/student/trace/TraceImport";
import { DEMO_EXPORT_FILE_NAME, demoExportZip, earlierExportZip } from "@/student/trace/testing/demoExport";
import { TraceProgress } from "@/student/trace/TraceProgress";
import type { PreviewState } from "./state";

const demo = getTraceData(FIXTURE_STUDENT);
const record = getTraceRecord(FIXTURE_STUDENT);
const assistant = createOfflineAssistant();

function build(state: PreviewState): TraceData {
  switch (state) {
    case "ready":
      return demo;
    case "empty":
      return {
        ...demo,
        studentProgress: async () => {
          const v = await demo.studentProgress();
          return { ...v, entries: v.entries.filter((e) => e.kind === "milestone"), insights: [], lastScanAt: null };
        },
        studentChats: async () => [],
        studentChat: async () => null,
        redactMessage: demo.redactMessage,
      };
    case "loading":
      return { ...demo, studentProgress: () => new Promise(() => {}), studentChats: () => new Promise(() => {}), studentChat: demo.studentChat, redactMessage: demo.redactMessage };
    case "error": {
      const fail = () => Promise.reject(new Error("The demo is set to fail."));
      return { ...demo, studentProgress: fail, studentChats: fail, studentChat: demo.studentChat, redactMessage: demo.redactMessage };
    }
  }
}

// One object per state, made once: the screens reload when their data changes.
const DATA: Record<PreviewState, TraceData> = { ready: demo, empty: build("empty"), loading: build("loading"), error: build("error") };
const dataFor = (state: PreviewState) => DATA[state];

const capture = getTraceCapture(FIXTURE_STUDENT);
const lastWeek = (async () => {
  const exp = parseClaudeExport(earlierExportZip(), "data-2027-02-17-bilal.zip");
  await capture.includeChats("export_upload", exp.conversations.map(importedChatOf));
})();
const after = <T,>(run: () => Promise<T>) => lastWeek.then(run);
const demoCapture: StudentCapture = {
  captureState: () => after(() => capture.captureState()),
  includeChats: (via, chats) => after(() => capture.includeChats(via, chats)),
  excludeChats: (ids) => after(() => capture.excludeChats(ids)),
};
const CAPTURE: Record<PreviewState, StudentCapture> = {
  ready: demoCapture,
  empty: { ...demoCapture, captureState: async () => ({ recorded: [], excluded: [] }) },
  loading: { ...demoCapture, captureState: () => new Promise(() => {}) },
  error: { ...demoCapture, captureState: () => Promise.reject(new Error("The demo is set to fail.")) },
};
const SAMPLE = { fileName: DEMO_EXPORT_FILE_NAME, bytes: demoExportZip };

const importHref = "/trace-preview/student/import";
const chatsHref = (chatId: string | null) => (chatId ? `/trace-preview/student/chats?chat=${encodeURIComponent(chatId)}` : "/trace-preview/student/chats");

export function PreviewProgress({ state = "ready" }: { state?: PreviewState }) {
  const router = useRouter();
  return (
    <TraceProgress
      data={dataFor(state)}
      assistant={assistant}
      onOpenChat={(id) => router.push(chatsHref(id))}
      onAddChats={() => router.push(importHref)}
      record={state === "ready" ? record : undefined}
    />
  );
}

export function PreviewChats({ chatId, state = "ready" }: { chatId: string | null; state?: PreviewState }) {
  const router = useRouter();
  return (
    <TraceChats
      data={dataFor(state)}
      chatId={chatId}
      onPick={(id) => router.replace(chatsHref(id))}
      onBack={() => router.push("/trace-preview/student")}
      onAddChats={() => router.push(importHref)}
    />
  );
}

export function PreviewImport({ state = "ready" }: { state?: PreviewState }) {
  const router = useRouter();
  return (
    <TraceImport
      capture={CAPTURE[state]}
      sample={SAMPLE}
      onOpenChats={() => router.push(chatsHref(null))}
      onBack={() => router.push("/trace-preview/student")}
    />
  );
}
