"use client";

// TFs and sections: the section's teaching staff as a table on the left,
// course-wide permissions on the right — the faculty mockup's layout.
//
// One row per TF, with the sections they lead (0069), how many students
// those hold, and what is waiting to be graded. A TF put on no section is on
// the whole course. Which sections a TF leads decides what they are shown
// first, never what they may see: every TF reads the whole course.
//
// The permissions are course-wide, never per person — they live on the course
// row, so every TF on AP50 gets the same two answers.
//
// ADDING SOMEBODY HERE IS AN INVITATION, not an enrolment (0032). The row is
// real and it is hers, but it carries no account until the person holding that
// address signs in and accepts it. Which means every row on this list is in one
// of three states and she has to be able to tell them apart: joined, waiting on
// a person who has not answered, or turned down — because the last two look
// identical from here otherwise, and the difference is whether there is anybody
// to wait for.

import { useEffect, useMemo, useRef, useState } from "react";
import { isSupportedRosterFile, parseRoster } from "@/checkins/rosterImport";
import { removeStudentWithStorage } from "@/checkins/purge";
import type { CourseTF } from "@/checkins/types";
import { listDeclinedTFInvitations } from "@/checkins/invites";
import { addTF, addTFs, countWorkForStudent, removeTF, setTFPermissions, setTFSections } from "./facultyData";
import { SectionsPanel } from "./SectionsPanel";
import { InviteCodeCard } from "./InviteCodeCard";
import { FAvatar, FIcon } from "./icons";
import { FacultyError, type FacultyData } from "./FacultyApp";

const EMAIL_ONLY = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * "s.marchetti@fas.harvard.edu" -> "S Marchetti".
 *
 * Someone adding a TF usually has only the address to hand. Storing that as the
 * name puts a login string on the roster row and two meaningless letters in the
 * avatar, so make a readable name out of the local part and tell the user which
 * one we picked.
 */
function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? email;
  const words = local
    .split(/[._+-]+/)
    .filter((w) => w.length > 0 && !/^\d+$/.test(w));
  if (!words.length) return email;
  return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}

/** parseRoster hands back the address itself when a line is nothing else. */
function displayName(name: string, email?: string): string {
  if (EMAIL_ONLY.test(name)) return nameFromEmail(name);
  return name || (email ? nameFromEmail(email) : name);
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function TFsScreen(props: {
  data: FacultyData;
  onChanged: () => void;
  onError: (e: unknown) => void;
}): JSX.Element {
  const { data, onChanged, onError } = props;
  const { course, tfs, roster } = data;

  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [email, setEmail] = useState("");
  /** Two clicks to remove: window.confirm is suppressed in this app. */
  const [armed, setArmed] = useState<string | null>(null);
  /** The add-one row, opened from the header; always open while nobody is listed. */
  const [adding, setAdding] = useState(false);
  const addBox = useRef<HTMLInputElement | null>(null);
  const file = useRef<HTMLInputElement | null>(null);

  // The course row in FacultyData is read once when the app loads, so a
  // permission write is not reflected by the next refresh. Hold what we wrote
  // until the props do change, otherwise the switch appears not to move.
  const [gradeOv, setGradeOv] = useState<boolean | null>(null);
  const [checkinOv, setCheckinOv] = useState<boolean | null>(null);
  const [releaseOv, setReleaseOv] = useState<boolean | null>(null);
  useEffect(() => setGradeOv(null), [course.tf_can_grade]);
  useEffect(() => setCheckinOv(null), [course.tf_can_checkin]);
  useEffect(() => setReleaseOv(null), [course.tf_can_release]);

  const grading = gradeOv ?? course.tf_can_grade;
  const checkin = checkinOv ?? course.tf_can_checkin;
  // Undefined is a database without 0055, where TFs can only send for review.
  const releasing = releaseOv ?? course.tf_can_release === true;

  const nextPosition = useMemo(
    () => tfs.reduce((n, t) => Math.max(n, t.position), -1) + 1,
    [tfs],
  );

  /**
   * The rows nobody has answered yet, and which of those were turned down.
   *
   * A separate read rather than a column on the TF row: a decline is the
   * invited person's decision and they cannot write to Kelly's roster, so it is
   * recorded beside it (0032) and RLS answers only for courses she owns. Keyed
   * on the id list rather than on `tfs` so a permission toggle, which reloads
   * the whole of FacultyData, does not send the query again.
   *
   * Silent on failure. This decorates a list that is already on screen and is
   * worth nothing if it costs the screen — including on a database where 0032
   * has not been run.
   */
  const pendingKey = useMemo(
    () =>
      tfs
        .filter((t) => !t.user_id && t.email)
        .map((t) => t.id)
        .join(","),
    [tfs],
  );
  const [declined, setDeclined] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!pendingKey) {
      setDeclined(new Set());
      return;
    }
    let alive = true;
    listDeclinedTFInvitations(pendingKey.split(","))
      .then((s) => {
        if (alive) setDeclined(s);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [pendingKey]);

  const fail = (e: unknown) => {
    setError(String((e as Error)?.message ?? e));
    onError(e);
  };

  /** Re-uploading the same file should not double the roster. */
  const isKnown = (name: string, mail?: string) =>
    tfs.some((t) =>
      mail && t.email ? t.email === mail.toLowerCase() : t.name.toLowerCase() === name.toLowerCase(),
    );

  /**
   * A TF must not also be a student on their own course — they would be marking
   * their own work, and at sign-in the TF list wins anyway (RoleRouter claims
   * the TF row and returns "tf" before it ever reaches claimStudentRows), so
   * the student row would be left unclaimed on a team, ungraded, with nothing
   * able to hand in against it. Adding them here is the moment to clear it.
   *
   * Work is the line, because removing a roster row is not reversible:
   * check_in_results cascades from it and takes their PDFs and audio. An empty
   * row is a mistyped name and goes quietly; a row with submissions is somebody
   * doing the course, so that one is named and left for the instructor, who can
   * remove it on Roster and teams where the cost is shown before the click.
   *
   * Matched on email only. That is the join key the claim functions use, and a
   * shared name is not evidence of anything.
   */
  async function clearStudentRows(emails: (string | undefined)[]): Promise<string[]> {
    const wanted = new Set(
      emails.filter((e): e is string => Boolean(e)).map((e) => e.toLowerCase()),
    );
    if (!wanted.size) return [];

    const said: string[] = [];
    for (const s of roster) {
      if (!s.email || !wanted.has(s.email.toLowerCase())) continue;
      const work = await countWorkForStudent(s.id);
      if (work > 0) {
        said.push(
          `${s.name} is on the student roster too, with ${plural(work, "submission", "submissions")} — left alone.`,
        );
        continue;
      }
      await removeStudentWithStorage(s.id);
      said.push(`Took ${s.name} off the student roster.`);
    }
    return said;
  }

  async function ingest(text: string) {
    setBusy(true);
    setError(null);
    try {
      const parsed = parseRoster(text);
      const people = parsed.students
        .map((s) => ({ name: displayName(s.name, s.email), email: s.email }))
        .filter((p) => !isKnown(p.name, p.email));

      if (people.length) await addTFs(course.id, people, nextPosition);
      const cleared = people.length ? await clearStudentRows(people.map((p) => p.email)) : [];

      const skipped = parsed.students.length - people.length;
      const parts = [
        people.length
          ? `Invited ${plural(people.length, "TF", "TFs")} — each joins when they accept.`
          : "No new TFs in that file.",
        skipped ? `${skipped} already on the roster.` : "",
        ...cleared,
        ...parsed.warnings,
      ].filter(Boolean);
      setNote(parts.join(" "));
      if (people.length) onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function takeFile(f: File | null | undefined) {
    if (!f) return;
    if (!isSupportedRosterFile(f.name)) {
      setNote(`${f.name} is not a text roster — export it as .csv and try again.`);
      return;
    }
    try {
      await ingest(await f.text());
    } catch (e) {
      fail(e);
    }
  }

  async function addOne() {
    const raw = email.trim();
    if (!raw) return;
    setBusy(true);
    setError(null);
    try {
      // Reuse the roster parser so "Ada Lovelace <ada@x.edu>" works here too —
      // but not for a bare address, which is the normal thing to put in a box
      // labelled "Add one by email". parseRoster drops it ("Skipped 1 row with
      // no name"), because for a STUDENT import a nameless row is a bad row;
      // here the address is the whole point and nameFromEmail exists for it.
      const one = EMAIL_ONLY.test(raw)
        ? { name: nameFromEmail(raw), email: raw }
        : parseRoster(raw).students[0];
      if (!one) {
        setNote("That did not look like a name or an email address.");
        return;
      }
      const name = displayName(one.name, one.email);
      if (isKnown(name, one.email)) {
        setNote(`${one.email ?? name} is already on the roster.`);
        return;
      }
      await addTF(course.id, { name, email: one.email ?? null }, nextPosition);
      const cleared = await clearStudentRows([one.email]);
      setEmail("");
      setNote(
        [
          one.email
            ? `Invited ${name} (${one.email}).`
            : `Added ${name} with no address, so nothing was sent.`,
          ...cleared,
        ].join(" "),
      );
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function drop(tf: CourseTF) {
    setArmed(null);
    setBusy(true);
    setError(null);
    try {
      await removeTF(tf.id);
      setNote(`Removed ${tf.name}.`);
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function setPerm(key: "tf_can_grade" | "tf_can_checkin" | "tf_can_release", next: boolean) {
    const hold = { tf_can_grade: setGradeOv, tf_can_checkin: setCheckinOv, tf_can_release: setReleaseOv }[key];
    hold(next);
    setError(null);
    try {
      await setTFPermissions(course.id, { [key]: next });
      onChanged();
    } catch (e) {
      // Put the switch back where it was; the write never landed.
      hold(null);
      fail(e);
    }
  }

  const permRow = (label: string, description: string, on: boolean, toggle: () => void) => (
    <div className="fv-permrow">
      <span className="fv-opttext">
        <span className="fv-opttitle">{label}</span>
        <span className="fv-optdesc">{description}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        className={`fv-switch${on ? " on" : ""}`}
        onClick={toggle}
      />
    </div>
  );

  const section = course.code ?? course.name;
  /** Bumped by the header's Add section button; the Sections card's name box takes the cursor. */
  const [sectionAsk, setSectionAsk] = useState(0);
  const sections = data.sections ?? null;
  const known = new Set((sections ?? []).map((s) => s.id));
  /** The sections this TF leads that the course still has. */
  const ledBy = (tf: CourseTF) => (tf.section_ids ?? []).filter((id) => known.has(id));
  const studentsOf = (tf: CourseTF) => {
    const led = ledBy(tf);
    return led.length ? roster.filter((s) => s.section_id && led.includes(s.section_id)).length : roster.length;
  };

  async function toggleSection(tf: CourseTF, sectionId: string) {
    const led = ledBy(tf);
    setBusy(true);
    setError(null);
    try {
      await setTFSections(tf.id, led.includes(sectionId) ? led.filter((id) => id !== sectionId) : [...led, sectionId]);
      onChanged();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  // The same number the sidebar puts beside Activities: hand-ins waiting for a
  // mark, across every activity in this section.
  let toGrade = 0;
  for (const s of data.stats.values()) toGrade += s.waiting;
  /** The add-one row is open: asked for, or there is nobody yet to list. */
  const addOpen = adding || tfs.length === 0;

  const statusOf = (tf: CourseTF): { label: string; title: string; tone?: string } => {
    if (tf.user_id) return { label: "Joined", title: "Signed in and accepted.", tone: "var(--fv-emerald)" };
    if (!tf.email) {
      return {
        label: "No address",
        title: "There is no address here to invite. Remove this row and add them by email.",
        tone: "var(--fv-amber)",
      };
    }
    if (declined.has(tf.id)) {
      return {
        label: "Declined",
        title: `${tf.email} turned this down. Remove the row and add them again to ask a second time, or send them the code.`,
        tone: "var(--fv-amber)",
      };
    }
    return {
      label: "Invited",
      title: `Invited. ${tf.email} sees it the next time they sign in, and joins when they accept — they do not need the code.`,
    };
  };

  return (
    <div className="fv-panel">
      <div className="fv-head">
        <div>
          <h1 className="fv-h1">TFs and sections</h1>
        </div>
        <div style={{ flex: 1 }} />
        <div className="fv-headbtns">
          <button
            type="button"
            className="fv-btn outline"
            disabled={busy}
            onClick={() => file.current?.click()}
          >
            Upload a TF roster
          </button>
          {/* Teams are only formed inside a section, so making one is a
              first step here, not something to find in a side card. */}
          <button type="button" className="fv-btn outline" onClick={() => setSectionAsk((n) => n + 1)}>
            <FIcon name="add" size={15} />
            Add section
          </button>
          <button
            type="button"
            className="fv-btn primary"
            aria-expanded={addOpen}
            onClick={() => {
              setAdding(true);
              // After the row is drawn: the box is the point of the press.
              requestAnimationFrame(() => addBox.current?.focus());
            }}
          >
            <FIcon name="add" size={15} />
            Add TF
          </button>
        </div>
      </div>

      <FacultyError error={error} onClear={() => setError(null)} />

      <input
        ref={file}
        type="file"
        accept=".csv,.tsv,.txt"
        style={{ display: "none" }}
        onChange={(e) => {
          void takeFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      <div className="fv-scroll">
        <div className="fv-tf-grid">
          {/* The whole card takes a dropped roster, the way the drop zone it
              replaced did — the header button is the same file picker. */}
          <section
            className={`fv-card fv-tablecard${over ? " over" : ""}`}
            aria-label={`Teaching staff for ${section}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void takeFile(e.dataTransfer.files?.[0]);
            }}
          >
            <table className="fv-list">
              <thead>
                <tr>
                  <th scope="col">Section</th>
                  <th scope="col">Led by</th>
                  <th scope="col">Status</th>
                  <th scope="col">Students</th>
                  <th scope="col">To grade</th>
                  <th scope="col">
                    <span className="fv-vh">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tfs.map((tf) => {
                  const st = statusOf(tf);
                  return (
                    <tr key={tf.id}>
                      <td className="strong">
                        {sections?.length ? (
                          <span className="fv-tfsecs" role="group" aria-label={`Sections ${tf.name} leads`}>
                            {sections.map((sec) => {
                              const on = ledBy(tf).includes(sec.id);
                              return (
                                <button
                                  key={sec.id}
                                  type="button"
                                  aria-pressed={on}
                                  className={`fv-tfsec${on ? " on" : ""}`}
                                  disabled={busy}
                                  title={on ? `Take ${tf.name} off ${sec.name}` : `Put ${tf.name} on ${sec.name}`}
                                  onClick={() => void toggleSection(tf, sec.id)}
                                >
                                  {sec.name}
                                </button>
                              );
                            })}
                          </span>
                        ) : (
                          section
                        )}
                      </td>
                      <td>
                        <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                          <FAvatar name={tf.name} tint={tf.avatar_tint} size={26} />
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: "block", fontWeight: 600 }}>{tf.name}</span>
                            <span
                              style={{
                                display: "block",
                                fontSize: "var(--fv-2xs)",
                                color: "var(--fv-muted)",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                maxWidth: 240,
                              }}
                            >
                              {tf.email ?? "No address — they cannot sign in"}
                            </span>
                          </span>
                        </span>
                      </td>
                      {/* Adding them does not let them in; accepting does.
                          Without saying so there is no telling "has not got
                          round to it" from "said no" — the same silence, and
                          opposite problems. */}
                      <td>
                        <span className="fv-badge" style={{ color: st.tone }} title={st.title}>
                          {st.label.toLowerCase()}
                        </span>
                      </td>
                      <td className="num" title={ledBy(tf).length ? "Students in the sections they lead" : "On no section, so the whole course"}>
                        {studentsOf(tf)}
                      </td>
                      <td className="num">{toGrade}</td>
                      <td className="end">
                        {armed === tf.id ? (
                          <button
                            type="button"
                            className="fv-btn sm"
                            style={{ height: 24, padding: "0 8px", color: "var(--fv-destructive)" }}
                            disabled={busy}
                            onClick={() => void drop(tf)}
                            onBlur={() => setArmed(null)}
                          >
                            Remove?
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="fv-iconbtn"
                            style={{ width: 24, height: 24 }}
                            aria-label={`Remove ${tf.name}`}
                            disabled={busy}
                            onClick={() => setArmed(tf.id)}
                          >
                            <FIcon name="close" size={15} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {tfs.length === 0 ? (
                  <tr>
                    <td className="strong">{section}</td>
                    <td colSpan={2} style={{ color: "var(--fv-muted)" }}>
                      No teaching fellows yet
                    </td>
                    <td className="num">{roster.length}</td>
                    <td className="num">{toGrade}</td>
                    <td />
                  </tr>
                ) : null}
              </tbody>
            </table>

            <div className="fv-tfadd">
              {addOpen ? (
                <div style={{ display: "flex", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
                  <span style={{ flex: 1, minWidth: 200 }}>
                    <input
                      ref={addBox}
                      className="fv-in"
                      placeholder="Add one by email"
                      aria-label="Add one TF by email"
                      value={email}
                      disabled={busy}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void addOne();
                        if (e.key === "Escape" && tfs.length) {
                          setAdding(false);
                          setEmail("");
                        }
                      }}
                    />
                  </span>
                  <button
                    type="button"
                    className="fv-btn primary sm"
                    disabled={busy || !email.trim()}
                    onClick={() => void addOne()}
                  >
                    Add
                  </button>
                  {tfs.length ? (
                    <button
                      type="button"
                      className="fv-btn ghost sm"
                      disabled={busy}
                      onClick={() => {
                        setAdding(false);
                        setEmail("");
                      }}
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
              ) : null}
              <div className="fv-sub" style={{ marginTop: addOpen ? 8 : 0, lineHeight: 1.5 }}>
                Drop a <strong>.csv</strong> of names and emails here to invite several.
                {sections?.length ? " Press a section to put a TF on it." : ""}
              </div>
              {note ? (
                <div className="fv-sub fv-note" role="status">
                  {note}
                </div>
              ) : null}
            </div>
          </section>

          <div className="fv-tf-side">
            {sections ? (
              <SectionsPanel
                courseId={course.id}
                sections={sections}
                roster={roster}
                tfs={tfs}
                onChanged={onChanged}
                onError={onError}
                focusKey={sectionAsk}
              />
            ) : sectionAsk ? (
              // A database without 0069 has nowhere to keep a section.
              <div className="fv-card fv-cardpad" role="alert" style={{ marginBottom: 14 }}>
                <div className="fv-eyebrow">Sections</div>
                <div className="fv-sub" style={{ marginTop: 6, lineHeight: 1.5 }}>
                  Sections are not set up on this database yet. Run
                  supabase/migrations/0069_sections.sql in the Supabase SQL editor, then reload.
                </div>
              </div>
            ) : null}

            <section className="fv-card fv-cardpad" aria-labelledby="fv-perm-h">
              <div className="fv-eyebrow" id="fv-perm-h">
                Permissions
              </div>
              <div className="fv-sub" style={{ marginTop: 6, marginBottom: 6, lineHeight: 1.5 }}>
                Applies to every TF on this course.
              </div>

              {permRow(
                "Grading",
                "Score submissions and edit rubrics.",
                grading,
                () => void setPerm("tf_can_grade", !grading),
              )}
              {grading
                ? permRow(
                    "Release grades",
                    "Off: you release from Review.",
                    releasing,
                    () => void setPerm("tf_can_release", !releasing),
                  )
                : null}
              {permRow(
                "Check-in",
                "Post check-ins and set the live week.",
                checkin,
                () => void setPerm("tf_can_checkin", !checkin),
              )}
            </section>

            {/* The code admits somebody already on the list beside it, to
                exactly what the switches above allow. This whole screen is
                owner-only (FacultyApp gates it on can.manageTFs). */}
            <InviteCodeCard
              courseId={course.id}
              courseName={course.name}
              section={course.code}
              kind="tf"
              waiting={tfs.filter((t) => !t.user_id).length}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
