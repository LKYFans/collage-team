// A page that stands in for a student's Claude tab: a long text-heavy chat with
// an artifact beside it, about as much on screen as claude.ai has. A script
// drives it by calling window.say(text), which adds a message, and window.idle(),
// a blinking cursor and nothing else.
//
// Coloured marks say which moment a picture is of: window.mark("rgb(200, 0, 0)")
// fills the strip across the top, so a kept picture can be read by its colour
// without reading its words.
export const CLAUDE_TAB = "Verify Claude tab";

const PARAGRAPHS = [
  "A Warren truss spreads the load along the diagonals, so each member is either in tension or in compression and none of them bends. For an 80 cm span in balsa, keep the panels close to square and the diagonals near 60 degrees.",
  "The weak point is almost always a joint, not a stick. Lap each joint with a thin gusset on both sides and leave it clamped overnight before you load it.",
  "To hold 12 kg you want a safety factor of about two, so design for 240 N at midspan. With eight panels the top chord carries roughly 300 N in compression, and buckling, not crushing, sets the size of the stick.",
  "Here is a table you can paste into the report. Member, length in mm, force in N, area in square mm, and the stress in each one compared with what balsa can take.",
];

export const claudeTabHtml = `<!doctype html><meta charset="utf-8"><title>${CLAUDE_TAB}</title>
<style>
  body { margin: 0; height: 100vh; display: grid; grid-template: 18px 1fr / 240px 1fr 1fr; font: 15px/1.6 Georgia, serif; color: #222; background: #faf9f5; }
  #mark { grid-column: 1 / -1; }
  nav { padding: 14px; background: #f0eee6; font: 14px/2.1 sans-serif; overflow: hidden; }
  main, aside { padding: 18px 26px; overflow: hidden; }
  main { display: flex; flex-direction: column; justify-content: flex-end; }
  main p.me { background: #f0eee6; border-radius: 10px; padding: 8px 12px; }
  aside { border-left: 1px solid #ddd; background: #fff; }
  pre { font: 13px/1.5 monospace; }
  .caret { display: inline-block; width: 2px; height: 18px; background: #222; animation: b 1s steps(2) infinite; }
  @keyframes b { 50% { opacity: 0; } }
</style>
<div id="mark"></div>
<nav>${Array.from({ length: 24 }, (_, i) => `<div>Bridge question ${i + 1}: joints and loads</div>`).join("")}</nav>
<main id="chat">${PARAGRAPHS.map((p, i) => `<p class="${i % 2 ? "" : "me"}">${p}</p>`).join("").repeat(2)}<p>Reply to Claude <span class="caret"></span></p></main>
<aside><h2>Truss calculator</h2><pre>${Array.from({ length: 34 }, (_, i) => `  const member${i} = { length: ${80 + i * 3}, force: ${(i * 37) % 300}, area: ${6 + (i % 5)} };`).join("\n")}</pre></aside>
<script>
  const chat = document.getElementById("chat");
  window.say = (text) => { const p = document.createElement("p"); p.textContent = text; chat.insertBefore(p, chat.lastChild); };
  window.mark = (color) => { document.getElementById("mark").style.background = color; };
</script>`;
