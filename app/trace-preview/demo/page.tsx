"use client";

// The demo video's stage (src/demo-video/DemoStage.tsx). Recorded by
// scripts/demo-video/record.cjs on a build made with COLLAGE_DEMO_VIDEO=1,
// which swaps @/projects/data for an in-memory stand-in (next.config.mjs).
// Rendered after mount only: the stage reads the window and the clock.
import { useEffect, useState } from "react";
import { DemoStage } from "@/demo-video/DemoStage";

export default function DemoVideoStage() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? <DemoStage /> : null;
}
