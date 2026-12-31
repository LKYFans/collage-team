// Makes the secret that lets the app's server, and nobody else, record a
// student's Claude prompts and replies in the ledger (migration 0074). The
// server keeps the secret; the database keeps only its SHA-256.
//
//   node scripts/ledger-secret.mjs
//
// Run it again to replace the secret: the last pair to be put in both places is
// the one that works.
import { createHash, randomBytes } from "node:crypto";

const secret = randomBytes(32).toString("hex");
const digest = createHash("sha256").update(secret).digest("hex");

console.log(`1. In the server's environment (Vercel → Settings → Environment Variables), then redeploy:

LEDGER_SERVER_SECRET=${secret}

2. In Supabase → SQL Editor:

insert into ledger_server_key (digest) values ('${digest}')
on conflict (only_row) do update set digest = excluded.digest;
`);
