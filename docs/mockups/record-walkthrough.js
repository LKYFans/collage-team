// Records a walkthrough of the admin, instructor and student mockups.
// Usage (from the repository root, with Playwright installed globally):
//   NODE_PATH=$(npm root -g) node docs/mockups/record-walkthrough.js . <outDir>
// It writes <outDir>/walkthrough.webm. To make the MP4 kept here:
//   ffmpeg -i <outDir>/walkthrough.webm -c:v libx264 -preset slow -crf 28 \
//     -tune stillimage -pix_fmt yuv420p -movflags +faststart -an docs/mockups/walkthrough.mp4
// Each step's `id` is a screen's id in the mockup; `target` is the text the
// cursor moves to. Change the steps here when a mockup changes.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const W = 1440, H = 1000;
const root = process.argv[2];
const outDir = process.argv[3];

const PARTS = [
  {
    file: 'docs/mockups/admin/admin.html', section: 'Admin page', sel: 'section.screen',
    blurb: 'A platform admin creates classes and switches buckets and class rules on and off.',
    steps: [
      { id: 'classes', title: 'Every class on the platform', target: ['New class'] },
      { id: 'new-class', title: 'New class: four fields, then tick the buckets', target: ['Create class'] },
      { id: 'class-buckets', title: 'A class: switch buckets; off never deletes', target: ['Team files', 'row-switch'] },
      { id: 'turn-off', title: 'Turning one off says what is kept', target: ['Turn off', 'button'] },
      { id: 'class-rules', title: 'Class rules: AP 50 behaviour, per class', target: ['A week is worth 30', 'row-switch'] },
      { id: 'buckets', title: 'The bucket catalogue: built, partly built, to build', target: ['On-platform work'] },
    ],
  },
  {
    file: 'docs/mockups/instructor/instructor.html', section: 'Instructor view', sel: 'figure.shot',
    blurb: 'The instructor gets a class that is ready, showing only the buckets it has.',
    steps: [
      { id: 'no-class', title: 'Signed in before the class exists', target: ["You're signed in as"] },
      { id: 'first-run', title: 'First sign-in: share the code and go', target: ['Copy'] },
      { id: 'switcher', title: 'One switcher for every class and role', target: ['Applied Physics 50 · Section B'] },
      { id: 'add-activity', title: '"+ Activity" offers only what the class has', target: ['Live questions', 'b'] },
      { id: 'new-assignment', title: 'A standard assignment: who hands in, how graded', target: ['Each team'] },
      { id: 'reform', title: 'Forming new teams keeps the old ones', target: ['Form new teams', 'primary'] },
      { id: 'class-page', title: 'The Class page: what this class includes', target: ['Ask your admin for a change'] },
    ],
  },
  {
    file: 'docs/mockups/student/student.html', section: 'Student view', sel: 'figure.shot',
    blurb: 'Students see each of their classes as its own, with nothing it does not use.',
    steps: [
      { id: 'switcher', title: 'A student in two classes', target: ["Mark's class", 'item'] },
      { id: 'marks-class', title: "The same student in Mark's class", target: ['Join', 'button'] },
      { id: 'late-handin', title: 'Late hand-in: a class rule, switched per class', target: ['Drop your PDF here'] },
      { id: 'bucket-off', title: 'A bucket switched off mid-term: grades stay', target: ['Mid-term team evaluation'] },
      { id: 'workspace', title: 'Concept: on-platform work with AI', target: ['Sticky note', 'button'] },
    ],
  },
];

const CARD = (big, small, kicker) => `<!doctype html><html><head><style>
@font-face { font-family: "Copernicus Trial"; font-weight: 700; src: url("file://${root}/src/styles/ds/fonts/CopernicusTrial-Bold-BF6616045097aac.ttf"); }
body { margin:0; height:${H}px; display:flex; align-items:center; justify-content:center; background: rgb(252,248,236); font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: rgb(0,35,65); }
.k { font-size: 14px; letter-spacing: .12em; text-transform: uppercase; color: rgb(93,114,136); font-weight: 600; }
h1 { font-family: "Copernicus Trial", Georgia, serif; font-size: 64px; letter-spacing: -0.02em; margin: 14px 0 16px; }
p { font-size: 20px; color: rgb(93,114,136); margin: 0; max-width: 760px; line-height: 1.5; }
.wrap { text-align: center; display:flex; flex-direction:column; align-items:center; animation: in 500ms ease both; }
@keyframes in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
</style></head><body><div class="wrap"><div class="k">${kicker}</div><h1>${big}</h1><p>${small}</p></div></body></html>`;

const OVERLAY = `
(() => {
  if (document.getElementById('tour-cursor')) return;
  const st = document.createElement('style');
  st.textContent = \`
  #tour-cursor { position: absolute; z-index: 99999; width: 22px; height: 22px; pointer-events: none; left: 720px; top: 480px;
    transition: left 900ms cubic-bezier(.4,.1,.2,1), top 900ms cubic-bezier(.4,.1,.2,1); }
  #tour-cursor svg { width: 22px; height: 22px; filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
  .tour-ring { position: absolute; z-index: 99998; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 999px;
    border: 3px solid rgba(255,103,19,.9); pointer-events: none; animation: tour-ring 700ms ease-out forwards; }
  @keyframes tour-ring { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.4); opacity: 0; } }
  .tour-hl { outline: 3px solid rgba(255,103,19,.85) !important; outline-offset: 3px !important; border-radius: 8px; transition: outline-color 300ms; }
  #tour-label { position: fixed; z-index: 99999; left: 24px; bottom: 22px; display: flex; align-items: center; gap: 12px; padding: 10px 16px 10px 12px;
    border-radius: 999px; background: rgba(0,35,65,.94); color: rgb(255,252,242); font: 600 15px/1.2 system-ui, -apple-system, sans-serif;
    box-shadow: 0 8px 24px rgba(0,0,0,.25); }
  #tour-label .sec { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; background: #ff6713; color: #fff; padding: 4px 9px; border-radius: 999px; }
  #tour-label .n { opacity: .6; font-weight: 500; font-size: 13px; }
  \`;
  document.head.appendChild(st);
  const c = document.createElement('div');
  c.id = 'tour-cursor';
  c.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 2.5l15 9.2-6.6 1.4 3.9 7.4-3 1.6-3.9-7.5L4 19.5z" fill="#fff" stroke="#002341" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.appendChild(c);
  const l = document.createElement('div');
  l.id = 'tour-label';
  document.body.appendChild(l);
})();
`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function scrollTo(page, y, ms) {
  await page.evaluate(async ({ y, ms }) => {
    const start = window.scrollY, d = y - start, t0 = performance.now();
    await new Promise((res) => {
      const step = (t) => {
        const k = Math.min(1, (t - t0) / ms);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        window.scrollTo(0, start + d * e);
        k < 1 ? requestAnimationFrame(step) : res();
      };
      requestAnimationFrame(step);
    });
  }, { y, ms });
}

async function findTarget(page, id, target) {
  const [text, kind] = target;
  const scope = page.locator('#' + id);
  let loc;
  if (kind === 'row-switch') {
    // The switch on the row whose name holds the text.
    loc = scope.locator('.brow, .rule').filter({ hasText: text }).first().locator('.switch');
  } else if (kind === 'button') {
    loc = scope.locator('button').filter({ hasText: text }).last();
  } else if (kind === 'primary') {
    loc = scope.locator('.fv-btn.primary, .sv-btn.primary, .btn.primary').filter({ hasText: text }).last();
  } else if (kind === 'item') {
    loc = scope.locator('.menu .item').filter({ hasText: text }).first();
  } else if (kind === 'b') {
    loc = scope.locator('.lq-newitem').filter({ hasText: text }).first();
  } else {
    loc = scope.getByText(text, { exact: false }).first();
  }
  return loc;
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    recordVideo: { dir: outDir, size: { width: W, height: H } },
  });
  const page = await context.newPage();

  await page.setContent(CARD('Buckets, class rules and many classes', 'Mockups of the admin page, the instructor view and the student view. No code has changed yet.', 'Collage-Team · design walkthrough'));
  await sleep(3200);

  for (const part of PARTS) {
    await page.setContent(CARD(part.section, part.blurb, `${part.steps.length} screens`));
    await sleep(2600);
    await page.goto('file://' + path.join(root, part.file));
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(OVERLAY);
    let n = 0;
    for (const step of part.steps) {
      n += 1;
      const box = await page.locator('#' + step.id).boundingBox();
      const top = await page.evaluate(() => window.scrollY) + box.y;
      await page.evaluate(({ sec, title, n, total, sel, id }) => {
        document.getElementById('tour-label').innerHTML = `<span class="sec">${sec}</span>${title}<span class="n">${n} / ${total}</span>`;
        document.querySelectorAll('.tour-hl').forEach((e) => e.classList.remove('tour-hl'));
        // Only the screen being shown is at full strength.
        document.querySelectorAll(sel).forEach((e) => {
          e.style.transition = 'opacity 500ms ease';
          e.style.opacity = e.id === id ? '1' : '0.12';
        });
      }, { sec: part.section, title: step.title, n, total: part.steps.length, sel: part.sel, id: step.id });
      await scrollTo(page, Math.max(0, top), n === 1 ? 300 : 1100);
      await sleep(1400);

      // Point at the control the screen is about.
      const loc = await findTarget(page, step.id, step.target);
      const tb = await loc.boundingBox().catch(() => null);
      if (tb) {
        const sy = await page.evaluate(() => window.scrollY);
        // Keep the target on screen when the figure is taller than the window.
        if (tb.y + tb.height > H - 90) {
          await scrollTo(page, sy + (tb.y + tb.height - (H - 140)), 700);
          await sleep(200);
        }
        const tb2 = await loc.boundingBox();
        const sy2 = await page.evaluate(() => window.scrollY);
        const x = tb2.x + Math.min(tb2.width * 0.5, 60);
        const y = tb2.y + sy2 + tb2.height * 0.55;
        await page.evaluate(({ x, y }) => {
          const c = document.getElementById('tour-cursor');
          c.style.left = x + 'px';
          c.style.top = y + 'px';
        }, { x, y });
        await sleep(1000);
        await page.evaluate(({ x, y }) => {
          const r = document.createElement('div');
          r.className = 'tour-ring';
          r.style.left = x + 'px';
          r.style.top = y + 'px';
          document.body.appendChild(r);
          setTimeout(() => r.remove(), 800);
        }, { x, y });
        await loc.evaluate((el) => el.classList.add('tour-hl'));
      } else {
        console.log('no target for', step.id, step.target);
      }
      await sleep(2300);

      // Show the rest of a tall screen.
      const after = await page.locator('#' + step.id).boundingBox();
      if (after.y + after.height > H + 4) {
        const sy = await page.evaluate(() => window.scrollY);
        await scrollTo(page, sy + (after.y + after.height - H) + 10, 1200);
        await sleep(1300);
      }
    }
  }

  await page.setContent(CARD('Next', 'Decide which comes first: Phase 0 (stop data loss when teams are re-formed) or more design.', 'End of walkthrough'));
  await sleep(3000);

  const video = page.video();
  await context.close();
  const p = await video.path();
  fs.renameSync(p, path.join(outDir, 'walkthrough.webm'));
  await browser.close();
  console.log('saved', path.join(outDir, 'walkthrough.webm'));
})();
