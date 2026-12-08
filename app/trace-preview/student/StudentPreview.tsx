"use client";

// One demo student (Bilal A.) for every preview route, so a message redacted
// on the Chats screen stays redacted when you go back to Progress. Nothing is
// saved: a reload starts over.
//
// ?state= shows the screens' other states on the same demo data, for design
// review: "empty" (nothing recorded yet), "loading" (never finishes), "error"
// (the load fails).

import { useRouter } from "next/navigation";
import { FIXTURE_STUDENT, getTraceData, type TraceData } from "@/trace";
import { createOfflineAssistant } from "@/student/trace/assistant";
import { TraceChats } from "@/student/trace/TraceChats";
import { TraceProgress } from "@/student/trace/TraceProgress";
import type { PreviewState } from "./state";

const demo = getTraceData(FIXTURE_STUDENT);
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

const chatsHref = (chatId: string | null) => (chatId ? `/trace-preview/student/chats?chat=${encodeURIComponent(chatId)}` : "/trace-preview/student/chats");

export function PreviewProgress({ state = "ready" }: { state?: PreviewState }) {
  const router = useRouter();
  return <TraceProgress data={dataFor(state)} assistant={assistant} onOpenChat={(id) => router.push(chatsHref(id))} />;
}

export function PreviewChats({ chatId, state = "ready" }: { chatId: string | null; state?: PreviewState }) {
  const router = useRouter();
  return (
    <TraceChats
      data={dataFor(state)}
      chatId={chatId}
      onPick={(id) => router.replace(chatsHref(id))}
      onBack={() => router.push("/trace-preview/student")}
    />
  );
}
