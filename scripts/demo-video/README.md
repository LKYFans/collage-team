# The demo video

A scripted walkthrough of Collage Capture, the student's Progress tab, the
teaching team's view of a team's chats, and Projects grading on Demo Day,
filmed from the real screens on invented data. `record.cjs` films it and writes
an MP4 plus the times each scene starts (`marks.json`), which the voiceover
script (`voiceover.md`) is timed against.

Nothing here touches a database. The screens run on:

- **Progress, chats, Add chats** (student and staff): the trace fixture store,
  cut down to one course with five teams (`src/demo-video/traceStore.ts`);
- **Collage Capture**: a stand-in for the Chrome extension that answers
  Collage's pages on the `collage-capture` message channel and the extension's
  own popup (`src/demo-video/extensionStandIn.ts`). The popup is the real
  `panel.html` and `panel.ts` from a collage-trace checkout, served at
  `/demo-ext/` by the recorder (`stage.cjs`, `panel-stub.js`); none of its code
  is copied into this repo;
- **Projects**: an in-memory stand-in for `@/projects/data`
  (`src/demo-video/projectsStandIn.ts`), swapped in by `next.config.mjs` only
  when `COLLAGE_DEMO_VIDEO=1`.

The chat tab is a plain stand-in page, not claude.ai's design.

## Filming

```sh
# 1. A build with the stand-ins, in its own folder so it can't clash with a dev server.
COLLAGE_DEMO_VIDEO=1 NEXT_PUBLIC_TRACE_DEV=1 NEXT_DIST_DIR=.next-demo npx next build
COLLAGE_DEMO_VIDEO=1 NEXT_PUBLIC_TRACE_DEV=1 NEXT_DIST_DIR=.next-demo npx next start -p 5180

# 2. Film it (needs ffmpeg on PATH and a collage-trace checkout).
COLLAGE_TRACE_DIR=../collage-trace node scripts/demo-video/record.cjs http://localhost:5180 out/demo-video
```

`out/demo-video/collage-demo.mp4` is the video (1920x1080, 30 fps, no sound);
`out/demo-video/marks.json` has the scene times. Set `DEMO_CHROMIUM` to a
Chrome binary if this repo's Playwright has no browser installed.

To look at the stage by hand, open `/trace-preview/demo` on that server. The
extension's popup is blank there, because only the recorder serves
`/demo-ext/`.

The clock is fixed: the student's half happens on Wed 24 Feb 2027 at 11:40
London time, and Demo Day on Wed 24 Mar 2027.
