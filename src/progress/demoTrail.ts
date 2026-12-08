// The demo team as a Trail, the shape loadTrail() returns, for tests and for
// checking the screens without a database. Ids are the demo's own keys.

import { DEMO_CHATS, DEMO_MILESTONES, DEMO_SOURCES, DEMO_TEAMS, whenToDate, type DemoChat, type DemoSource } from "./demo";
import type { Trail } from "./types";

export function demoTrail(
  week1StartsOn: string,
  opts: { courseId?: string; teamId?: string; chats?: DemoChat[]; sources?: DemoSource[] } = {},
): Trail {
  const courseId = opts.courseId ?? "course";
  const teamId = opts.teamId ?? "alpha";
  const chats = opts.chats ?? DEMO_CHATS;
  const sources = opts.sources ?? DEMO_SOURCES;
  const at = (w: Parameters<typeof whenToDate>[0]) => whenToDate(w, week1StartsOn).toISOString();

  const trail: Trail = {
    term: { course_id: courseId, week1_starts_on: week1StartsOn },
    project: { team_id: teamId, title: DEMO_TEAMS.alpha.project },
    milestones: DEMO_MILESTONES.map((m, i) => ({
      id: m.key, course_id: courseId, title: m.title, asks: m.asks, due_at: at(m.due), position: i,
    })),
    marks: DEMO_MILESTONES.filter((m) => m.done).map((m) => ({
      milestone_id: m.key, team_id: teamId, done_at: at(m.done!.at), claim: m.done!.claim ?? "", note: m.done!.note ?? "",
    })),
    sources: sources.map((s) => ({
      id: s.key, team_id: teamId, kind: s.kind, authors: s.authors, year: s.year, title: s.title,
      container: s.container ?? "", volume: s.volume ?? "", issue: s.issue ?? "", pages: s.pages ?? "",
      doi: s.doi ?? "", url: s.url ?? "", note: s.note ?? "", added_by: s.by, added_at: at(s.added),
    })),
    chats: chats.map((c) => ({
      id: c.key, team_id: teamId, student_id: c.owner, title: c.title, claude_url: "", started_at: at(c.started),
    })),
    uploads: [],
    messages: [],
    links: chats.flatMap((c) => c.sources.map((s) => ({ chat_id: c.key, source_id: s }))),
  };
  for (const c of chats) {
    let position = 0;
    c.uploads.forEach((u, i) => {
      const uploadId = `${c.key}-u${i + 1}`;
      trail.uploads.push({ id: uploadId, chat_id: c.key, captured_at: at(u.at), via: u.via });
      for (const m of u.messages) {
        position += 1;
        trail.messages.push({
          id: `${c.key}-m${position}`, chat_id: c.key, upload_id: uploadId, position, role: m.role,
          sent_at: at(m.at), redacted_at: m.redacted ? at(m.redacted) : null,
        });
      }
    });
  }
  return trail;
}
