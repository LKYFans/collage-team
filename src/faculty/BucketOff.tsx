"use client";

// What staff see when they open an activity whose bucket the class no longer
// has: what it was and what was recorded, and nothing to change. Switching
// the bucket back on brings back its own page, with everything as it was.

import type { Activity } from "@/checkins/types";
import { TYPE_LABEL } from "@/checkins/types";
import type { BucketDef } from "@/buckets/types";
import type { ActivityStat } from "./model";
import { FIcon } from "./icons";

export function BucketOff({
  activity,
  bucket,
  stat,
  onBack,
}: {
  activity: Activity;
  bucket: BucketDef;
  stat: ActivityStat | undefined;
  onBack: () => void;
}) {
  return (
    <div className="fv-panel">
      <div className="fv-topbar">
        <button type="button" className="fv-back" aria-label="Back to activities" onClick={onBack}>
          <FIcon name="chevronLeft" size={18} />
        </button>
        <span className="fv-sub">
          {TYPE_LABEL[activity.type]} · {activity.title}
        </span>
      </div>
      <div className="fv-scroll">
        <div className="fv-card" style={{ padding: 16, maxWidth: "64ch" }} role="status">
          <div className="fv-eyebrow">{bucket.label} is off for this class</div>
          <h1 className="fv-h1" style={{ marginTop: 6 }}>
            {activity.title}
          </h1>
          <p className="fv-sub" style={{ marginTop: 8, lineHeight: 1.6 }}>
            Nothing has been deleted. Its work and grades are kept, grades already given still count
            in the gradebook and the export, and students no longer see it to work on. It can't be
            changed while {bucket.label} is off. Switching {bucket.label} back on, from the admin
            page, brings this page back as it was.
          </p>
          {stat ? (
            <p className="fv-sub fv-num" style={{ marginTop: 8 }}>
              {stat.caption}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
