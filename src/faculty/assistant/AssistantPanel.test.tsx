// The assistant panel end to end, with the server answer stubbed: what she
// sends, what the draft shows, and that Apply is the only thing that writes.

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantReply, CriteriaProposal, TeamEvalProposal } from "@/assistant/types";
import type { RubricItem } from "@/checkins/types";
import type { FacultyData } from "../FacultyApp";
import type { PointedQuestion } from "../model";
import { ada, alan, grace, kj, roster, section, student, team1, team2, teams } from "./fixtures";
import type { CriteriaHandle } from "./formBridge";
import type { CriteriaOps, CriteriaState } from "./criteriaEdit";
import type { TeamEvalForm } from "./teamEvalFill";

const askAssistant = vi.fn<(...a: unknown[]) => Promise<AssistantReply>>();
vi.mock("./client", () => ({ askAssistant }));

const moveStudents = vi.fn(async () => undefined);
const renameTeam = vi.fn(async () => undefined);
const createTeam = vi.fn(async () => ({ id: "new" }));
const deleteTeam = vi.fn(async () => undefined);
const addSection = vi.fn(async (_course: string, name: string, position: number) => ({
  id: `sec-${name}`,
  course_id: "c1",
  name,
  position,
  created_at: "",
}));
const removeSection = vi.fn(async () => undefined);
const setStudentsSection = vi.fn(async () => undefined);
vi.mock("@/checkins/data", () => ({
  moveStudents,
  renameTeam,
  createTeam,
  deleteTeam,
  addSection,
  renameSection: vi.fn(async () => undefined),
  removeSection,
  setStudentsSection,
  createTeamSet: vi.fn(),
  listTeamSets: vi.fn(),
  countOneTeamResults: vi.fn(async () => 0),
  countOneTeamMarks: vi.fn(async () => 0),
}));
vi.mock("@/checkins/resources", () => ({ countResourcesForTeams: vi.fn(async () => 0) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { AssistantPanel, IMPORT_SOURCE } = await import("./AssistantPanel");
// After the mocks, as the panel is: the bridge reads an activity's rubric
// through model.ts, which loads the data layer.
const { createFormBridge, FormBridgeContext } = await import("./formBridge");

const data = {
  course: { id: "c1", name: "AP 50", code: "AP50A", term: "Fall" },
  roster,
  teams,
  tfs: [],
} as unknown as FacultyData;

let host: HTMLDivElement;
let root: Root;
const onChanged = vi.fn();
const onImport = vi.fn();

function mount(with_: FacultyData = data) {
  act(() => {
    root.render(
      <AssistantPanel data={with_} hidden={false} onClose={() => undefined} onChanged={onChanged} onImport={onImport} />,
    );
  });
}

async function ask(text: string) {
  const box = host.querySelector("textarea") as HTMLTextAreaElement;
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    set?.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

const button = (label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("AssistantPanel", () => {
  it("sends the request with the class as refs, and shows a draft without writing", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Moves Alan Turing to Team 2.",
      proposals: [{ kind: "seat", summary: "Moves Alan.", moves: [{ student: "s2", toTeam: "t2", toNewTeam: null }], renames: [], unresolved: [] }],
    });
    mount();
    await ask("Move Alan to team 2");

    const [req] = askAssistant.mock.calls[0] as [{ message: string; courseId: string; snapshot: { teams: unknown[] } }];
    expect(req.message).toBe("Move Alan to team 2");
    expect(req.courseId).toBe("c1");
    expect(req.snapshot.teams).toEqual([
      { ref: "t1", name: "Team 1", members: ["s1", "s2"] },
      { ref: "t2", name: "Team 2", members: ["s3"] },
    ]);

    expect(host.textContent).toContain("Alan Turing — Team 1 →");
    expect(host.textContent).toContain("Team 2");
    expect(moveStudents).not.toHaveBeenCalled();
  });

  it("writes on Apply, says what it did, and asks for a refresh", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Moves Alan.",
      proposals: [{ kind: "seat", summary: "Moves Alan.", moves: [{ student: "s2", toTeam: "t2", toNewTeam: null }], renames: [], unresolved: [] }],
    });
    mount();
    await ask("Move Alan to team 2");
    await act(async () => button("Apply").click());

    expect(moveStudents).toHaveBeenCalledWith([alan.id], team2.id, [team1.id, team2.id]);
    expect(host.textContent).toContain("Applied — moved 1 student. Nothing was deleted.");
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(button("Apply")).toBeUndefined();
  });

  // Some writes may have landed when Apply fails part-way. A retry planned from
  // the class as it was BEFORE them would make the new teams a second time and
  // leave a student on both copies — so the class is re-read first, and Apply
  // stays shut until it has been.
  it("re-reads the class after a failed Apply, and keeps Apply shut until it has", async () => {
    moveStudents.mockRejectedValueOnce(new Error("network down"));
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Moves Alan.",
      proposals: [{ kind: "seat", summary: "Moves Alan.", moves: [{ student: "s2", toTeam: "t2", toNewTeam: null }], renames: [], unresolved: [] }],
    });
    mount();
    await ask("Move Alan to team 2");
    await act(async () => button("Apply").click());

    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("network down");
    expect(button("Checking the class…").disabled).toBe(true);

    // The refresh lands: new arrays, same rows.
    const fresh = { ...data, teams: teams.map((t) => ({ ...t })) } as FacultyData;
    act(() => {
      root.render(
        <AssistantPanel data={fresh} hidden={false} onClose={() => undefined} onChanged={onChanged} onImport={onImport} />,
      );
    });
    expect(button("Apply").disabled).toBe(false);
  });

  it("does not pull her off a screen the panel is hidden on to open a list", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Rows.",
      proposals: [{ kind: "import", summary: "x", rows: [{ name: "Ada Lovelace", email: "ada@x.edu", team: 1, section: null }] }],
    });
    mount();
    const box = host.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, "Team 1: ada@x.edu");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // She presses send, then opens a grading screen while it thinks.
    let release: (r: AssistantReply) => void = () => undefined;
    askAssistant.mockReturnValueOnce(new Promise((r) => (release = r)));
    await act(async () => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    act(() => {
      root.render(
        <AssistantPanel data={data} hidden={true} onClose={() => undefined} onChanged={onChanged} onImport={onImport} />,
      );
    });
    await act(async () =>
      release({
        kind: "proposal",
        text: "Rows.",
        proposals: [{ kind: "import", summary: "x", rows: [{ name: "Ada Lovelace", email: "ada@x.edu", team: 1, section: null }] }],
      }),
    );
    expect(onImport).not.toHaveBeenCalled();
    expect(button("Open in the importer")).toBeDefined();
  });

  it("undoes an applied draft from its own button, putting the student back", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Moves Alan.",
      proposals: [{ kind: "seat", summary: "Moves Alan.", moves: [{ student: "s2", toTeam: "t2", toNewTeam: null }], renames: [], unresolved: [] }],
    });
    mount();
    await ask("Move Alan to team 2");
    await act(async () => button("Apply").click());

    // The refresh after Apply: Alan is on Team 2 now.
    const after = {
      ...data,
      teams: [{ ...team1, members: [ada] }, { ...team2, members: [...team2.members, alan] }],
    } as FacultyData;
    act(() => {
      root.render(
        <AssistantPanel data={after} hidden={false} onClose={() => undefined} onChanged={onChanged} onImport={onImport} />,
      );
    });
    moveStudents.mockClear();
    await act(async () => button("Undo").click());

    expect(moveStudents).toHaveBeenCalledWith([alan.id], team1.id, [team1.id, team2.id]);
    expect(deleteTeam).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Undone — moved 1 student back.");
    expect(button("Undo")).toBeUndefined();
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  // Kelly's flow: a class spreadsheet, a sentence of rules, teams formed by code.
  it("forms teams from an attached file by rules — and sends only a summary of the file", async () => {
    const csv = "Name,Email,Gender\nAda Lovelace,ada@x.edu,F\nAlan Turing,alan@x.edu,M\nGrace Hopper,grace@x.edu,F\nKatherine Johnson,kj@x.edu,F";
    mount();
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File([csv], "class.csv", { type: "text/csv" });
    // jsdom's Blob has no arrayBuffer; the browser's does.
    Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(csv).buffer });
    Object.defineProperty(input, "files", { value: [file] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(host.textContent).toContain("class.csv · 4 rows");

    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Teams of 2, nobody with a current teammate, gender balanced.",
      proposals: [{
        kind: "form",
        summary: "x",
        teamSize: 2,
        leftovers: "either",
        teamCount: null,
        layout: [],
        avoidCurrent: true,
        avoidPast: false,
        avoidColumns: [],
        nameColumns: ["Name"],
        emailColumn: "Email",
        balance: [{ column: "Gender", kind: "category", values: [] }],
        noIsolation: [],
        atMost: [],
        notApplied: [],
      }],
    });
    await ask("Teams of 2, no repeat teammates, balance gender");

    const [req] = askAssistant.mock.calls[0] as [{ attachment: { name: string; rows: number } }];
    expect(req.attachment).toMatchObject({ name: "class.csv", rows: 4 });
    const sent = JSON.stringify(req.attachment);
    expect(sent).not.toContain("Lovelace");
    expect(sent).not.toContain("ada@x.edu");

    expect(host.textContent).toContain("✓ Nobody is on a team with a current teammate.");
    expect(host.textContent).toMatch(/✓ Gender: F 1–2, M 0–1 per team\./);
    await act(async () => button("Apply").click());
    // Ada and Alan are on Team 1 now, so the new teams split them.
    const calls = moveStudents.mock.calls as unknown as [string[], string | null, string[]][];
    const together = calls.find(([ids]) => ids.includes(ada.id) && ids.includes(alan.id));
    expect(together).toBeUndefined();
    expect(moveStudents).toHaveBeenCalled();
    expect(host.textContent).toContain("Applied —");
  });

  it("shows each draft of one answer as its own card, and tells the next request about each", async () => {
    askAssistant.mockResolvedValueOnce({
      kind: "proposal",
      text: "Adds Mary, and moves Alan to Team 2.",
      proposals: [
        { kind: "import", summary: "Adds Mary.", rows: [{ name: "Mary Jackson", email: "mary@x.edu", team: null, section: null }] },
        { kind: "seat", summary: "Moves Alan.", moves: [{ student: "s2", toTeam: "t2", toNewTeam: null }], renames: [], unresolved: [] },
      ],
    });
    askAssistant.mockResolvedValueOnce({ kind: "message", text: "Done." });
    mount();
    await ask("Add Mary Jackson mary@x.edu and move Alan to team 2");

    expect(host.textContent).toContain("Adds Mary, and moves Alan to Team 2.");
    expect(host.textContent).toContain("Class list · 1 student");
    expect(onImport).toHaveBeenCalledWith("name,email,team,section\nMary Jackson,mary@x.edu,,", IMPORT_SOURCE);
    expect(host.textContent).toContain("Alan Turing — Team 1 →");
    // The words once, not over each card.
    expect(host.textContent?.split("Adds Mary, and moves Alan to Team 2.")).toHaveLength(2);

    await act(async () => button("Apply").click());
    expect(moveStudents).toHaveBeenCalledWith([alan.id], team2.id, [team1.id, team2.id]);

    await ask("thanks");
    const [, second] = askAssistant.mock.calls as [unknown, [{ history: { role: string; text: string }[] }]];
    const said = second[0].history.filter((t) => t.role === "assistant").map((t) => t.text);
    expect(said).toEqual([
      expect.stringMatching(/^Adds Mary, and moves Alan to Team 2\.\n\[Opened in the Teams importer/),
      "Moves Alan.\n[The instructor applied this draft. It has an Undo button.]",
    ]);
  });

  it("sends the sections, and applies and undoes a sections draft", async () => {
    const tue = section("sec-tue", "Tuesday", 0);
    const before = { ...data, roster: [{ ...ada, section_id: tue.id }, alan, grace, kj], sections: [tue] } as FacultyData;
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Puts Alan in a new section, Lab B.",
      proposals: [
        {
          kind: "sections",
          summary: "x",
          newSections: [],
          renames: [],
          moves: [{ student: "s2", to: { kind: "new", name: "Lab B" } }],
          unresolved: [],
        },
      ],
    });
    mount(before);
    await ask("Put Alan in a new section called Lab B");

    const [req] = askAssistant.mock.calls[0] as [{ snapshot: { sections: unknown; students: { section: string | null }[] } }];
    expect(req.snapshot.sections).toEqual([{ ref: "c1", name: "Tuesday" }]);
    expect(req.snapshot.students.map((s) => s.section)).toEqual(["c1", null, null, null]);
    expect(host.textContent).toContain("Alan Turing — no section →");
    expect(host.textContent).toContain("Lab B (new) · 1 student");
    expect(setStudentsSection).not.toHaveBeenCalled();

    await act(async () => button("Apply").click());
    expect(addSection).toHaveBeenCalledWith("c1", "Lab B", 1);
    expect(setStudentsSection).toHaveBeenCalledWith([alan.id], "sec-Lab B");
    expect(host.textContent).toContain("Applied — moved 1 student, made 1 section. Nothing was deleted.");
    expect(onChanged).toHaveBeenCalledTimes(1);

    // The refresh after Apply: Alan is in Lab B now.
    const labB = section("sec-Lab B", "Lab B", 1);
    mount({ ...before, roster: [before.roster[0], { ...alan, section_id: labB.id }, grace, kj], sections: [tue, labB] } as FacultyData);
    await act(async () => button("Undo").click());
    expect(setStudentsSection).toHaveBeenLastCalledWith([alan.id], null);
    expect(removeSection).toHaveBeenCalledWith(labB.id);
    expect(host.textContent).toContain("Undone — moved 1 student back, removed 1 section it made.");
    expect(deleteTeam).not.toHaveBeenCalled();
  });

  // The named example: "here is my roster with sections, put them in teams
  // within each section". Two drafts; the teams wait for the list to land.
  describe("a class list and new teams in one answer", () => {
    const formOf2 = {
      kind: "form" as const,
      summary: "Teams of 2 inside each section.",
      teamSize: 2,
      leftovers: "either" as const,
      teamCount: null,
      layout: [],
      avoidCurrent: false,
      avoidPast: false,
      avoidColumns: [],
      nameColumns: [],
      emailColumn: null,
      balance: [],
      noIsolation: [],
      atMost: [],
      notApplied: [],
    };
    const listAndTeams: AssistantReply = {
      kind: "proposal",
      text: "Brings in your list with its sections, then makes teams of 2 inside each.",
      proposals: [
        {
          kind: "import",
          summary: "x",
          rows: [
            { name: "Ada Lovelace", email: "ada@x.edu", team: null, section: "Tuesday" },
            { name: "Alan Turing", email: "alan@x.edu", team: null, section: "Tuesday" },
            { name: "Mary Jackson", email: "mary@x.edu", team: null, section: "Thursday" },
            { name: "Dorothy Vaughan", email: "dv@x.edu", team: null, section: "Thursday" },
          ],
        },
        formOf2,
      ],
    };
    const sent = "Tuesday: Ada Lovelace ada@x.edu, Alan Turing alan@x.edu\nThursday: Mary Jackson mary@x.edu, Dorothy Vaughan dv@x.edu\nteams of 2 within section";

    it("hands the list to the importer and holds the teams until everyone it names is on the roster", async () => {
      askAssistant.mockResolvedValue(listAndTeams);
      const start = { ...data, roster: [ada, alan], teams: [], sections: [] } as unknown as FacultyData;
      mount(start);
      await ask(sent);

      expect(onImport).toHaveBeenCalledWith(expect.stringMatching(/^name,email,team,section\n/), IMPORT_SOURCE);
      expect(host.querySelector("[role=status]")?.textContent).toBe(
        "Waiting for the import: 2 students in the list are not on the roster yet. This draft updates itself once they are.",
      );
      expect(button("Apply").disabled).toBe(true);
      expect(host.textContent).not.toContain("✓");

      // The importer adds them and makes the sections; the class is re-read.
      const tue = section("sec-tue", "Tuesday", 0);
      const thu = section("sec-thu", "Thursday", 1);
      const mary = { ...student("st-mary", "Mary Jackson", "mary@x.edu", 4), section_id: thu.id };
      const dv = { ...student("st-dv", "Dorothy Vaughan", "dv@x.edu", 5), section_id: thu.id };
      mount({
        ...start,
        roster: [{ ...ada, section_id: tue.id }, { ...alan, section_id: tue.id }, mary, dv],
        sections: [tue, thu],
      } as unknown as FacultyData);

      expect(host.querySelector("[role=status]")).toBeNull();
      expect(host.textContent).toContain("✓ Sections: every team is inside one section (Tuesday 1, Thursday 1).");
      expect(button("Apply").disabled).toBe(false);
    });

    it("forms teams without the missing students when she asks to", async () => {
      askAssistant.mockResolvedValue(listAndTeams);
      mount({ ...data, roster: [ada, alan], teams: [], sections: [] } as unknown as FacultyData);
      await ask(sent);
      await act(async () => button("Form teams without them").click());
      expect(host.querySelector("[role=status]")).toBeNull();
      expect(host.textContent).toContain("New teams · 1 teams");
      expect(button("Apply").disabled).toBe(false);
    });

    it("does not wait when every student in the list is already on the roster", async () => {
      askAssistant.mockResolvedValue({
        ...listAndTeams,
        proposals: [
          { kind: "import", summary: "x", rows: [{ name: "ADA LOVELACE", email: null, team: null, section: "Tuesday" }] },
          formOf2,
        ],
      });
      mount();
      await ask("Ada is in Tuesday; teams of 2");
      expect(host.querySelector("[role=status]")).toBeNull();
      expect(host.textContent).toContain("✓");
    });
  });

  it("writes nothing on Discard", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Moves Ada.",
      proposals: [{ kind: "seat", summary: "Moves Ada.", moves: [{ student: "s1", toTeam: "t2", toNewTeam: null }], renames: [], unresolved: [] }],
    });
    mount();
    await ask("Move Ada to team 2");
    await act(async () => button("Discard").click());
    expect(moveStudents).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Draft discarded");
  });

  it("keeps Apply shut on a draft that names a student the class does not have", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Moves someone.",
      proposals: [{ kind: "seat", summary: "x", moves: [{ student: "s99", toTeam: "t1", toNewTeam: null }], renames: [], unresolved: [] }],
    });
    mount();
    await ask("Move Zed to team 1");
    expect(host.textContent).toContain("Can't apply this draft");
    expect(button("Apply")).toBeUndefined();
  });

  it("hands a class list to the importer as the file it expects", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Two students on Team 1.",
      proposals: [{
        kind: "import",
        summary: "x",
        rows: [
          { name: "Ada Lovelace", email: "ada@x.edu", team: 1, section: null },
          { name: "Mary Jackson", email: null, team: 1, section: null },
        ],
      }],
    });
    mount();
    await ask("Team 1: Ada, Mary Jackson");
    expect(onImport).toHaveBeenCalledWith("name,email,team,section\nAda Lovelace,ada@x.edu,1,\nMary Jackson,,1,", IMPORT_SOURCE);
    expect(host.textContent).toContain("Opened in the importer");
  });

  it("keeps a pasted list's sections on the way to the importer", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "Two students in two sections.",
      proposals: [
        {
          kind: "import",
          summary: "x",
          rows: [
            { name: "Ada Lovelace", email: "ada@x.edu", team: null, section: "Tuesday" },
            { name: "Mary Jackson", email: null, team: null, section: "Thursday" },
          ],
        },
      ],
    });
    mount();
    await ask("Tuesday: Ada Lovelace ada@x.edu\nThursday: Mary Jackson");
    expect(onImport).toHaveBeenCalledWith(
      "name,email,team,section\nAda Lovelace,ada@x.edu,,Tuesday\nMary Jackson,,,Thursday",
      IMPORT_SOURCE,
    );
    expect(host.textContent).toContain("Class list · 2 students · 2 sections");
  });

  it("holds back a list carrying an address she never wrote, and names it", async () => {
    askAssistant.mockResolvedValue({
      kind: "proposal",
      text: "One student on Team 1.",
      proposals: [{ kind: "import", summary: "x", rows: [{ name: "Mary Jackson", email: "mjackson@x.edu", team: 1, section: null }] }],
    });
    mount();
    await ask("Team 1: Mary Jackson, mjacksen@x.edu");
    expect(onImport).not.toHaveBeenCalled();
    expect(host.textContent).toContain("not in what you sent: mjackson@x.edu");
    // Still hers to send on, once she has looked.
    await act(async () => button("Open in the importer anyway").click());
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it("shows a failed request in place of an answer, and leaves it out of the next one's history", async () => {
    askAssistant.mockRejectedValueOnce(new Error("The assistant is busy right now. Try again in a minute."));
    askAssistant.mockResolvedValueOnce({ kind: "message", text: `${ada.name} is on Team 1.` });
    mount();
    await ask("Where is Ada?");
    expect(host.querySelector("[role=alert]")?.textContent).toMatch(/busy/);
    await ask("Where is Ada?");
    const [second] = askAssistant.mock.calls[1] as [{ history: { role: string; text: string }[] }];
    expect(second.history).toEqual([{ role: "user", text: "Where is Ada?" }]);
    expect(host.textContent).toContain("Ada Lovelace is on Team 1.");
  });
});

describe("AssistantPanel — the team evaluation builder", () => {
  type Form = TeamEvalForm;

  const start = (): Form => ({
    title: "test",
    instructions: "",
    due: "",
    categories: [{ id: "c1", name: "Contribution", levels: ["Rarely", "Some", "Share", "Well", "Beyond"] }],
    questions: [{ id: "q1", audience: "peer", prompt: "One thing they do well" }],
    peerComments: true,
    releaseComments: true,
    anonymize: true,
    lateOn: true,
    latePoints: "2",
  });

  /** A stand-in builder: a form in a variable, registered the way TeamEvalBuilder registers. */
  function builder(limits = { fixed: false, anonLocked: false }) {
    const state = { form: start(), shown: false };
    const bridge = createFormBridge();
    const handle = {
      kind: "teameval" as const,
      id: "builder-1",
      read: () => state.form,
      fill: (next: Form, opts: { showForm: boolean }) => {
        state.form = next;
        state.shown = state.shown || opts.showForm;
      },
      limits,
      saveLabel: "Save",
    };
    return { state, bridge, handle };
  }

  function mountWith(bridge: ReturnType<typeof createFormBridge>) {
    act(() => {
      root.render(
        <FormBridgeContext.Provider value={bridge}>
          <AssistantPanel data={data} hidden={false} onClose={() => undefined} onChanged={onChanged} onImport={onImport} />
        </FormBridgeContext.Provider>,
      );
    });
  }

  const fill3: TeamEvalProposal = {
    kind: "teameval",
    summary: "Sets the late penalty to 3 points.",
    title: null,
    instructions: null,
    due: null,
    categories: null,
    categoryEdits: null,
    questions: null,
    peerComments: null,
    releaseComments: null,
    anonymize: null,
    lateOn: null,
    latePoints: 3,
    notApplied: [],
  };
  const penalty3 = { kind: "proposal" as const, text: "Sets the late penalty to 3 points.", proposals: [fill3] as [TeamEvalProposal] };

  it("sends the form on screen and fills the change straight in — with Undo, and no write", async () => {
    const { state, bridge, handle } = builder();
    bridge.open(handle);
    askAssistant.mockResolvedValue(penalty3);
    mountWith(bridge);
    expect(host.textContent).toContain("Set the late penalty to 2 points");

    await ask("change the points you lose if you're late to 3");
    const [req] = askAssistant.mock.calls[0] as [{ form: { latePoints: string; categories: unknown[] } }];
    expect(req.form).toMatchObject({ kind: "teameval", lateOn: true, latePoints: "2" });
    expect(req.form.categories).toEqual([{ name: "Contribution", levels: ["Rarely", "Some", "Share", "Well", "Beyond"] }]);

    expect(state.form.latePoints).toBe("3");
    expect(state.shown).toBe(true);
    expect(host.textContent).toContain("Filled in · press Save to keep it");
    expect(host.textContent).toContain("Late penalty 2 → 3 pts");
    expect(moveStudents).not.toHaveBeenCalled();

    await act(async () => button("Undo").click());
    expect(state.form.latePoints).toBe("2");
    expect(host.textContent).toContain("Undone.");
  });

  it("tells the next request what became of the fill", async () => {
    const { bridge, handle } = builder();
    bridge.open(handle);
    askAssistant.mockResolvedValueOnce(penalty3);
    askAssistant.mockResolvedValueOnce({ kind: "message", text: "Done." });
    mountWith(bridge);
    await ask("late penalty 3");
    await ask("thanks");
    const [, second] = askAssistant.mock.calls as [unknown, [{ history: { text: string }[]; form: { latePoints: string } }]];
    expect(second[0].history.at(-1)?.text).toContain("Filled into the team evaluation form on screen");
    // And the form it sends is the filled one.
    expect(second[0].form.latePoints).toBe("3");
  });

  it("offers Undo on the latest fill only", async () => {
    const { bridge, handle } = builder();
    bridge.open(handle);
    askAssistant.mockResolvedValueOnce(penalty3);
    askAssistant.mockResolvedValueOnce({
      ...penalty3,
      proposals: [{ ...fill3, latePoints: null, anonymize: false, summary: "Turns off anonymity." }],
    });
    mountWith(bridge);
    await ask("late penalty 3");
    await ask("turn off anonymity");
    expect([...host.querySelectorAll("button")].filter((b) => b.textContent === "Undo")).toHaveLength(1);
  });

  it("names what the form's locks kept out, and what the document asked for that has no place", async () => {
    const { state, bridge, handle } = builder({ fixed: true, anonLocked: true });
    bridge.open(handle);
    askAssistant.mockResolvedValue({
      ...penalty3,
      proposals: [{ ...fill3, anonymize: false, notApplied: ["A “Not enough information” choice"] }],
    });
    mountWith(bridge);
    await ask("fill it in from the doc");
    expect(state.form.anonymize).toBe(true);
    expect(host.textContent).toContain("Left out");
    expect(host.textContent).toContain("Anonymize stays on: students wrote under it");
    expect(host.textContent).toContain("A “Not enough information” choice");
  });

  it("waits with Fill in when the builder was closed while it thought", async () => {
    const { state, bridge, handle } = builder();
    bridge.open(handle);
    let answer: (r: AssistantReply) => void = () => undefined;
    askAssistant.mockReturnValue(new Promise((r) => (answer = r)));
    mountWith(bridge);
    await ask("late penalty 3");
    act(() => bridge.close(handle));
    await act(async () => answer(penalty3));
    expect(state.form.latePoints).toBe("2");
    expect(host.textContent).toContain("Open the evaluation and press Edit to fill this in.");
    expect(button("Fill in").disabled).toBe(true);

    act(() => bridge.open({ ...handle, id: "builder-2" }));
    await act(async () => button("Fill in").click());
    expect(state.form.latePoints).toBe("3");
  });

  it("sends no form, and offers team examples, when no builder is open", async () => {
    askAssistant.mockResolvedValue({ kind: "message", text: "Open the evaluation and press Edit." });
    mountWith(createFormBridge());
    expect(host.textContent).not.toContain("Set the late penalty");
    await ask("set the late penalty to 3");
    const [req] = askAssistant.mock.calls[0] as [Record<string, unknown>];
    expect(req).not.toHaveProperty("form");
  });
});

describe("AssistantPanel — an activity's rubric", () => {
  const EFFORT = "Challenge Problem 1: At Home Effort";
  const question = (id: string, label: string, position: number, points: number | null): PointedQuestion => ({
    id,
    activity_id: "a1",
    label,
    position,
    created_at: "",
    points,
  });
  const criterion = (id: string, label: string | null, description: string, deduction: number, row: number): RubricItem => ({
    id,
    activity_id: "a1",
    row_index: row,
    description,
    deduction,
    is_custom: true,
    question_label: label,
    created_at: "",
  });

  /**
   * A stand-in rubric screen: the rubric in a variable, edits that change it,
   * and the handle registered again after each one, the way RubricBuilder
   * registers on every saved change.
   */
  function criteriaScreen() {
    const state: CriteriaState = {
      activity: { title: "Week 3 Combo", type: "combo", points_total: 20, question_count: 0, points_per_question: 0 },
      completion: false,
      questions: [question("qa", EFFORT, 0, 3), question("qb", "2", 1, null)],
      items: [
        criterion("i-full", EFFORT, "Work is complete", 0, 0),
        criterion("i-most", EFFORT, "Mostly complete", 2, 1),
        criterion("i-q2", "2", "Correct", 0, 2),
      ],
    };
    const bridge = createFormBridge();
    let n = 0;
    const ops: CriteriaOps = {
      addQuestion: vi.fn(async (label: string) => {
        const q = question(`new-q${++n}`, label, state.questions.length, null);
        state.questions = [...state.questions, q];
        open();
        return q;
      }),
      renameQuestion: vi.fn(async () => undefined),
      setQuestionPoints: vi.fn(async () => undefined),
      addCriterion: vi.fn(async (label: string | null, fields: { description: string; deduction: number }) => {
        const row = criterion(`new-i${++n}`, label, fields.description, fields.deduction, 10 + n);
        state.items = [...state.items, row];
        open();
        return row;
      }),
      updateCriterion: vi.fn(async (id: string, patch: { description?: string; deduction?: number }) => {
        state.items = state.items.map((it) => (it.id === id ? { ...it, ...patch } : it));
        open();
      }),
      setTotal: vi.fn(async () => undefined),
      deleteCriterion: vi.fn(async (id: string) => {
        state.items = state.items.filter((it) => it.id !== id);
        open();
      }),
      deleteQuestion: vi.fn(async () => undefined),
    };
    let handle: CriteriaHandle | null = null;
    function open(id = "a1") {
      handle = {
        kind: "criteria",
        id,
        read: () => ({ ...state }),
        ops,
        marks: { criterion: async (cid) => (cid === "i-most" ? 3 : 0), question: async () => 0 },
        canAuthor: true,
      };
      bridge.open(handle);
    }
    const close = () => {
      if (handle) bridge.close(handle);
    };
    return { state, bridge, ops, open, close };
  }

  function mountWith(bridge: ReturnType<typeof createFormBridge>) {
    act(() => {
      root.render(
        <FormBridgeContext.Provider value={bridge}>
          <AssistantPanel data={data} hidden={false} onClose={() => undefined} onChanged={onChanged} onImport={onImport} />
        </FormBridgeContext.Provider>,
      );
    });
  }

  const draft: CriteriaProposal = {
    kind: "criteria",
    summary: "Mostly complete earns 2, and question 2 gets a criterion for a blank answer.",
    edits: [{ item: "r2", description: null, award: 2 }],
    adds: [{ question: { kind: "existing", ref: "q2" }, description: "Blank answer", award: 0 }],
    questions: [],
    newQuestions: [],
    total: null,
    notApplied: ["Removing “Work is complete” — the assistant does not delete criteria."],
  };
  const reply = { kind: "proposal" as const, text: "Here is the change.", proposals: [draft] as [CriteriaProposal] };
  const flush = () => act(async () => undefined);

  it("sends the rubric on screen by refs, and shows the draft as before → after without writing", async () => {
    const screen = criteriaScreen();
    screen.open();
    askAssistant.mockResolvedValue(reply);
    mountWith(screen.bridge);
    expect(host.textContent).toContain("Make question 2 out of 5");
    expect(host.textContent).toContain("So are this rubric's questions and criteria.");

    await ask("mostly complete should be worth 2, and add a blank answer line to question 2");
    await flush();
    const [req] = askAssistant.mock.calls[0] as [{ form: unknown }];
    expect(req.form).toEqual({
      kind: "criteria",
      activity: { title: "Week 3 Combo", type: "combo", total: 20, completion: false },
      questions: [
        { ref: "q1", label: EFFORT, points: 3 },
        { ref: "q2", label: "2", points: null },
      ],
      items: [
        { ref: "r1", question: "q1", description: "Work is complete", award: 3 },
        { ref: "r2", question: "q1", description: "Mostly complete", award: 1 },
        { ref: "r3", question: "q2", description: "Correct", award: 20 },
      ],
      canAuthor: true,
    });

    expect(host.textContent).toContain(`“Mostly complete” · ${EFFORT} · +1 → +2 · 3 submissions are marked with it`);
    expect(host.textContent).toContain("+0 “Blank answer” · Question 2");
    expect(host.textContent).toContain("Removing “Work is complete” — the assistant does not delete criteria.");
    expect(host.textContent).toContain("re-scores every submission marked with it, released grades included");
    expect(screen.ops.updateCriterion).not.toHaveBeenCalled();
    expect(screen.ops.addCriterion).not.toHaveBeenCalled();
  });

  it("applies through the rubric's own edits, and Undo puts them back", async () => {
    const screen = criteriaScreen();
    screen.open();
    askAssistant.mockResolvedValue(reply);
    mountWith(screen.bridge);
    await ask("mostly complete should be worth 2, and add a blank answer line to question 2");
    await act(async () => button("Apply").click());

    expect(screen.state.items.find((it) => it.id === "i-most")?.deduction).toBe(1);
    expect(screen.state.items.filter((it) => it.description === "Blank answer")).toMatchObject([
      { question_label: "2", deduction: 20 },
    ]);
    expect(host.textContent).toContain("Applied — changed 1 criterion, added 1 criterion. Nothing was deleted.");
    expect(onChanged).toHaveBeenCalledTimes(1);

    await act(async () => button("Undo").click());
    expect(screen.state.items.find((it) => it.id === "i-most")?.deduction).toBe(2);
    expect(screen.state.items.map((it) => it.description)).toEqual(["Work is complete", "Mostly complete", "Correct"]);
    expect(host.textContent).toContain("Undone — put back 1 criterion, removed 1 criterion it added.");
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it("waits for that activity's rubric to be open before Apply or Undo", async () => {
    const screen = criteriaScreen();
    screen.open();
    let answer: (r: AssistantReply) => void = () => undefined;
    askAssistant.mockReturnValue(new Promise((r) => (answer = r)));
    mountWith(screen.bridge);
    await ask("mostly complete should be worth 2");
    act(() => screen.close());
    await act(async () => answer(reply));

    // Still drawn, against the rubric as it was when she asked.
    expect(host.textContent).toContain(`“Mostly complete” · ${EFFORT} · +1 → +2`);
    expect(host.textContent).toContain("Open the rubric for “Week 3 Combo” to apply this — from Activities, then Rubric.");
    expect(button("Apply").disabled).toBe(true);

    act(() => screen.open("another-activity"));
    expect(button("Apply").disabled).toBe(true);

    act(() => screen.open("a1"));
    await act(async () => button("Apply").click());
    expect(screen.state.items.find((it) => it.id === "i-most")?.deduction).toBe(1);

    act(() => screen.close());
    expect(host.textContent).toContain("Open the rubric for “Week 3 Combo” to undo this.");
    expect(button("Undo").disabled).toBe(true);
  });

  it("names what keeps a draft out, and offers no Apply", async () => {
    const screen = criteriaScreen();
    screen.open();
    askAssistant.mockResolvedValue({
      ...reply,
      proposals: [{ ...draft, edits: [{ item: "r2", description: null, award: 5 }], adds: [], notApplied: [] }],
    });
    mountWith(screen.bridge);
    await ask("mostly complete is worth 5");

    expect(host.textContent).toContain("Can't apply this draft");
    expect(host.textContent).toContain(`“Mostly complete” can't award 5: “${EFFORT}” is out of 3.`);
    expect(button("Apply")).toBeUndefined();
    await act(async () => button("Dismiss").click());
    expect(host.textContent).toContain("Draft discarded — nothing was changed.");
    expect(screen.ops.updateCriterion).not.toHaveBeenCalled();
  });
});
