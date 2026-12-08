// A small claude.ai "Export data" download for Bilal A. (Team Alpha, MG486),
// in the layout collage-trace's parser reads (fixtures/claude-export/SCHEMA.md
// there): conversations.json, projects.json and users.json in one zip.
//
// For the preview route, the screen tests and the screenshots. Invented
// content; fixed dates (no clock), all before the fixture's "today".
//
// `earlier` is the same account's export from a week before: replaying it
// first puts two chats on the record, so the demo also shows a chat that grew,
// one that is unchanged and one whose text reads differently now.

import { strToU8, zipSync } from "fflate";

type Block = { type: "text"; text: string } | { type: "image" };
interface DemoMessage {
  id: string;
  sender: "human" | "assistant";
  at: string;
  text?: string;
  blocks?: Block[];
}
interface DemoChat {
  id: string;
  name: string;
  project: string | null;
  messages: DemoMessage[];
}

export const DEMO_TEAM_PROJECT = "0b5a1c2e-6d1f-4c58-9a0e-7a1f00000001";
const OWN_PROJECT = "0b5a1c2e-6d1f-4c58-9a0e-7a1f00000002";

const conv = (n: number) => `5f0c6a3e-1b2d-4e8f-9a7c-${String(n).padStart(12, "0")}`;
const msg = (c: number, m: number) => `9d1e2f3a-4b5c-4d6e-8f70-${String(c * 100 + m).padStart(12, "0")}`;

const ZENDESK: DemoChat = {
  id: conv(1),
  name: "Zendesk: seat vs resolution pricing",
  project: DEMO_TEAM_PROJECT,
  messages: [
    { id: msg(1, 1), sender: "human", at: "2027-02-15T10:02:00Z", text: "For our group project on Zendesk: how does seat-based pricing differ from per-resolution pricing for AI agents?" },
    { id: msg(1, 2), sender: "assistant", at: "2027-02-15T10:02:30Z", text: "Seat pricing charges per human agent each month, so revenue tracks headcount. Per-resolution pricing charges for each conversation the AI agent closes without a human, so revenue tracks outcomes, and falls if customers need fewer agents." },
    { id: msg(1, 3), sender: "human", at: "2027-02-22T16:40:00Z", text: "Which would our claim say Zendesk should lead with in 2027, given the 10-K risk factors in our dossier?" },
    { id: msg(1, 4), sender: "assistant", at: "2027-02-22T16:41:00Z", text: "Your dossier's risk factors point to a hybrid: keep seats for the installed base, and price AI resolutions on top, so a fall in headcount doesn't take revenue with it." },
  ],
};

const DOSSIER: DemoChat = {
  id: conv(2),
  name: "Dossier: Zendesk 10-K risk factors",
  project: DEMO_TEAM_PROJECT,
  messages: [
    { id: msg(2, 1), sender: "human", at: "2027-02-12T09:15:00Z", text: "Summarise the risk factors in Zendesk's last 10-K that matter for our claim about AI pricing." },
    { id: msg(2, 2), sender: "assistant", at: "2027-02-12T09:16:00Z", text: "Three stand out: dependence on seat growth, competition from AI-native support tools, and the cost of running large models at scale." },
  ],
};

const INTERVIEW: DemoChat = {
  id: conv(3),
  name: "Interview questions for a support lead",
  project: DEMO_TEAM_PROJECT,
  messages: [
    { id: msg(3, 1), sender: "human", at: "2027-02-10T14:00:00Z", text: "Draft five interview questions for a support lead about how they buy AI agents, for our team's evidence." },
    { id: msg(3, 2), sender: "assistant", at: "2027-02-10T14:01:00Z", text: "1. How do you budget for support tools today? 2. Who signs off on AI agents? 3. What would make you pay per resolution? 4. How do you measure deflection? 5. What went wrong last time you switched vendor?" },
    { id: msg(3, 3), sender: "human", at: "2027-02-10T14:05:00Z", text: "Make question 3 less leading." },
    { id: msg(3, 4), sender: "assistant", at: "2027-02-10T14:05:30Z", text: "3. How would you compare paying per agent with paying per resolved conversation?" },
  ],
};

const FIN: DemoChat = {
  id: conv(4),
  name: "Intercom Fin vs Zendesk pricing",
  project: DEMO_TEAM_PROJECT,
  messages: [
    { id: msg(4, 1), sender: "human", at: "2027-02-23T09:12:00Z", text: "Compare Intercom Fin's per-resolution price with Zendesk's AI agent pricing for our claim." },
    { id: msg(4, 2), sender: "assistant", at: "2027-02-23T09:13:00Z", text: "Intercom prices Fin per resolution on top of seats; Zendesk bundles a number of automated resolutions per seat and charges for more. Both hedge between the two models." },
  ],
};

const REDTEAM: DemoChat = {
  id: conv(5),
  name: "Red-team plan for our artifact",
  project: null,
  messages: [
    { id: msg(5, 1), sender: "human", at: "2027-02-21T18:30:00Z", text: "Our team's artifact is a pricing calculator. What should the red team test first?" },
    { id: msg(5, 2), sender: "assistant", at: "2027-02-21T18:31:00Z", text: "Start with the assumptions: the resolution rate, the price per resolution, and what happens to the result when headcount falls by a third." },
  ],
};

const LISBON: DemoChat = {
  id: conv(6),
  name: "Weekend in Lisbon",
  project: null,
  messages: [
    { id: msg(6, 1), sender: "human", at: "2027-02-20T11:00:00Z", text: "Plan two days in Lisbon in March on a student budget." },
    { id: msg(6, 2), sender: "assistant", at: "2027-02-20T11:01:00Z", text: "Day one: Alfama on foot, the castle, and a fado bar in the evening. Day two: Belém by tram, then LX Factory." },
  ],
};

const VISA: DemoChat = {
  id: conv(7),
  name: "Letter for my visa appointment",
  project: null,
  messages: [
    { id: msg(7, 1), sender: "human", at: "2027-02-19T08:45:00Z", text: "Help me write a short letter to confirm my student visa appointment and ask about my bank statement." },
    { id: msg(7, 2), sender: "assistant", at: "2027-02-19T08:46:00Z", text: "Dear Sir or Madam, I am writing to confirm my appointment on 3 March and to ask whether a bank statement from the last 28 days is enough." },
  ],
};

const DISSERTATION: DemoChat = {
  id: conv(8),
  name: "Dissertation outline",
  project: OWN_PROJECT,
  messages: [
    { id: msg(8, 1), sender: "human", at: "2027-02-18T20:10:00Z", text: "Outline my individual dissertation chapter on platform regulation in the EU." },
    { id: msg(8, 2), sender: "assistant", at: "2027-02-18T20:11:00Z", text: "1. The Digital Markets Act's gatekeeper test. 2. Interoperability duties. 3. Enforcement so far. 4. What it means for AI assistants." },
  ],
};

const WHITEBOARD: DemoChat = {
  id: conv(9),
  name: "Photo of our whiteboard",
  project: DEMO_TEAM_PROJECT,
  messages: [{ id: msg(9, 1), sender: "human", at: "2027-02-17T15:20:00Z", blocks: [{ type: "image" }] }],
};

const UNTITLED: DemoChat = { id: conv(10), name: "", project: null, messages: [] };

function conversationJson(c: DemoChat) {
  const first = c.messages[0]?.at ?? "2027-02-16T12:00:00Z";
  const last = c.messages[c.messages.length - 1]?.at ?? first;
  return {
    uuid: c.id,
    name: c.name,
    summary: "",
    created_at: first,
    updated_at: last,
    account: { uuid: DEMO_ACCOUNT },
    project_uuid: c.project,
    chat_messages: c.messages.map((m, i) => {
      const blocks: Block[] = m.blocks ?? [{ type: "text", text: m.text ?? "" }];
      return {
        uuid: m.id,
        text: m.text ?? "",
        content: blocks,
        sender: m.sender,
        index: i,
        created_at: m.at,
        updated_at: m.at,
        attachments: [],
        files: [],
        parent_message_uuid: i === 0 ? "00000000-0000-4000-8000-000000000000" : c.messages[i - 1].id,
      };
    }),
  };
}

const DEMO_ACCOUNT = "7c3b9e10-2a4f-4b6d-8e1a-000000000ba1";

function zip(chats: DemoChat[]): Uint8Array {
  const users = [{ uuid: DEMO_ACCOUNT, full_name: "Bilal A.", email_address: "bilal.a@example.ac.uk", verified_phone_number: null }];
  const projects = [
    { uuid: DEMO_TEAM_PROJECT, name: "MG486 Team Alpha: Zendesk", description: "", is_private: false, is_starter_project: false, created_at: "2027-01-20T10:00:00Z", updated_at: "2027-02-20T10:00:00Z", docs: [] },
    { uuid: OWN_PROJECT, name: "Dissertation", description: "", is_private: true, is_starter_project: false, created_at: "2027-01-05T10:00:00Z", updated_at: "2027-02-18T10:00:00Z", docs: [] },
  ];
  return zipSync({
    "conversations.json": strToU8(JSON.stringify(chats.map(conversationJson))),
    "projects.json": strToU8(JSON.stringify(projects)),
    "users.json": strToU8(JSON.stringify(users)),
  });
}

/** The export a week earlier: the Zendesk chat had two messages, the interview chat read differently, the dossier was the same. */
function earlierChats(): DemoChat[] {
  const interview = {
    ...INTERVIEW,
    messages: INTERVIEW.messages.map((m) =>
      m.id === msg(3, 4) ? { ...m, text: "3. Would you rather pay per agent or per resolved conversation, and why?" } : m,
    ),
  };
  return [{ ...ZENDESK, messages: ZENDESK.messages.slice(0, 2) }, DOSSIER, interview];
}

/** This week's export: 10 chats. */
export const DEMO_EXPORT_FILE_NAME = "data-2027-02-24-bilal.zip";
export function demoExportZip(): Uint8Array {
  return zip([ZENDESK, DOSSIER, INTERVIEW, FIN, REDTEAM, LISBON, VISA, DISSERTATION, WHITEBOARD, UNTITLED]);
}
export function earlierExportZip(): Uint8Array {
  return zip(earlierChats());
}

/** Ids, for tests. */
export const DEMO = {
  zendesk: ZENDESK.id,
  dossier: DOSSIER.id,
  interview: INTERVIEW.id,
  fin: FIN.id,
  redteam: REDTEAM.id,
  lisbon: LISBON.id,
  visa: VISA.id,
  dissertation: DISSERTATION.id,
  whiteboard: WHITEBOARD.id,
  untitled: UNTITLED.id,
} as const;
