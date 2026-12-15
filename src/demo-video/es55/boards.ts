// The ES 55 video's idea boards, in memory: one shared "database" for the
// student's screen and the teaching team's replay, as the real one would be.
//
// Table 3's board is seeded with the first half hour of the client's talk:
// three columns (Problems, Users & stakeholders, Opportunities) and the notes
// the table wrote as it listened. Everything after that happens on camera:
// teammates' steps are played in by the recorder (window.__es55), so they land
// on Maya's screen live, as a teammate's would, and Maya's own come from real
// clicks and typing. Each of the four ends the Analyze stage with twelve notes,
// 48 in all, as the syllabus has it; Define parks all but twelve.

import { createFixtureBoards } from "../../workspace/fixture";
// Relative, not "@/workspace": the recording build points that at ./workspaceStandIn.ts, which reads this file.
import { fold, IDEAS, PARKED, type BoardEvent } from "../../workspace/board";
import type { IdeaBoardData } from "../../workspace/data";
import { STUDENT_ID, TABLE_ID } from "./course";
import { es55Store } from "./traceStore";

type Seed = [at: string, by: string, event: BoardEvent];

/** A Boston time on the sprint's day ("13:05" is 1:05 pm), in UTC. */
const t = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return `2027-02-04T${String(h + 5).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
};

const US = "c-us";
const OP = "c-op";

const add = (note: string, col: string, text: string): BoardEvent => ({ kind: "add", note, col, text });

/** Table 3's board at 1:19 pm: the talk is two-thirds through. */
const TABLE3_SEED: Seed[] = [
  [t("12:51"), "jp", { kind: "rename", col: IDEAS, name: "Problems" }],
  [t("12:51"), "ps", { kind: "column", col: US, name: "Users & stakeholders" }],
  [t("12:52"), "lw", { kind: "column", col: OP, name: "Opportunities" }],
  [t("12:53"), "jp", add("p1", IDEAS, "Old radiators need hotter water than a heat pump makes")],
  [t("12:54"), "ps", add("u1", US, "Renters in triple-deckers")],
  [t("12:55"), "ps", add("p2", IDEAS, "Panels in old houses can't take the extra load")],
  [t("12:56"), "lw", add("p3", IDEAS, "Outdoor units are loud at night")],
  [t("12:57"), "mr", add("u2", US, "Older homeowners on fixed incomes")],
  [t("12:58"), "mr", add("p4", IDEAS, "Installers are booked out for months")],
  [t("12:59"), "lw", add("o1", OP, "State rebates exist, but few people claim them")],
  [t("13:00"), "lw", add("u3", US, "Landlords with two or three units")],
  [t("13:01"), "jp", add("p5", IDEAS, "Bills could go up if electricity prices rise")],
  [t("13:02"), "mr", add("p6", IDEAS, "Nobody knows what size of unit they need")],
  [t("13:03"), "ps", add("p7", IDEAS, "Old wiring could be a fire risk")],
  [t("13:04"), "jp", add("u4", US, "The electric utility")],
  [t("13:05"), "lw", add("p8", IDEAS, "Permits take weeks")],
  [t("13:06"), "jp", add("o2", OP, "Window heat pumps plug into a normal outlet")],
  [t("13:07"), "mr", add("u5", US, "Oil delivery companies")],
  [t("13:08"), "jp", add("p9", IDEAS, "Output drops on the coldest nights")],
  [t("13:09"), "ps", add("u6", US, "Installers and electricians")],
  [t("13:10"), "ps", add("o3", OP, "Heat only the rooms people use")],
  [t("13:11"), "lw", add("p10", IDEAS, "Most triple-deckers have no ducts")],
  [t("13:12"), "ps", add("p11", IDEAS, "Rebate forms are confusing")],
  [t("13:13"), "lw", add("u7", US, "City permitting office")],
  [t("13:14"), "mr", add("o4", OP, "Solar panels on every roof")],
  [t("13:15"), "jp", add("o5", OP, "Smart thermostats")],
  [t("13:16"), "mr", add("u8", US, "People who rent a room, not a whole apartment")],
  [t("13:17"), "lw", add("o6", OP, "Buy in bulk for a whole street")],
  [t("13:18"), "ps", add("p12", IDEAS, "Hard to compare quotes from installers")],
  [t("13:19"), "jp", add("u9", US, "Students who move every year")],
];

/** What Maya does with her own hands on camera; the recorder types it, the test checks the board it makes. */
export const MAYA = {
  /** Typed into Problems while the client talks. */
  analyze: ["Renters can't change the building", "What happens when they move out?"],
  /** The last note she parks in Define, and why. */
  park: "What happens when they move out?",
  why: "Part of the renter note",
  /** The column she makes for Ideate, and her idea in it. */
  column: "Interventions",
  idea: "Plug-in heat pump for one room, no electrician",
  /** Her three votes in Select, by each note's first words. */
  votes: ["Plug-in heat pump", "Load-sharing switch", "Radiator fan"],
};

/**
 * Teammates' notes that land while Maya types hers, at 1:20 pm: one each from
 * Priya, Leo and Jordan, in the columns they belong in.
 */
export const LIVE_ANALYZE: [string, BoardEvent][] = [
  ["ps", add("p13", IDEAS, "Tenants pay the bill, landlords pay for the install")],
  ["lw", add("p14", IDEAS, "Rooms upstairs stay cold")],
  ["jp", add("o7", OP, "Utilities pay people to use power off-peak")],
];

/**
 * The rest of the talk, 1:22 to 1:34 pm, played in while the Define chapter
 * card is up. With Maya's two typed notes, each of the four ends on twelve.
 */
export const LATE_ANALYZE: [string, string, BoardEvent][] = [
  ["13:22", "lw", add("u10", US, "Families with kids at home all day")],
  ["13:23", "jp", add("p15", IDEAS, "Backup heat still needed in a cold snap")],
  ["13:24", "ps", add("o8", OP, "Tax credits change every year")],
  ["13:25", "mr", add("p16", IDEAS, "Landlords don't see the savings")],
  ["13:26", "jp", add("u11", US, "Hospitals and schools")],
  ["13:26", "lw", add("o9", OP, "Students as summer install crews?")],
  ["13:27", "ps", add("u12", US, "Neighborhood associations")],
  ["13:28", "mr", add("o10", OP, "Show people their bill before and after")],
  ["13:29", "jp", add("p17", IDEAS, "Kitchens and bathrooms lose the most heat")],
  ["13:30", "lw", add("p18", IDEAS, "Old houses leak air everywhere")],
  ["13:31", "ps", add("o11", OP, "Rebates that pay the installer directly")],
  ["13:32", "mr", add("u13", US, "Tenants who don't speak English at home")],
  ["13:33", "lw", add("o12", OP, "Heat pump water heaters too")],
  ["13:33", "jp", add("p19", IDEAS, "No one tells you what to do first")],
  ["13:34", "ps", add("u14", US, "Housing nonprofits")],
  ["13:34", "mr", add("p20", IDEAS, "Old windows rattle and leak")],
];

const park = (note: string): BoardEvent => ({ kind: "move", note, col: PARKED, index: 0 });
const why = (note: string, text: string): BoardEvent => ({ kind: "why", note, text });

/**
 * Define, at 1:38 pm: the table parks everything but its twelve, each with a
 * reason, played in on camera. Maya parks the last one herself.
 */
export const LIVE_DEFINE: [string, BoardEvent][] = [
  ["lw", park("p3")],
  ["lw", why("p3", "Newer units are quiet. Not the biggest problem")],
  ["ps", park("p7")],
  ["ps", why("p7", "An electrician's job, not a design one")],
  ["jp", park("o5")],
  ["jp", why("o5", "Saves a little, doesn't solve the switch")],
  ["mr", park("o4")],
  ["mr", why("o4", "Supply, not heat. A different problem")],
  ["lw", park("p8")],
  ["lw", why("p8", "A city process. We can't change it")],
  ["lw", park("p10")],
  ["lw", why("p10", "Ducts aren't our problem. Radiators are")],
  ["ps", park("u6")],
  ["ps", why("u6", "Covered by the installer shortage")],
  ["jp", park("u11")],
  ["jp", why("u11", "Different buildings, different problem")],
  ["lw", park("o9")],
  ["lw", why("o9", "Fun, but not feasible")],
  ["mr", park("u5")],
  ["mr", why("u5", "They lose out. Not who we design for")],
  ["jp", park("p9")],
  ["jp", why("p9", "Same as backup heat in a cold snap")],
  ["ps", park("p11")],
  ["ps", why("p11", "Kept as an opportunity: the rebates note")],
  ["lw", park("u7")],
  ["lw", why("u7", "Goes with the permits note")],
  ["jp", park("p15")],
  ["jp", why("p15", "Most homes keep the old boiler anyway")],
  ["ps", park("o8")],
  ["ps", why("o8", "A risk, not an opportunity")],
  ["lw", park("u10")],
  ["lw", why("u10", "Part of renters and homeowners")],
  ["mr", park("p16")],
  ["mr", why("p16", "Same as the tenant and landlord note")],
  ["ps", park("u12")],
  ["ps", why("u12", "Only matters for the street idea")],
  ["jp", park("u9")],
  ["jp", why("u9", "Same as renters")],
  ["lw", park("p14")],
  ["lw", why("p14", "Comes from the radiator problem")],
  ["mr", park("o10")],
  ["mr", why("o10", "An intervention. Back in Ideate")],
  ["jp", park("o7")],
  ["jp", why("o7", "Helps with bills. Later")],
  ["lw", park("o6")],
  ["lw", why("o6", "Needs a whole street to agree")],
  ["ps", park("u14")],
  ["ps", why("u14", "A partner, not a user")],
  ["jp", park("p17")],
  ["jp", why("p17", "No data behind it yet")],
  ["lw", park("p18")],
  ["lw", why("p18", "Weatherizing is its own project")],
  ["ps", park("o11")],
  ["ps", why("o11", "Same as the rebates note")],
  ["mr", park("u13")],
  ["mr", why("u13", "Part of renters, and the forms note")],
  ["lw", park("o12")],
  ["lw", why("o12", "Water, not rooms. Next time")],
  ["jp", park("p19")],
  ["jp", why("p19", "Same as sizing the unit")],
  ["mr", park("p20")],
  ["mr", why("p20", "Same as the leaky houses note")],
  ["ps", park("p12")],
  ["ps", why("p12", "Part of the installer problem")],
  ["mr", park("u8")],
  ["mr", why("u8", "Folded into renters")],
  ["mr", park("p6")],
  ["mr", why("p6", "We'll answer it in Ideate")],
  ["jp", park("p5")],
  ["jp", why("p5", "True, but we can't design rates")],
];

/** Ideate, at 1:47 pm, in the column Maya makes on camera ("Interventions"). */
export const LIVE_IDEATE: [string, string][] = [
  ["jp", "Radiator fan that boosts output from cooler water"],
  ["ps", "A savings-split lease for landlords and tenants"],
  ["lw", "Load-sharing switch so the panel needn't be upgraded"],
  ["ps", "Street install days that share one crew"],
  ["jp", "Rebate helper that fills in the forms"],
];

/** Select: teammates' votes on the interventions, by the notes' words. Maya votes on camera. */
export const LIVE_SELECT: [string, string][] = [
  ["jp", "Plug-in heat pump"],
  ["lw", "Plug-in heat pump"],
  ["jp", "Load-sharing switch"],
  ["ps", "Plug-in heat pump"],
  ["lw", "Load-sharing switch"],
  ["ps", "A savings-split lease"],
  ["jp", "Radiator fan"],
  ["lw", "Street install days"],
  ["ps", "Rebate helper"],
];

// ------------------------------------------------- the other tables

/** Enough on each other table's board for the teaching team's list to be real. */
function otherSeed(prefix: string, people: string[], notes: string[]): Seed[] {
  const out: Seed[] = [
    [t("12:52"), people[0], { kind: "rename", col: IDEAS, name: "Problems" }],
    [t("12:52"), people[1], { kind: "column", col: US, name: "Users" }],
    [t("12:53"), people[2], { kind: "column", col: OP, name: "Opportunities" }],
  ];
  notes.forEach((text, i) => {
    const col = i % 3 === 0 ? IDEAS : i % 3 === 1 ? US : OP;
    const mm = 54 + Math.floor(i * 1.6);
    out.push([t(`${12 + Math.floor(mm / 60)}:${String(mm % 60).padStart(2, "0")}`), people[i % people.length], add(`${prefix}${i}`, col, text)]);
  });
  return out;
}

const SEEDS: Record<string, Seed[]> = {
  t1: otherSeed("a", ["al", "nb", "ig", "ew"], [
    "Heat pumps need space outside",
    "Renters on the top floor",
    "Rebates for low-income households",
    "Contractors don't trust new systems",
    "Landlords",
    "Shared walls keep heat in",
    "Radiators sized for oil boilers",
    "The gas utility",
  ]),
  t2: otherSeed("b", ["cd", "mj", "hk", "of"], [
    "Panel upgrades cost thousands",
    "Elderly owners living alone",
    "A heat pump per floor",
    "Winter peaks strain the grid",
    "City inspectors",
    "Group discounts",
  ]),
  t4: otherSeed("d", ["st", "dn", "gh", "rc"], [
    "Nobody trusts the savings numbers",
    "First-time buyers",
    "Reuse the old radiators",
    "Installers booked out",
    "Insurance companies",
    "Rent a heat pump monthly",
    "Old pipes in the walls",
  ]),
  t5: otherSeed("e", ["zn", "em", "la", "ks"], [
    "Units freeze up in ice storms",
    "Superintendents of big buildings",
    "Heat pump dryers and stoves too",
  ]),
  [TABLE_ID]: TABLE3_SEED,
};

// ----------------------------------------------------------- the store

/** The clock new steps are stamped with: the page's (fixed by the recorder), unless a step says when. */
let stampAt: string | null = null;
const boards = createFixtureBoards({ store: es55Store, seed: SEEDS, now: () => stampAt ?? new Date().toISOString() });

export const studentBoard: IdeaBoardData = boards.for({ role: "student", personId: STUDENT_ID });
export const staffBoard: IdeaBoardData = boards.for({ role: "staff", personId: "staff1" });

const as = new Map<string, IdeaBoardData>();
const teammate = (id: string) => {
  let d = as.get(id);
  if (!d) as.set(id, (d = boards.for({ role: "student", personId: id })));
  return d;
};

async function board() {
  const v = await staffBoard.teamBoard(TABLE_ID);
  return fold(v.steps);
}

/** What the recorder drives: teammates' steps on Table 3's board. */
export const es55Board = {
  /** One teammate's step, now (or at a Boston time, "13:22"). */
  async step(by: string, event: BoardEvent, at?: string) {
    stampAt = at ? t(at) : null;
    try {
      await teammate(by).add(TABLE_ID, event);
    } finally {
      stampAt = null;
    }
  },
  /** A note added to a column by its name. */
  async addTo(by: string, column: string, text: string) {
    const b = await board();
    const col = b.columns.find((c) => c.name === column);
    if (!col) throw new Error(`No column "${column}" on Table 3's board.`);
    await es55Board.step(by, { kind: "add", note: `live-${Math.random().toString(36).slice(2)}`, col: col.id, text });
  },
  /** A vote for the note whose words start with `start`. */
  async voteFor(by: string, start: string) {
    const b = await board();
    const note = Object.values(b.notes).find((n) => n.text.startsWith(start));
    if (!note) throw new Error(`No note starting "${start}" on Table 3's board.`);
    await es55Board.step(by, { kind: "vote", note: note.id, on: true });
  },
  /** How many notes each column has in play: for checking the take. */
  async counts() {
    const b = await board();
    return Object.fromEntries(b.columns.map((c) => [c.name, c.notes.length]));
  },
};
