"use client";

import { AuthGate } from "@/checkins/AuthGate";
import { AdminApp } from "@/admin/AdminApp";
import { isSupabaseConfigured } from "@/lib/supabaseClient";
import { UpdateBar } from "@/lib/UpdateBar";
// The sign-in screen's styles; on /ck they arrive with the apps.
import "@/checkins/checkins.css";

// The admin page, behind the same sign-in as the app. Whether the account is
// a platform admin is asked of the database (is_platform_admin, 0067), and
// every read and write here is checked there again.
export default function Page() {
  if (!isSupabaseConfigured) {
    return <p style={{ padding: 24 }}>Connect the database first: see supabase/SETUP.md.</p>;
  }
  return (
    <>
      <AuthGate>
        {(session, signOut) => (
          <AdminApp
            key={session.user.id}
            uid={session.user.id}
            account={session.user.email ?? "signed in"}
            onSignOut={signOut}
          />
        )}
      </AuthGate>
      <UpdateBar />
    </>
  );
}
