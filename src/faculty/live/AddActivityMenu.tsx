"use client";

// "+ Activity" on the Activities screen: work students hand in, live
// questions, a team evaluation, or a video submission. Closes on a pick, a
// click elsewhere, or Escape.
//
// What "work they hand in" means depends on the course (0071). An AP 50
// course makes a Combo from its first entry, as it always has, and offers an
// Assignment beside it; any other course makes an Assignment, and Combo,
// Challenge, Skills and Amplify are not offered anywhere. The list of types
// comes in as `offered` (offeredTypes), so this menu decides nothing about
// which course may have what.
//
// The "AP 50 course" box sits at the foot of the menu, for the owner: there is
// no course settings screen, and this is the one place where what it changes
// is on screen as it changes. Ticking it does not close the menu, so the
// entries it adds appear under the instructor's eye.

import { useEffect, useRef, useState } from "react";
import { TYPE_ACCENT, type ActivityType } from "@/checkins/types";
import { Ic } from "@/live/ui";

interface Props {
  disabled: boolean;
  title?: string;
  /** The types this course may make (offeredTypes). */
  offered: readonly ActivityType[];
  onPick: (type: ActivityType) => void;
  /** The owner's "AP 50 course" box. Absent for anyone else. */
  ap50?: {
    checked: boolean;
    /** Why it cannot be unticked, when it cannot. */
    lockedWhy: string | null;
    busy: boolean;
    onChange: (next: boolean) => void;
  };
}

export function AddActivityMenu({ disabled, title, offered, onPick, ap50 }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const pick = (type: ActivityType) => {
    setOpen(false);
    onPick(type);
  };
  const has = (t: ActivityType) => offered.includes(t);
  const boxLocked = !!ap50 && (ap50.busy || (ap50.checked && !!ap50.lockedWhy));

  return (
    <div ref={box} style={{ position: "relative" }}>
      <button
        type="button"
        className="fv-btn primary sm"
        disabled={disabled}
        title={title}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
      >
        <Ic name="add" size={15} />
        Activity
      </button>
      {open ? (
        <div className="lq-fac lq-newmenu" role="menu">
          {has("combo") ? (
            <button type="button" role="menuitem" className="lq-newitem" onClick={() => pick("combo")}>
              <span className="lq-newicon">
                <Ic name="assignment" size={18} />
              </span>
              <span>
                <b>Activity</b>
                <span className="fv-sub">Work they hand in</span>
              </span>
            </button>
          ) : null}
          {has("upload") ? (
            <button type="button" role="menuitem" className="lq-newitem" onClick={() => pick("upload")}>
              <span className="lq-newicon" style={{ background: "#d1fae5", color: TYPE_ACCENT.upload }}>
                <Ic name="file" size={18} />
              </span>
              <span>
                <b>Assignment</b>
                <span className="fv-sub">Each student hands in a file</span>
              </span>
            </button>
          ) : null}
          <button type="button" role="menuitem" className="lq-newitem" onClick={() => pick("live")}>
            <span className="lq-newicon team">
              <Ic name="groups" size={18} />
            </span>
            <span>
              <b>Live questions</b>
              <span className="fv-sub">On their own, then as teams</span>
            </span>
          </button>
          <button type="button" role="menuitem" className="lq-newitem" onClick={() => pick("teameval")}>
            <span className="lq-newicon eval">
              <Ic name="star" size={18} />
            </span>
            <span>
              <b>Team evaluation</b>
              <span className="fv-sub">Rate self and teammates</span>
            </span>
          </button>
          <button type="button" role="menuitem" className="lq-newitem" onClick={() => pick("video")}>
            <span className="lq-newicon" style={{ background: "#fce7f3", color: TYPE_ACCENT.video }}>
              <Ic name="upload" size={18} />
            </span>
            <span>
              <b>Video submission</b>
              <span className="fv-sub">One per team or per student</span>
            </span>
          </button>
          {ap50 ? (
            <>
              <div className="lq-newsep" role="separator" />
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={ap50.checked}
                className="lq-newitem lq-newcheck"
                disabled={boxLocked}
                title={ap50.checked && ap50.lockedWhy ? ap50.lockedWhy : undefined}
                onClick={() => ap50.onChange(!ap50.checked)}
              >
                <span className={`lq-newbox${ap50.checked ? " on" : ""}`} aria-hidden="true">
                  {ap50.checked ? <Ic name="check" size={13} /> : null}
                </span>
                <span>
                  <b>AP 50 course</b>
                  <span className="fv-sub">
                    {ap50.checked && ap50.lockedWhy
                      ? ap50.lockedWhy
                      : "Adds the Combo, Challenge, Skills and Amplify activity types"}
                  </span>
                </span>
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
