// Which build this is: baked into the page and into /api/version alike, so a
// tab left open across a deploy can tell it's behind (src/lib/newerBuild.ts).
// Vercel's commit sha, not a timestamp: the config can be read more than once
// in a build, and the page and the server have to get the same string. "dev"
// where there's no sha, and then the check never fires.
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "dev";

// The demo video's recording build (scripts/demo-video): Projects and the
// team sets read in-memory stand-ins instead of Supabase, the assistant answers
// from a stand-in instead of the model, and the dev indicator stays off the
// frame. Never set on a deploy.
const DEMO_VIDEO = process.env.COLLAGE_DEMO_VIDEO === "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_BUILD_ID: BUILD_ID },
  // Next 16 writes an AGENTS.md/CLAUDE.md into the repo on every `next dev`.
  // This app is three client pages on top of Supabase; nothing here needs
  // the framework's guidance, and the repo's own rules live in ~/.claude.
  agentRules: false,
  // A second dev server (scripts/dev-local.sh, against a local Supabase) needs
  // its own build folder: Next locks the one a running server is using.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  ...(DEMO_VIDEO
    ? {
        devIndicators: false,
        turbopack: {
          resolveAlias: {
            "@/projects/data": "./src/demo-video/projectsStandIn.ts",
            "@/checkins/data": "./src/demo-video/checkinsStandIn.ts",
            "@/faculty/assistant/client": "./src/demo-video/assistantStandIn.ts",
            // The ES 55 video: the teaching team's replay reads its in-memory boards.
            "@/workspace": "./src/demo-video/es55/workspaceStandIn.ts",
          },
        },
      }
    : {}),
};

export default nextConfig;
