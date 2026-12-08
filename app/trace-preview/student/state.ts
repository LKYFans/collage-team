// Which state of the demo a preview route shows (?state=). Plain module: the
// server pages read it, the client screens receive it.
export type PreviewState = "ready" | "empty" | "loading" | "error";

export function previewState(raw: string | string[] | undefined): PreviewState {
  return raw === "empty" || raw === "loading" || raw === "error" ? raw : "ready";
}
