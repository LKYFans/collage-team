"use client";

// Student progress (0073): every student on one page, and a page per student.
//
// The list answers "who needs a word?": how much each student has handed in,
// what's late, their grade so far and, when those buckets are on, how much
// they drafted, noted and asked the tutor. A student's page lists every item
// they can see, where it stands and how they worked on it, each one a way
// into that activity.
//
// The states and the grade are the gradebook's (progressModel.ts), so the two
// pages always agree.

import { useEffect, useMemo, useState } from "react";
import { isActive } from "@/buckets/active";
import { loadWorkCounts } from "@/work/data";
import type { WorkCount } from "@/work/types";
import type { FacultyData } from "./FacultyApp";
import { FAvatar, FIcon } from "./icons";
import { STATE_LABEL } from "./model";
import {
  BEHIND_AT,
  progressOf,
  sortProgress,
  type ProgressItem,
  type ProgressSort,
  type StudentProgress,
} from "./progressModel";

const SORTS: { id: ProgressSort; label: string }[] = [
  { id: "name", label: "Name" },
  { id: "late", label: "Most late" },
  { id: "grade", label: "Lowest grade" },
];

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** Which work columns the class has. */
interface Shows {
  work: boolean;
  tutor: boolean;
}

export function ProgressScreen({
  data,
  onOpenActivity,
}: {
  data: FacultyData;
  onOpenActivity: (activityId: string) => void;
}): JSX.Element {
  const shows: Shows = {
    work: isActive(data.buckets, "on_platform_work"),
    tutor: isActive(data.buckets, "ai_for_students"),
  };
  const wantCounts = shows.work || shows.tutor;
  const courseId = data.course.id;

  const [counts, setCounts] = useState<WorkCount[]>([]);
  const [countsFailed, setCountsFailed] = useState(false);
  useEffect(() => {
    setCounts([]);
    setCountsFailed(false);
    if (!wantCounts) return;
    let live = true;
    loadWorkCounts(courseId).then(
      (rows) => {
        if (live) setCounts(rows);
      },
      () => {
        if (live) setCountsFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [courseId, wantCounts]);

  const rows = useMemo(() => progressOf(data, counts), [data, counts]);
  const [sort, setSort] = useState<ProgressSort>("name");
  const [onlyBehind, setOnlyBehind] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // Another class, another roster.
  useEffect(() => setOpenId(null), [courseId]);

  const open = rows.find((r) => r.student.id === openId) ?? null;
  const failNote = countsFailed ? (
    <div className="fv-sub" role="status" style={{ margin: "0 0 12px" }}>
      Drafts, notes and questions couldn&rsquo;t be read just now, so they show
      as none. Everything else is up to date.
    </div>
  ) : null;

  if (open) {
    return (
      <StudentPage
        row={open}
        shows={shows}
        note={failNote}
        onBack={() => setOpenId(null)}
        onOpenActivity={onOpenActivity}
      />
    );
  }

  const behind = rows.filter((r) => r.behind).length;
  const shown = sortProgress(
    onlyBehind ? rows.filter((r) => r.behind) : rows,
    sort,
  );

  return (
    <div className="fv-panel">
      <div className="fv-head">
        <div>
          <h1 className="fv-h1">Student progress</h1>
          <div className="fv-sub">
            How each student is doing, from what they can see now. Falling
            behind means {BEHIND_AT} or more late.
          </div>
        </div>
      </div>
      {failNote}
      {rows.length === 0 ? (
        <div className="fv-sub">
          No students yet. They appear here once they&rsquo;re on the roster.
        </div>
      ) : (
        <>
          <div className="fv-pg-tools">
            <div className="fv-seg" role="group" aria-label="Sort students">
              {SORTS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={sort === s.id ? "on" : ""}
                  aria-pressed={sort === s.id}
                  onClick={() => setSort(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`fv-btn sm ${onlyBehind ? "primary" : "outline"}`}
              aria-pressed={onlyBehind}
              disabled={behind === 0 && !onlyBehind}
              onClick={() => setOnlyBehind((v) => !v)}
            >
              {behind === 0
                ? "Nobody falling behind"
                : `Only falling behind (${behind})`}
            </button>
          </div>
          <div className="fv-scroll">
            <ClassTable
              rows={shown}
              shows={shows}
              onOpen={(id) => setOpenId(id)}
            />
          </div>
        </>
      )}
    </div>
  );
}

function ClassTable({
  rows,
  shows,
  onOpen,
}: {
  rows: StudentProgress[];
  shows: Shows;
  onOpen: (studentId: string) => void;
}): JSX.Element {
  return (
    <div className="fv-tblwrap">
      <table className="fv-tbl fv-pg-tbl">
        <thead>
          <tr>
            <th scope="col">
              <span className="fv-eyebrow">Student</span>
            </th>
            <th scope="col">
              <span className="fv-eyebrow">Handed in</span>
            </th>
            <th scope="col">
              <span className="fv-eyebrow">Late</span>
            </th>
            <th scope="col">
              <span className="fv-eyebrow">Grade so far</span>
            </th>
            {shows.work ? (
              <>
                <th scope="col">
                  <span className="fv-eyebrow">Drafts</span>
                </th>
                <th scope="col">
                  <span className="fv-eyebrow">Notes</span>
                </th>
              </>
            ) : null}
            {shows.tutor ? (
              <th scope="col">
                <span className="fv-eyebrow">Questions to the tutor</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.student.id}>
              <td className="fv-rvcell">
                <button
                  type="button"
                  className="fv-pg-who"
                  onClick={() => onOpen(r.student.id)}
                >
                  <FAvatar
                    name={r.student.name}
                    tint={r.student.avatar_tint}
                    size={20}
                  />
                  <span className="fv-pg-name">{r.student.name}</span>
                  {r.behind ? <BehindBadge /> : null}
                </button>
              </td>
              <td className="fv-rvcell fv-num">
                {r.done + r.late === 0
                  ? "—"
                  : `${r.done} of ${r.done + r.late}`}
              </td>
              <td
                className={`fv-rvcell fv-num${r.late > 0 ? " fv-pg-late" : ""}`}
              >
                {r.late}
              </td>
              <td className="fv-rvcell fv-num">
                {r.percent == null ? "—" : `${r.percent}%`}
              </td>
              {shows.work ? (
                <>
                  <td className="fv-rvcell fv-num">{r.drafts}</td>
                  <td className="fv-rvcell fv-num">{r.notes}</td>
                </>
              ) : null}
              {shows.tutor ? (
                <td className="fv-rvcell fv-num">{r.questions}</td>
              ) : null}
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td
                className="fv-rvcell fv-sub"
                colSpan={4 + (shows.work ? 2 : 0) + (shows.tutor ? 1 : 0)}
              >
                Nobody here.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function BehindBadge(): JSX.Element {
  return (
    <span
      className="fv-badge fv-pg-behind"
      title={`${BEHIND_AT} or more items late`}
    >
      Falling behind
    </span>
  );
}

function StudentPage({
  row,
  shows,
  note,
  onBack,
  onOpenActivity,
}: {
  row: StudentProgress;
  shows: Shows;
  note: JSX.Element | null;
  onBack: () => void;
  onOpenActivity: (activityId: string) => void;
}): JSX.Element {
  const summary = [
    row.done + row.late === 0
      ? "Nothing due yet"
      : `${row.done} of ${row.done + row.late} handed in`,
    plural(row.late, "late", "late"),
    row.percent == null ? "no grade yet" : `${row.percent}% so far`,
  ];
  if (row.upcoming > 0) summary.push(`${row.upcoming} still to come`);
  if (row.excused > 0) summary.push(`${row.excused} excused`);
  const work: string[] = [];
  if (shows.work) {
    work.push(plural(row.drafts, "draft"), plural(row.notes, "note"));
  }
  if (shows.tutor) {
    work.push(plural(row.questions, "question") + " to the tutor");
  }

  return (
    <div className="fv-panel">
      <div className="fv-topbar">
        <button
          type="button"
          className="fv-back"
          aria-label="Back to every student"
          onClick={onBack}
        >
          <FIcon name="chevronLeft" size={18} />
        </button>
        <FAvatar
          name={row.student.name}
          tint={row.student.avatar_tint}
          size={28}
        />
        <div style={{ minWidth: 0 }}>
          <h1 className="fv-h1">{row.student.name}</h1>
          <div className="fv-sub">{summary.join(" · ")}</div>
          {work.length ? (
            <div className="fv-sub">{work.join(" · ")}</div>
          ) : null}
        </div>
        {row.behind ? <BehindBadge /> : null}
      </div>
      {note}
      {row.items.length === 0 ? (
        <div className="fv-sub">Nothing set for {row.student.name} yet.</div>
      ) : (
        <div className="fv-scroll">
          <div className="fv-tblwrap">
            <table className="fv-tbl fv-pg-tbl">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="fv-eyebrow">Week</span>
                  </th>
                  <th scope="col">
                    <span className="fv-eyebrow">Activity</span>
                  </th>
                  <th scope="col">
                    <span className="fv-eyebrow">Where it stands</span>
                  </th>
                  {shows.work ? (
                    <>
                      <th scope="col">
                        <span className="fv-eyebrow">Drafts</span>
                      </th>
                      <th scope="col">
                        <span className="fv-eyebrow">Notes</span>
                      </th>
                    </>
                  ) : null}
                  {shows.tutor ? (
                    <th scope="col">
                      <span className="fv-eyebrow">Questions</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {row.items.map((i) => (
                  <tr key={i.activity.id}>
                    <td className="fv-rvcell fv-sub">{i.week}</td>
                    <td className="fv-rvcell">
                      <button
                        type="button"
                        className="fv-pg-who"
                        onClick={() => onOpenActivity(i.activity.id)}
                      >
                        <span className="fv-pg-name">{i.activity.title}</span>
                      </button>
                      {i.team ? (
                        <div className="fv-sub fv-pg-team">
                          Team work · {i.team.name}
                        </div>
                      ) : null}
                    </td>
                    <td
                      className={`fv-rvcell${i.standing === "late" ? " fv-pg-late" : ""}`}
                    >
                      {standsLabel(i)}
                    </td>
                    {shows.work ? (
                      <>
                        <td className="fv-rvcell fv-num">{i.drafts || "—"}</td>
                        <td className="fv-rvcell fv-num">{i.notes || "—"}</td>
                      </>
                    ) : null}
                    {shows.tutor ? (
                      <td className="fv-rvcell fv-num">{i.questions || "—"}</td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/** "Graded · 8 / 10", or the gradebook's name for the state. */
export function standsLabel(i: Pick<ProgressItem, "cell">): string {
  const { cell } = i;
  if (cell.state !== "graded") return STATE_LABEL[cell.state];
  if (cell.score == null) return "Graded";
  const max = cell.checkIn?.max_points;
  return `Graded · ${cell.score}${max ? ` / ${max}` : ""}`;
}
