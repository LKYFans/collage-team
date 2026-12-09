"use client";

// The faculty app's frame (FacultyApp's sidebar, by its own classes) around
// the real Progress, Projects and team builder screens, with the real
// assistant beside the team builder: Progress on the demo store, Projects on
// the in-memory stand-in for @/projects/data, the team builder and the
// assistant's Apply on the stand-in for @/checkins/data, and the assistant's
// answer from the stand-in for its client (next.config.mjs, recording builds
// only).

import { useEffect, useMemo, useState } from "react";
import { TeamsPillar } from "@/checkins/TeamsPillar";
import type { CourseTF, Student, TeamWithMembers } from "@/checkins/types";
import { AssistantLauncher } from "@/faculty/assistant/AssistantLauncher";
import { AssistantPanel } from "@/faculty/assistant/AssistantPanel";
import type { FacultyData } from "@/faculty/FacultyApp";
import { FIcon } from "@/faculty/icons";
import { ProjectsScreen } from "@/faculty/projects/ProjectsScreen";
import { ProgressScreen } from "@/faculty/trace/ProgressScreen";
import { currentTeamSetId, subscribeTeams, teamsInUse } from "./checkinsStandIn";
import { CLASS } from "./classList";
import { COURSE_ID, INSTRUCTOR_NAME, TA_NAME, TEAM_SET_ID, TEAMS } from "./course";
import { staffLink } from "./extensionStandIn";
import { staffData } from "./traceStore";
import "@/faculty/faculty.css";
import "@/checkins/checkins.css";

export type FacultyScreen = "progress" | "projects" | "teams";
export type Staff = "instructor" | "ta";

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

const course = {
  id: COURSE_ID,
  owner_id: "u-instructor",
  name: "Digital Innovation: Strategy in the Age of AI",
  code: "MG486",
  term: "Winter Term 2027",
  live_week: null,
  tf_can_grade: true,
  tf_can_checkin: true,
};

/** What the Projects screens read off the faculty app's data: the course, its teams, who grades, and what you may do. */
const facultyData = {
  course,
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

/** The team scene's class: all 27 students, and the teams in use on the stand-in, re-read when they change. */
function useClassData(): FacultyData {
  const [version, setVersion] = useState(0);
  useEffect(() => subscribeTeams(() => setVersion((v) => v + 1)), []);
  return useMemo(() => {
    const current = currentTeamSetId();
    return {
      ...facultyData,
      // The column is there once 0045 is in, so the assistant may make a new set.
      course: { ...course, current_team_set_id: current },
      roster: CLASS,
      teams: teamsInUse(CLASS),
      teamSetId: current,
      version,
    } as unknown as FacultyData;
  }, [version]);
}

export function FacultyShell({
  screen,
  home,
  go,
  staff = "instructor",
}: {
  screen: FacultyScreen;
  /** Bumped when the open tab is pressed again: back to its list. */
  home: number;
  go: (screen: FacultyScreen) => void;
  /** Who is signed in: the instructor, or the TA who forms the teams. */
  staff?: Staff;
}) {
  const classData = useClassData();
  const [assistantOpen, setAssistantOpen] = useState(false);
  useEffect(() => setAssistantOpen(false), [screen, home]);
  const current = classData.teamSetId;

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
              <span>{CLASS.length} students</span>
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
                onClick={() => (t.id === "progress" || t.id === "projects" || t.id === "teams" ? go(t.id) : undefined)}
              >
                <FIcon name={t.icon} size={18} />
                <span className="fv-navlbl">{t.label}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="fv-sidefoot">
          <div className="fv-acct">
            <span className="fv-email">{staff === "ta" ? `${TA_NAME} · Teaching assistant` : `${INSTRUCTOR_NAME} · Instructor`}</span>
          </div>
          <button type="button" className="fv-btn outline sm fv-signout">
            Sign out
          </button>
        </div>
      </aside>
      <div className="fv-main">
        {screen === "progress" ? <ProgressScreen courseId={COURSE_ID} home={home} reads={staffData} captureLink={staffLink} /> : null}
        {screen === "projects" ? <ProjectsScreen data={facultyData} me={INSTRUCTOR_NAME} home={home} onError={(e) => console.error(e)} /> : null}
        {screen === "teams" ? (
          <div className="fv-panel">
            <div className="fv-topbar">
              <button type="button" className="fv-back" aria-label="Back to roster & teams">
                <FIcon name="chevronLeft" size={18} />
              </button>
              <span className="fv-sub">Roster &amp; teams · forming teams from {CLASS.length} students</span>
            </div>
            <div className="fv-scroll">
              {/* Keyed on the set in use: once the assistant moves the class onto a new set, the builder opens it. */}
              <TeamsPillar key={current ?? "none"} courseId={COURSE_ID} currentSetId={current} roster={CLASS} activities={[]} refresh={async () => undefined} />
            </div>
          </div>
        ) : null}
      </div>
      {screen === "teams" ? (
        <>
          <AssistantPanel
            data={classData}
            hidden={!assistantOpen}
            onClose={() => setAssistantOpen(false)}
            onChanged={() => undefined}
            onImport={() => undefined}
          />
          {assistantOpen ? null : <AssistantLauncher onOpen={() => setAssistantOpen(true)} />}
        </>
      ) : null}
    </div>
  );
}
