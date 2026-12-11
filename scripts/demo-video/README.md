# The demo video

A scripted walkthrough for Youngjin's MG486, in the course's four stages, as
its syllabus runs them: teams of five or six form in Week 1 (the seminar
leader, with the assistant), students research with AI and Collage Capture
adds the chats about the project, the team builds its artifact (students
delete or redact; the teaching team reads what was kept), and a panel grades
it at the board rehearsal and on Demo Day. Filmed from the real screens on
invented data. `record.cjs` films it and writes an MP4 plus the times each
scene starts (`marks.json`); the voiceover script (`voiceover.md`) follows the
same scenes.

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
  when `COLLAGE_DEMO_VIDEO=1`;
- **Teams and the assistant**: the real team builder and assistant panel, on an
  in-memory stand-in for the team functions of `@/checkins/data`
  (`checkinsStandIn.ts`, seeded with Week 1's icebreaker groups) and one for the
  assistant's client (`assistantStandIn.ts`), which writes out the settings for
  the seminar leader's request (the syllabus's rule); the draft card checks them
  against the class spreadsheet (`classList.ts`, 27 students in two seminar
  groups) and forms the teams in code. Both are swapped in the same way. The
  teams it forms are the five on every other screen (`classList.test.ts`).

The video doesn't show the stand-in chat tab. Where Ben works in claude.ai it
shows a slate instead (the `claude` beat in `marks.json`), and real claude.ai
footage is cut in over it afterwards.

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

The clock is fixed: the team scene and the student's half happen on Wed 24 Feb
2027 at 11:40 London time (nothing in the team scene shows the date), and Demo
Day on Wed 24 Mar 2027.
