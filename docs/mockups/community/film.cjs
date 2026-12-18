// Filming helpers for record.cjs: frames from Chrome's screencast (sharper
// than Playwright's own video), a cursor that glides to what it clicks, and
// an MP4 made from the frames with ffmpeg at the end.

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const FPS = 30;

/** Records every frame Chrome paints into `dir`, with its time, until stop(). */
async function startFilming(page, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  const marks = [];
  let n = 0;
  cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
    const file = path.join(dir, `f${String(n++).padStart(6, "0")}.jpg`);
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    frames.push({ file, t: metadata.timestamp });
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  const started = Date.now() / 1000;
  return {
    /** A named moment, for the voiceover's timings. */
    mark(label) {
      marks.push({ label, t: Date.now() / 1000 - started });
    },
    async stop() {
      // Hold the last frame a moment, then stop.
      await page.waitForTimeout(400);
      await cdp.send("Page.stopScreencast");
      return { frames, marks, started, ended: Date.now() / 1000 };
    },
  };
}

/** Writes the frames out as an H.264 MP4 at a steady 30 fps, each frame held until the next. */
function assemble({ frames, started, ended }, out, workDir) {
  if (frames.length === 0) throw new Error("No frames were filmed.");
  const lines = ["ffconcat version 1.0"];
  for (let i = 0; i < frames.length; i++) {
    const from = i === 0 ? started : frames[i].t;
    const to = i + 1 < frames.length ? frames[i + 1].t : ended;
    lines.push(`file '${frames[i].file}'`, `duration ${Math.max(to - from, 0.001).toFixed(4)}`);
  }
  // The concat demuxer drops the last duration unless the last file is listed again.
  lines.push(`file '${frames[frames.length - 1].file}'`);
  const list = path.join(workDir, "frames.ffconcat");
  fs.writeFileSync(list, lines.join("\n") + "\n");
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-loglevel", "error",
      "-f", "concat",
      "-safe", "0",
      "-i", list,
      "-vf", `fps=${FPS},scale=1920:1080:flags=lanczos,format=yuv420p`,
      "-c:v", "libx264",
      "-preset", "slow",
      "-crf", "18",
      "-movflags", "+faststart",
      out,
    ],
    { stdio: "inherit" },
  );
}

/** The stage's cursor and the real mouse, moved together. */
function director(page) {
  const demo = (fn, ...args) => page.evaluate(([fn, args]) => window.__demo[fn](...args), [fn, args]);

  /** Smoothly scrolls `target` into view when the point the cursor will aim at is cut off by a scroller or the window. */
  async function reveal(target, at) {
    const hidden = await target.evaluate((el, at) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width * at[0];
      const y = r.top + r.height * at[1];
      const inside = (o) => y >= o.top && y <= o.bottom && x >= o.left && x <= o.right;
      if (!inside({ top: 0, left: 0, bottom: innerHeight, right: innerWidth })) return true;
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowY;
        if ((o === "auto" || o === "scroll") && !inside(p.getBoundingClientRect())) return true;
      }
      return false;
    }, at);
    if (!hidden) return;
    await target.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
    await page.waitForTimeout(800);
  }

  async function pointAt(target, { ms = 650, at = [0.5, 0.5] } = {}) {
    await target.waitFor({ state: "visible" });
    await reveal(target, at);
    const box = await target.boundingBox();
    if (!box) throw new Error(`Nothing on screen to point at: ${target}`);
    const x = Math.round(box.x + box.width * at[0]);
    const y = Math.round(box.y + box.height * at[1]);
    await demo("cursorTo", x, y, ms);
    await page.mouse.move(x, y);
    return { x, y };
  }

  return {
    demo,
    pointAt,
    wait: (ms) => page.waitForTimeout(ms),
    async click(target, { after = 450, ...opts } = {}) {
      const { x, y } = await pointAt(target, opts);
      await page.waitForTimeout(90);
      await demo("press");
      await page.mouse.click(x, y);
      await page.waitForTimeout(after);
    },
    async type(text, delay = 34) {
      await page.keyboard.type(text, { delay });
    },
    /** Scrolls `target` to the middle of its scroller, smoothly, as a hand on a trackpad would. */
    async scrollTo(target, { block = "center", ms = 900 } = {}) {
      await target.evaluate((el, block) => el.scrollIntoView({ behavior: "smooth", block }), block);
      await page.waitForTimeout(ms);
    },
    /**
     * Presses on `source`, carries it to the point `to` of `target` (fractions
     * of its box) over `ms`, and lets go: a mouse drag, with the stage's
     * cursor riding along.
     */
    async drag(source, target, { at = [0.5, 0.5], to = [0.5, 0.5], ms = 1200, hold = 250 } = {}) {
      const from = await pointAt(source, { ms: 700, at });
      await page.waitForTimeout(120);
      await demo("press");
      await page.mouse.down();
      await page.waitForTimeout(hold);
      await target.waitFor({ state: "visible" });
      const box = await target.boundingBox();
      if (!box) throw new Error(`Nowhere to drop: ${target}`);
      const end = { x: box.x + box.width * to[0], y: box.y + box.height * to[1] };
      const steps = Math.max(10, Math.round(ms / 40));
      for (let i = 1; i <= steps; i++) {
        const k = i / steps;
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const x = Math.round(from.x + (end.x - from.x) * e);
        const y = Math.round(from.y + (end.y - from.y) * e);
        await page.mouse.move(x, y);
        await demo("cursorTo", x, y, 0);
        await page.waitForTimeout(25);
      }
      await page.waitForTimeout(hold);
      await page.mouse.up();
    },
    /** Scrolls the scroller under the cursor by `dy` pixels in small steps. */
    async wheel(dy, steps = 12) {
      for (let i = 0; i < steps; i++) {
        await page.mouse.wheel(0, dy / steps);
        await page.waitForTimeout(28);
      }
      await page.waitForTimeout(250);
    },
    caption: (text) => demo("caption", text),
    chapter: (c) => demo("chapter", c),
    callout: (c) => demo("callout", c),
    async spot(target) {
      if (!target) return demo("spot", null);
      const b = await target.boundingBox();
      return demo("spot", b ? { x: b.x, y: b.y, w: b.width, h: b.height } : null);
    },
  };
}

module.exports = { startFilming, assemble, director, FPS };
