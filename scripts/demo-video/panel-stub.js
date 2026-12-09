// Loaded into Collage Capture's real panel.html ahead of panel.js when the
// demo video's stage shows it as the extension popup (see stage.cjs). The
// panel talks to its background worker through chrome.runtime.sendMessage;
// here the stage's stand-in answers (src/demo-video/extensionStandIn.ts).
// Its "Review chats in Collage" link opens Collage's Add chats in the stage's
// other tab instead of a new window.
window.chrome = {
  runtime: { sendMessage: (req) => window.parent.__demoExtension.panel(req) },
  permissions: { request: async () => true },
};
document.addEventListener(
  "click",
  (e) => {
    const link = e.target instanceof Element ? e.target.closest("#origin-link") : null;
    if (!link) return;
    e.preventDefault();
    window.parent.__demo.openImport();
  },
  true,
);
