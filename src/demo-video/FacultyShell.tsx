"use client";

// The faculty app's frame (FacultyApp's sidebar, by its own classes) around
// the real Progress and Projects screens: Progress on the demo store, Projects
// on the in-memory stand-in for @/projects/data (next.config.mjs, recording
// builds only).

import type { CourseTF, Student, TeamWithMembers } from "@/checkins/types";
import type { FacultyData } from "@/faculty/FacultyApp";
import { FIcon } from "@/faculty/icons";
import { ProjectsScreen } from "@/faculty/projects/ProjectsScreen";
import { ProgressScreen } from "@/faculty/trace/ProgressScreen";
import { COURSE_ID, INSTRUCTOR_NAME, TEAM_SET_ID, TEAMS } from "./course";
import { staffLink } from "./extensionStandIn";
import { staffData } from "./traceStore";
import "@/faculty/faculty.css";

export type FacultyScreen = "progress" | "projects";

const CREATED = "2027-01-04T10:00:00Z";

const roster: Student[] = TEAMS.flatMap((t, ti) =>
  t.members.map((m, mi) => ({
    id: m.id,
    course_id: COURSE_ID,
    name: m.name,
    email: null,
    avatar_tint: m.tint ?? null,
    position: ti * 3 + mi,
    created_at: CREATED,
  })),
);

const teams: TeamWithMembers[] = TEAMS.map((t, position) => ({
  id: t.id,
  team_set_id: TEAM_SET_ID,
  name: t.name,
  position,
  created_at: CREATED,
  members: roster.filter((s) => t.members.some((m) => m.id === s.id)),
}));

const tfs: CourseTF[] = [
  { id: "tf-dan", course_id: COURSE_ID, name: "Dan (TF)", email: null, avatar_tint: null, user_id: null, position: 0, created_at: CREATED },
];

/** What the Projects screens read off the faculty app's data: the course, its teams, who grades, and what you may do. */
const facultyData = {
  course: {
    id: COURSE_ID,
    owner_id: "u-instructor",
    name: "Digital Innovation: Strategy in the Age of AI",
    code: "MG486",
    term: "Winter Term 2027",
    live_week: null,
    tf_can_grade: true,
    tf_can_checkin: true,
  },
  weeks: [],
  roster,
  activities: [],
  questions: [],
  checkIns: [],
  results: [],
  teams,
  teamSetId: TEAM_SET_ID,
  tfs,
  instructor: INSTRUCTOR_NAME,
  stats: new Map(),
  can: { isOwner: true, author: true, grade: true, manageTFs: true, runCheckIns: true },
} as unknown as FacultyData;

const NAV: { id: string; label: string; icon: string }[] = [
  { id: "activities", label: "Activities", icon: "assignment" },
  { id: "projects", label: "Projects", icon: "trophy" },
  { id: "progress", label: "Progress", icon: "timeline" },
  { id: "checkin", label: "Check-in", icon: "check" },
  { id: "review", label: "Review", icon: "assignment" },
  { id: "teams", label: "Teams", icon: "groups" },
  { id: "tfs", label: "TFs", icon: "school" },
];

export function FacultyShell({
  screen,
  home,
  go,
}: {
  screen: FacultyScreen;
  /** Bumped when the open tab is pressed again: back to its list. */
  home: number;
  go: (screen: FacultyScreen) => void;
}) {
  return (
    <div className="fv dv-fv">
      <aside className="fv-sidebar">
        <div className="fv-sidetop">
          <div className="fv-railtop">
            <button type="button" className="fv-collapse" aria-label="Collapse the sidebar">
              <FIcon name="panelLeft" size={17} />
            </button>
          </div>
          <button type="button" className="fv-coursehome">
            <span className="fv-coursetitle">Digital Innovation: Strategy in the Age of AI</span>
            <span className="fv-meta">
              <span>{roster.length} students</span>
              <span>· Winter Term 2027</span>
            </span>
          </button>
          <nav className="fv-nav">
            {NAV.map((t) => (
              <button
                key={t.id}
                type="button"
                data-nav={t.id}
                className={`fv-navbtn${screen === t.id ? " on" : ""}`}
                onClick={() => (t.id === "progress" || t.id === "projects" ? go(t.id) : undefined)}
              >
                <FIcon name={t.icon} size={18} />
                <span className="fv-navlbl">{t.label}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="fv-sidefoot">
          <div className="fv-acct">
            <span className="fv-email">{INSTRUCTOR_NAME} · Instructor</span>
          </div>
          <button type="button" className="fv-btn outline sm fv-signout">
            Sign out
          </button>
        </div>
      </aside>
      <div className="fv-main">
        {screen === "progress" ? <ProgressScreen courseId={COURSE_ID} home={home} reads={staffData} captureLink={staffLink} /> : null}
        {screen === "projects" ? <ProjectsScreen data={facultyData} me={INSTRUCTOR_NAME} home={home} onError={(e) => console.error(e)} /> : null}
      </div>
    </div>
  );
}
