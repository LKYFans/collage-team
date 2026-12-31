# Project workspaces and the ledger

Each student has a workspace on every project fair of their course: a canvas they pan and zoom, with Claude chats, shared tabs, docs, notes and links on it (0074, 0078). It opens only after they accept a notice that says what is recorded and who reads it. What they do there is written to an append-only ledger. They read their own under `My ledger`; the instructor and TFs read anybody's, one student or one team at a time, from the project's page. Teammates look at each other's canvases live and can't change them, and so does any classmate a student shares theirs with. A doc, a note or a link on a canvas they are looking at can be copied onto their own (0079). A Video submission has no workspace.

## Sub-features

- `student-workspace` the notice, the canvas and its blocks, `My ledger`, and the strip of teammates along the bottom. Journey: `ck drive project-workspace`.
- `workspace-chat` a Claude chat block: the prompt goes to `/api/workspace-chat`, and the reply is shown only once both are recorded. 100 prompts per student in any 24 hours.
- `shared-tab` a block that shows the browser tab the student shares, usually their own Claude on claude.ai. A picture is kept at most every 3 seconds, and only when the tab looks different from the last one kept (0078). The team, and the instructor under a student's `Canvas`, see the last picture as it changes. Started, stopped and refused are ledger rows; a picture isn't. Journey: `xvfb-run -a -s "-screen 0 1600x1000x24" ck drive shared-tab`.
- `canvas-sharing` the student's `Share` dialog, the tab it gives a classmate outside the team until it is taken back, and `Copy to my canvas` on the docs, notes and links of anybody else's canvas. A copy says `Copied from` and whose it was. A Claude chat and a shared tab can't be copied. Journey: `ck drive workspace-sharing`.
- `project-ledger` the instructor's `Ledger`: `Teams` or `Students`, prompts counted beside each name, 50 rows at a time, and a prompt or reply opened in full. Same journey.
- `session-replay` one student's ledger as `Sessions` (date, start, length, prompts), and any of them replayed: the canvas as it was after each row, rebuilt from the ledger, with that row highlighted beside it (0076). The student has the same under `My ledger`. Journey: `ck drive session-replay`.
- `kept-ledger` a student taken off the roster stays under `Students`, marked `(removed)`, with their rows, prompts and replays; a deleted project's ledger is under `Deleted projects` on the Projects list (0077). Only deleting the course deletes it. Journey: `ck drive kept-ledger`.

## How to get to it (user POV)

- Student: `Projects` in the sidebar, the project, `Open workspace`. A workspace has its own address (`?s=workspace&proj=…`), so a reload comes back to it.
- Instructor or TF: `Projects`, the project, `Ledger`. The address keeps whose ledger is open.

## Driving it with ck

Preconditions:

- An instructor, a class with teams and a project fair, and students signed up with the class code, as in the journey.
- For a chat, the app was started to talk to the journey's stand-in for Claude, so no key is spent: `ANTHROPIC_API_KEY=stub ANTHROPIC_BASE_URL=http://127.0.0.1:5189 ck up`. An app already running keeps the settings it started with: `ck down` first. The secret chats are recorded with is made by `scripts/dev-local.sh` on every start.

- **Accept the notice.** `s.getByRole("button", { name: "Accept and open my workspace" }).click()`. Before it there is no canvas; after it the toolbar `Add to the canvas` offers `Claude chat`, `Shared tab`, `Doc`, `Note`, `Link`.
- **Add and type.** `adds.getByRole("button", { name: "Doc" }).click()`, then type in `s.getByRole("region", { name: "Doc 1" }).getByRole("textbox")`. A block is a region named by its title.
- **Move, resize, rename, remove.** Drag the block's `header h2`; drag its `Resize … with the arrow keys` button; `Rename Doc 1`, type, Enter; `Remove Doc 1`, then `Remove` in the alertdialog. One drag is one `block_moved` row.
- **Full screen.** `Open Doc 1 full screen`, and `Back to canvas` or Escape.
- **Ask Claude.** In the chat's region, `getByRole("textbox", { name: "Message Claude" })`, fill, Enter. `Claude is answering…`, then the reply. The ledger gets `prompt_sent` and `ai_replied` together.
- **Share a tab.** Needs a browser with a window: `launch({ share: "<title of the tab>" })`, which picks that tab by itself, and `xvfb-run` for a display. Open the tab to share in the same context (`page.context().newPage()`; `scripts/claude-tab.mjs` is a stand-in for Claude), then `getByRole("button", { name: "Share my Claude tab" })`. The block says `Sharing`, how many pictures, and `Stop sharing`. `launch({ share: "Entire screen" })` picks the whole screen, which is refused.
- **See its pictures.** In a ledger, press `Started sharing a tab` or `Stopped sharing the tab: …`: the panel lists that share's pictures in order. In a replay each picture is a stop of its own between the rows.
- **Watch a student's canvas as staff.** `Ledger`, `Students`, the student, `Canvas`.
- **Her own ledger.** `My ledger`. Rows are cells such as `Renamed it from “Doc 1” to “Report”`.
- **A teammate looks on.** In the group `Whose canvas`, press the first name. No toolbar to add, no `Rename`, `Move`, `Resize` or `Remove`, and the text is read-only. It changes as the owner types.
- **Share a canvas.** On the student's own canvas, `getByRole("button", { name: "Share", exact: true })` opens the dialog `Share my canvas`. `Find a classmate` narrows the list `Classmates`; `Share with Cy Young` moves him to the list `Shared with`, and `Remove Cy Young` takes it back; `Done` closes it. Teammates aren't offered. The classmate gets a tab with the student's whole name in `Whose canvas`, after the teammates' first names, without a reload, and loses it the same way.
- **Copy a block.** On somebody else's canvas, `Copy to my canvas` in the block's region. A status says `“Report” is now on your canvas`, with `Go to my canvas`. The ledger of whoever copied gets `Copied “Report” from Ada Lovelace`, and no `Added` row.
- **The instructor reads.** `f.getByRole("button", { name: "Ledger" }).click()` opens the first team, with a `Student` column. `Students` in the navigation `Whose ledger` lists the class. Pressing an `Asked Claude …` or `Claude replied …` row opens the panel with the whole prompt and reply.
- **Replay a session.** With a student picked, `Sessions`, then the row's `Replay …` button (named by its date and start). `Previous`, `Play` / `Pause`, `Next`, the slider `Action` (`slider.fill("4")` is the fifth row) and the group `Speed`. The current row is the `aria-current="step"` button in the list `Actions in this session`; pressing any row goes there. `Back to sessions` leaves. The address keeps the open session.
- **A deleted project's ledger.** On `Projects`, under the heading `Deleted projects`, `Ledger of Term project`. The same page, titled `Term project (deleted): ledger`, listing only the teams and students who left something.

## Gotchas

- A student's own canvas stays in the page, hidden, behind the one they are looking at, and a copy has the same name as its source: add `.filter({ visible: true })` to a block's region.
- Looking at a teammate's canvas, or at a shared one, writes no ledger row, and nor does opening a block or a link on it. Only what a student does on their own canvas, sharing and copying are logged.
- Typing is one `doc_edited` or `note_edited` row for each stretch of about 30 seconds, with the characters added. A stretch still open is written when somebody opens the ledger, at the time of its last save, so read the ledger through a screen before counting those rows in the database.
- A session is one visit to the workspace: a reload or going back to the project starts another. The visit a student is on now is in their own list.
- To compare a replay with the database at one moment, make the student do something that settles their typing (open the block full screen), once the text itself is saved: text saved after the last row isn't in a replay yet.
- Playwright's Chromium is started so that a page behind another is never slowed or marked hidden, so a journey can't show what Chrome does to a workspace the student has left for their Claude tab. Checked by hand once, on a Chromium without those flags: capturing pages kept their one-second timer for 90 seconds hidden, where one that wasn't capturing was slowed after about a minute.
- A share whose page vanished is closed by whoever next opens the ledger, 2 minutes after it was last heard from, with that time on its row.
- `ck down` and up makes a new ledger secret. An app started before the database was reset says `The server's ledger secret doesn't match this database` on every chat: restart it.
- With no `ANTHROPIC_API_KEY` a chat says `Claude chats are not switched on for this site yet.` and everything else works.
- Port 5189 has to be free, and one journey at a time can use it: each plays Claude on it. `shared-tab` serves its stand-in tab on 5190.
- A block off screen is still in the page. Press `Fit all` before a pointer drag or a screenshot.
