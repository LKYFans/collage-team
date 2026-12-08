// Small display helpers the Trace screens share beyond model.ts. No clock reads.

import type { IsoTime } from "@/trace";

const TIME_FMT = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

/** "14:05", in London time (LSE), like formatDay. */
export function formatTime(at: IsoTime): string {
  return TIME_FMT.format(Date.parse(at));
}

/** "1 message", "3 messages". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
