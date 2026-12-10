import type { Metadata } from "next";

// The privacy policy the Chrome Web Store listing for Collage Capture links to
// (collage-trace: extension/store/). Public: no sign-in. Keep it true to what
// the extension and Collage do. If Add chats ever asks an AI model to sort
// chats (today it uses keyword rules, src/trace/engine/classify/rules.ts), or
// what the extension sends changes, say so here and in the store listing.

export const metadata: Metadata = {
  title: "Collage Capture privacy",
  description: "What the Collage Capture browser extension reads, keeps and sends.",
};

const UPDATED = "10 December 2026";

const page: React.CSSProperties = { maxWidth: 680, margin: "0 auto", padding: "48px 20px 80px", lineHeight: 1.6 };
const h2: React.CSSProperties = { fontSize: 18, marginTop: 32 };

export default function CapturePrivacy() {
  return (
    <main style={page}>
      <h1 style={{ fontSize: 26 }}>Collage Capture privacy</h1>
      <p>
        Collage Capture is a browser extension for students on a course that uses Collage. It adds the student&rsquo;s own
        claude.ai chats about their group project to their record on Collage, so they don&rsquo;t have to download a claude.ai
        export.
      </p>

      <h2 style={h2}>What it reads</h2>
      <ul>
        <li>
          Your claude.ai chat list and the chats in it, through the claude.ai session you are signed in with in the same
          browser. It only reads: it never sends messages, changes chats, or reads your claude.ai password.
        </li>
        <li>Only chats from the start of your course&rsquo;s term. You can change the date in its settings.</li>
      </ul>

      <h2 style={h2}>What it keeps in your browser</h2>
      <ul>
        <li>The link to your Collage account: a token, the Collage address and your Collage email.</li>
        <li>
          Your settings: how often it scans, the start date, your team&rsquo;s Claude Project, and whether that
          project&rsquo;s chats go on your record on their own.
        </li>
        <li>Chats waiting for your decision, until you decide on them in Collage or delete them on claude.ai.</li>
      </ul>
      <p>This stays in the extension&rsquo;s own storage in that browser. Removing the extension deletes it.</p>

      <h2 style={h2}>What it sends to Collage</h2>
      <ul>
        <li>
          Chats your choices allow: chats in your team&rsquo;s Claude Project while automatic recording is on (unless they
          look personal), and chats added on Collage&rsquo;s Add chats screen. For each one: its title, its messages, their
          times and ids, and the Claude Project it is in.
        </li>
        <li>After each scan: counts only (chats seen, recorded, waiting), any problem message, and its version. No titles.</li>
      </ul>
      <p>
        Chats left out never leave your browser. Collage keeps only their claude.ai id, so they stay out next time.
      </p>

      <h2 style={h2}>Who can see it</h2>
      <p>
        What was said in your recorded chats: you and your course&rsquo;s teaching team. Your teammates see each recorded
        chat&rsquo;s title and date on your team&rsquo;s Progress page, not what was said in it. Other students see nothing
        of your chats. Collage sorts chats with
        keyword rules of its own; your chats are not sent to an AI model. Collage keeps its data in a Supabase database and
        runs on Vercel. Nothing is sold, used for advertising or shared with anyone else.
      </p>

      <h2 style={h2}>How long it is kept</h2>
      <p>
        Chats stay on your record until you delete them in Collage or your course deletes its Collage records. Unlinking the
        extension stops it at once; what is already on your record stays.
      </p>

      <h2 style={h2}>Your choices</h2>
      <ul>
        <li>Switch off automatic recording, or choose a different project, in the extension&rsquo;s settings.</li>
        <li>Unlink it on Collage&rsquo;s Add chats screen or in the extension.</li>
        <li>Delete a chat from your record under Your chats in Collage.</li>
        <li>Remove the extension on your browser&rsquo;s extensions page.</li>
      </ul>

      <h2 style={h2}>Questions</h2>
      <p>Ask your course&rsquo;s teaching team.</p>

      <p style={{ marginTop: 40, fontSize: 14, opacity: 0.7 }}>Last updated {UPDATED}.</p>
    </main>
  );
}
