# The ES 55 demo video

A scripted walkthrough of the new Workspace for ES 55, Fundamentals of
Engineering Design (Spring 2027), addressed to its instructor. It is a sketch
for a spring partnership, not a finished product: it shows the Workspace on
Practica 0, the one-day design sprint of Lecture 4, then what the teaching team
sees, then tools from the course outline as ideas. Filmed from the real screens
on invented data (twenty invented students at five tables; the instructor is
named). `record.cjs` films it and writes an MP4 plus the times each scene starts
(`marks.json`); the voiceover script (`voiceover.md`) follows the same scenes.

The four parts:

1. **The Workspace**: Table 3's tiles, Idea board and Progress.
2. **The design sprint**, as the syllabus runs it: Analyze (notes in Problems,
   Users & stakeholders and Opportunities while the client talks; 48 in all,
   twelve from each student), Define (the table parks all but twelve, each with
   a reason), Ideate (an Interventions column) and Select (three votes each; the
   top three are numbered).
3. **What you see**: the instructor's Progress, Table 3's idea board played back
   step by step, then one student at a time.
4. **Built to grow**: the Workspace is modular, made of tiles that are turned
   on or off for each class. Progress shows it: built for a different class
   (MG486), turned on here and set up with ES 55's outline (milestones, sources,
   the AI chats students add). Then the two live tiles, tagged "On" with where
   each came from, and seven dashed tiles marked "Idea", each from the course
   outline (problem statement, specs and statistics, prototype log, House of
   Quality, morph chart, system map, design review). None of those is built,
   and today one build-wide switch (`NEXT_PUBLIC_TRACE_DEV`) turns the
   Workspace on, not a per-class setting.

Nothing here touches a database. The screens run on:

- **Idea boards**: the real board model (`src/workspace/board.ts`) over an
  in-memory store (`src/demo-video/es55/boards.ts`), shared by the student's
  screen and the teaching team's replay. Table 3's board is seeded with the
  first half hour of the talk; teammates' later steps are played in by the
  recorder through `window.__es55`, so they land on Maya's screen live, and
  Maya's own come from real clicks and typing. `boards.test.ts` plays the whole
  choreography and checks the counts the video shows (48 notes, twelve each;
  5, 4 and 3 left after Define; the top three).
- **Progress and chats**: the trace fixture store, cut down to ES 55 with five
  tables (`src/demo-video/es55/traceStore.ts`).
- **The replay inside the real Progress screen**: `next.config.mjs` points
  `@/workspace` at `src/demo-video/es55/workspaceStandIn.ts` when
  `COLLAGE_DEMO_VIDEO=1`, so the staff screen reads these boards. That alias is
  for every stage in the recording build, the MG486 one included.
- **The tagged and idea tiles**: `src/demo-video/es55/FutureWorkspace.tsx`, the
  real tile markup with "On" tags and drawn previews. It exists only in this
  video.

The stage (`/trace-preview/demo-es55`) draws the browser, the cursor and the
overlays (captions, chapter cards, callouts), as the MG486 stage does
(`src/demo-video/DemoStage.tsx`). The faculty screens use the fixture course id
under the hood (`course.ts`); the address bar shows `es55`.

## Filming

```sh
# 1. A build with the stand-ins, in its own folder so it can't clash with a dev server.
COLLAGE_DEMO_VIDEO=1 NEXT_PUBLIC_TRACE_DEV=1 NEXT_DIST_DIR=.next-demo npx next build
COLLAGE_DEMO_VIDEO=1 NEXT_PUBLIC_TRACE_DEV=1 NEXT_DIST_DIR=.next-demo npx next start -p 5180

# 2. Film it (needs ffmpeg on PATH; no collage-trace checkout, no extension).
node scripts/demo-video/es55/record.cjs http://localhost:5180 out/demo-video-es55
```

`out/demo-video-es55/collage-es55-demo.mp4` is the video (1920x1080, 30 fps,
no sound, about 4:33); `out/demo-video-es55/marks.json` has the scene times.
Set `DEMO_CHROMIUM` to a Chrome binary if this repo's Playwright has no browser
installed. The recorder checks the board after Define and stops if it doesn't
hold twelve.

To look at the stage by hand, open `/trace-preview/demo-es55` on that server.
The route only works in the recording build.

The clock is fixed, in Boston time: the sprint is Thu 4 Feb 2027 (Analyze at
1:20 pm, Define at 1:38, Ideate at 1:46), the teaching team's replay that
afternoon, and the Progress scene that evening.
