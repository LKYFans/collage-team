"use client";

// The ES 55 demo video's stage (src/demo-video/es55/Es55Stage.tsx). Recorded
// by scripts/demo-video/es55/record.cjs on a build made with
// COLLAGE_DEMO_VIDEO=1, which points "@/workspace" at the video's in-memory
// boards (next.config.mjs). Rendered after mount only: the stage reads the
// window and the clock.
import { useEffect, useState } from "react";
import { Es55Stage } from "@/demo-video/es55/Es55Stage";

export default function Es55DemoStage() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? <Es55Stage /> : null;
}
