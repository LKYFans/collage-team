// Lays the recorded narration over the filmed video:
//   node scripts/demo-video/es55/mix.cjs <recordings-dir> [film-dir]
// <recordings-dir> holds the narration clips (IMG_1145.MOV and so on, in any
// folders below it); only their audio is used. [film-dir] is record.cjs's
// output (default out/demo-video-es55): collage-es55-demo.mp4 and marks.json.
// Each cue in voice.json plays at its scene's start plus its offset. The
// narration is cleaned up (low cut, light denoise, gentle compression) and
// brought to -16 LUFS. Writes narration.wav and collage-es55-demo-voiced.mp4.

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const RATE = 48000;
const TARGET_LUFS = -16;

function findClips(dir, names) {
  const found = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const base = e.name.replace(/\.[^.]+$/, "");
        if (names.includes(base) && !found[base]) found[base] = p;
      }
    }
  };
  walk(dir);
  const missing = names.filter((n) => !found[n]);
  if (missing.length) throw new Error(`Missing recordings: ${missing.join(", ")}`);
  return found;
}

const ffmpeg = (args) => execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], { stdio: "inherit" });

function main() {
  const recordings = process.argv[2];
  if (!recordings) throw new Error("Usage: mix.cjs <recordings-dir> [film-dir]");
  const film = path.resolve(process.argv[3] || "out/demo-video-es55");
  const voice = JSON.parse(fs.readFileSync(path.join(__dirname, "voice.json"), "utf8"));
  const marks = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(film, "marks.json"), "utf8")).map((m) => [m.label, m.t]));

  const names = [...new Set(voice.cues.map((c) => c.clip))];
  const clips = findClips(path.resolve(recordings), names);

  // Each clip's audio, once, as mono WAV.
  const work = path.join(film, "voice");
  fs.mkdirSync(work, { recursive: true });
  const wav = {};
  for (const n of names) {
    wav[n] = path.join(work, `${n}.wav`);
    if (!fs.existsSync(wav[n])) ffmpeg(["-i", clips[n], "-vn", "-map", "0:a:0", "-ac", "1", "-ar", String(RATE), "-c:a", "pcm_s24le", wav[n]]);
  }

  // Every cue cut from its clip, faded at the edges, and delayed to its moment.
  const inputs = names.flatMap((n) => ["-i", wav[n]]);
  const graph = [];
  const labels = [];
  voice.cues.forEach((c, i) => {
    if (!(c.at in marks)) throw new Error(`marks.json has no scene "${c.at}"`);
    const len = c.to - c.from;
    const delay = Math.round((marks[c.at] + c.offset) * 1000);
    graph.push(
      `[${names.indexOf(c.clip)}:a]atrim=start=${c.from}:end=${c.to},asetpts=PTS-STARTPTS,` +
        `afade=t=in:d=0.03,afade=t=out:st=${(len - 0.06).toFixed(3)}:d=0.06,adelay=${delay}[c${i}]`,
    );
    labels.push(`[c${i}]`);
  });
  // Clips used more than once need splitting first.
  const uses = names.map((n) => voice.cues.filter((c) => c.clip === n).length);
  const split = names.map((n, k) => (uses[k] > 1 ? `[${k}:a]asplit=${uses[k]}${Array.from({ length: uses[k] }, (_, j) => `[s${k}_${j}]`).join("")}` : null)).filter(Boolean);
  const next = names.map(() => 0);
  const body = graph.map((g) =>
    g.replace(/^\[(\d+):a\]/, (_, k) => (uses[k] > 1 ? `[s${k}_${next[k]++}]` : `[${k}:a]`)),
  );
  const clean = "highpass=f=80,afftdn=nf=-45:nr=8,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=150";
  const raw = path.join(work, "narration-raw.wav");
  ffmpeg([
    ...inputs,
    "-filter_complex",
    [...split, ...body, `${labels.join("")}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,${clean}[out]`].join(";"),
    "-map", "[out]",
    "-ar", String(RATE),
    "-c:a", "pcm_s24le",
    raw,
  ]);

  // Bring it to the target loudness, with a limiter for the peaks.
  const stats = spawnSync("ffmpeg", ["-hide_banner", "-i", raw, "-af", "ebur128=framelog=quiet", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const loud = Number(/I:\s+(-?[\d.]+) LUFS/.exec(stats.slice(stats.lastIndexOf("Summary")))[1]);
  const gain = (TARGET_LUFS - loud).toFixed(2);
  const narration = path.join(film, "narration.wav");
  ffmpeg(["-i", raw, "-af", `volume=${gain}dB,alimiter=limit=0.89:level=false`, "-ar", String(RATE), "-c:a", "pcm_s24le", narration]);

  const out = path.join(film, "collage-es55-demo-voiced.mp4");
  ffmpeg([
    "-i", path.join(film, "collage-es55-demo.mp4"),
    "-i", narration,
    "-map", "0:v", "-map", "1:a",
    "-c:v", "copy",
    "-af", "apad",
    "-c:a", "aac", "-b:a", "192k",
    "-shortest",
    "-movflags", "+faststart",
    out,
  ]);
  console.log(`Narration at ${loud.toFixed(1)} LUFS, raised ${gain} dB. Wrote ${out}`);
}

main();
