"use client";

/**
 * What an instructor sees before they have a class.
 *
 * Classes are set up by a platform admin, for the instructor's email, with
 * the buckets and class rules the class needs (0069). Until one is made for
 * this account there is nothing to teach and nothing to make here, so the
 * screen says whose email the admin needs and offers to look again.
 */
export function WaitingForClass({
  account,
  checking,
  onCheck,
  onStudentView,
  onSignOut,
}: {
  account?: string;
  checking: boolean;
  onCheck: () => void;
  /** Present when this account is also a student somewhere. */
  onStudentView?: () => void;
  onSignOut?: () => Promise<void>;
}) {
  return (
    <div className="fv">
      <div className="fv-main">
        <div className="fv-panel" id="fv-waiting">
          <h1 className="fv-h1">Your class is being set up</h1>
          <p className="fv-sub" style={{ marginTop: 8, maxWidth: "60ch", lineHeight: 1.6 }}>
            Classes are set up by your platform admin. When they have made yours for{" "}
            <strong>{account ?? "this account"}</strong>, it opens here with everything it needs.
          </p>
          <p className="fv-sub" style={{ marginTop: 8, maxWidth: "60ch", lineHeight: 1.6 }}>
            If they used a different email, sign in with that one, or send them this one.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 18 }}>
            <button type="button" className="fv-btn primary" onClick={onCheck} disabled={checking}>
              {checking ? "Checking…" : "Check again"}
            </button>
            {onStudentView ? (
              <button type="button" className="fv-btn outline" onClick={onStudentView}>
                Open my student view
              </button>
            ) : null}
            {onSignOut ? (
              <button type="button" className="fv-btn outline" onClick={() => void onSignOut()}>
                Sign out
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
