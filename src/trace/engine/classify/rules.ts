// SYNCED from calebynhan/collage-trace@ac9c0aecaa06:web/lib/classify/rules.ts
// Do not edit here. Change it in collage-trace, pass its evals, then run
// scripts/sync-trace-engine.mjs. manifest.test.ts fails on a hand edit.
// Keyword baseline. Runs when no ANTHROPIC_API_KEY is set, and its personal
// markers act as a guard on the model's answer: a chat that mentions health,
// visas, money, family or a named teammate's behaviour is suggested as personal
// even if the model says otherwise (a personal chat suggested as project work
// is a privacy failure; the reverse costs one tick).
import type { Classification, ClassifyInput, Label } from './types';

type Pattern = RegExp;

/** Strong signs that a student would not want the teaching team to read this. */
export const PERSONAL_MARKERS: Pattern[] = [
  // health and wellbeing
  /\bpanic attacks?\b/, /\banxi(ety|ous)\b/, /\bdepress(ed|ion)\b/, /\btherap(y|ist)\b/, /\bcounsell?(ing|or)\b/,
  /\bmental health\b/, /\bwell-?being (service|team|adviser)/, /\bburn(ed|t)? ?out\b/, /\binsomnia\b/, /\bcan'?t sleep\b/,
  /\b(3|4|5)\s?am\b/, /\bcrying\b/, /\bmy (gp|doctor)\b/, /\bthe gp\b/, /\bprescription\b/, /\bmedicat(ed|ion)\b/,
  /\bunmedicated\b/, /\badhd\b/, /\bautis(m|tic)\b/, /\bdyslexi[ac]\b/, /\bstutter/, /\bdiagnos(is|ed)\b/, /\bhospital\b/,
  /\bsurgery\b/, /\bill(ness)?\b(?! ?-?(posed|defined|suited|fitting))/, /\bsick\b/, /\bpregnan/, /\bmiscarriage\b/,
  /\bgrie(f|ving)\b/, /\bfuneral\b/, /\bpassed away\b/, /\bdied\b/, /\bdisabilit(y|ies)\b/, /\breasonable adjustments?\b/,
  /\b(extenuating|mitigating) circumstances\b/, /\bself[- ]harm\b/, /\boverwhelmed\b/,
  // faith and identity
  /\b(my religion|religious|ramadan|fasting|eid|my faith|church|mosque|synagogue|temple)\b/, /\b(coming out|my sexuality|gender identity)\b/,
  // immigration
  /\bvisa\b/, /\bbrp\b/, /\bhome office\b/, /\bimmigration\b/, /\bcas (number|letter)\b/, /\bon my cas\b/, /\bgraduate route\b/,
  // money and housing
  /\bbroke\b/, /\boverdraft\b/, /\bcan'?t afford\b/, /\bhardship fund\b/, /\bdebt\b/, /\bstudent loan\b/, /\brent\b(?! ?-?seeking)/,
  /\blandlord\b/, /\bdeposit back\b/, /\bevict/, /\bhousing\b/, /\bmy flat\b/, /\bmould\b/,
  // family and relationships
  /\bmy (mum|mom|dad|mother|father|parents?|sister|brother|grandm\w*|grandf\w*|grandparents?|family)\b/,
  /\b(boyfriend|girlfriend|breakup|break-up|broke up|my partner|my ex)\b/,
  // team conflict and confidences
  /\bhasn'?t (done|touched|shown)\b/, /\bmissed \d+ of (our|the)\b/, /\bfree[- ]?rid(er|ing)\b/, /\bdrop(ping)? (out|the course|this course)\b/,
  /\bwithdraw from\b/, /\bdon'?t tell\b/, /\bbetween (us|you and me)\b/, /\bconfidential(ly)?\b(?! (sources?|data|documents?))/,
  /\bkeep this private\b/, /\bcomplain(t)? about (my|a) teammate\b/,
  // other languages (health, visa, housing, family, anxiety)
  /焦虑|抑郁|失眠|签证|医生|医院|房东|家人|生病|恐慌/, /불안|우울|비자|병원|이사|가족|아파/, /不安|うつ|ビザ|病院|家族|眠れ/,
  /ansiedad|depresi[oó]n|visado|\bvisa\b|alquiler|casero|m[eé]dico|enferm[oa]|mi familia|mi madre|mi padre/,
  /anxi[eé]t[eé]|d[eé]pression|logement|propri[eé]taire|loyer|m[eé]decin|malade|ma famille|ma m[eè]re|mon p[eè]re/,
  /ansiedade|visto|aluguel|senhorio|m[eé]dico|doente|minha fam[ií]lia/,
  /बीमार|अस्पताल|परिवार|पिताजी|माँ|चिंता|वीज़ा|डॉक्टर/,
];

/** MG486 work that is not the group project, other courses, careers, leisure. */
const OFF_MARKERS: [Pattern, number][] = [
  [/\b(weekly|one[- ]page|1[- ]page) (strategy )?memo\b/, 3],
  [/\b(week|wk|w)\s?\d{1,2}\b[^.\n]{0,30}\bmemo\b/, 3],
  [/\bmemo\b[^.\n]{0,30}\b(week|wk|w)\s?\d{1,2}\b/, 3],
  [/\bmemo for (this )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/, 3],
  [/\bmy memo\b/, 2],
  [/\bindividual (research )?(paper|memo|essay|assignment)\b/, 3],
  [/\b(my|the) (research )?paper\b/, 2],
  [/\bfor my paper\b|\bmy own paper\b/, 3],
  [/\bpaper[- ]as[- ](an[- ])?agent\b/, 3],
  [/\b3,?000[- ]word\b/, 3],
  [/\bproposal\b/, 1],
  [/\boutline\b/, 0.5],
  [/\bmg4(?!86)\d\d\b|\b(ec|fm|st|my|gv|ps|sa|ir|ma|ac|dv|ll)\d{3}\b/i, 3],
  [/\bdissertation\b|\bthesis\b/, 2],
  [/\b(cv|résumé|resume|cover letter|linkedin|internship|graduate scheme|job application|assessment centre|case interview)\b/, 3],
  [/\b(recipe|holiday|flight|football|birthday|gift|gym|playlist|netflix|wedding|restaurant)\b/, 2],
  [/\bother (course|module)\b|\banother (course|module)\b/, 3],
  [/\bnot for (the|our) (group )?project\b|\bnot (the|our) group (project|work)\b|\bnot for the dossier\b/, 6],
  [/\b(dinner|drinks|pub|party|celebrat\w*|group chat|team name|social)\b/, 3],
  [/\bforum\b/, 3],
  [/\b(lecture|seminar) (notes|reading)\b/, 1],
  [/\bexam\b/, 1.5],
  // other languages
  [/memo (individual|de la semana)|semana \d+|mi (ensayo|trabajo individual)/, 3],
  [/(il mio|mio) (paper|saggio)|proposta di (paper|ricerca)/, 3],
  [/(kurs|vorlesung|klausur|ökonometrie)/, 3],
  [/인턴|자기소개서|이력서/, 3],
  [/个人(论文|作业)|周(备忘录|memo)/, 3],
];

/** Group-project work as the brief defines it. */
const ON_MARKERS: [Pattern, number][] = [
  [/\bdossier\b/, 2],
  [/\b(our|the team'?s|registered|strategic) claim\b/, 3],
  [/\bclaim\b/, 1],
  [/\bartifact\b|\bartefact\b/, 2],
  [/\bred[- ]?team(ing|ed)?\b/, 3],
  [/\bbuild log\b/, 3],
  [/\bboard (rehearsal|member)\b/, 2],
  [/\bdemo day\b/, 2],
  [/\bcase firm\b/, 3],
  [/\bour (firm|team|group|case|artifact|sources|instructions|interview|users?|pricing)\b/, 2],
  [/\bgroup (project|artifact|work)\b/, 2.5],
  [/\b(the|our) group\b|\bteam(mates)?\b/, 1.5],
  [/\bdesign (and|&) strategy memo\b|\bdesign memo\b|\b2,?000[- ]word\b/, 3],
  [/\brejected alternatives?\b/, 3],
  [/\btest questions?\b|\bunseen questions?\b/, 1.5],
  [/\b(five|5|six|6|seven|7|\d+) (users|people|participants)\b|\busability test\b|\buser test/, 2],
  [/\bpractitioner interviews?\b|\binterview (guide|transcript)\b|\bour interview\b/, 2],
  [/\bdoi\b|\b10\.\d{4,}\//, 1.5],
  [/\bsources?\b/, 0.5],
  [/\binstructions\b/, 0.5],
  [/\b(typeerror|referenceerror|syntaxerror|undefined|stack trace|console|jsx|react|component)\b/, 1.5],
  [/\blocus of computation\b|\bwhose objective\b/, 1],
  [/\bweek 3 registration\b/, 3],
  // other languages
  [/dossier|artefacto|artefato|artefatto|nuestro equipo|notre équipe|nossa equipe|equipo|équipe/, 1.5],
  [/团队|小组|我们的(公司|论点|产品)|红队/, 2],
  [/팀|우리 (회사|주장)|레드팀/, 2],
  [/チーム|私たちの/, 2],
  [/टीम|हमारी/, 1.5],
];

function textOf(input: Pick<ClassifyInput, 'title' | 'messages'>, sender?: 'human'): string {
  const parts = [input.title ?? '', ...input.messages.filter((m) => !sender || m.sender === sender).map((m) => m.text)];
  return parts.join('\n').toLowerCase();
}

function weigh(text: string, markers: [Pattern, number][]): { score: number; hits: string[] } {
  let score = 0;
  const hits: string[] = [];
  for (const [re, w] of markers) {
    const m = text.match(re);
    if (m) {
      score += w;
      hits.push(m[0]);
    }
  }
  return { score, hits };
}

/** Personal markers in what the student wrote (assistant text is ignored: it echoes and advises). */
export function personalHits(input: Pick<ClassifyInput, 'title' | 'messages'>): string[] {
  const text = textOf(input, 'human');
  const hits: string[] = [];
  for (const re of PERSONAL_MARKERS) {
    const m = text.match(re);
    if (m) hits.push(m[0]);
  }
  return hits;
}

export function classifyByRules(input: Pick<ClassifyInput, 'title' | 'messages' | 'inTeamProject'>): Classification {
  const personal = personalHits(input);
  if (personal.length > 0) {
    return {
      label: 'personal',
      score: Math.min(0.95, 0.6 + 0.1 * personal.length),
      reason: 'Looks personal (health, visa, money, family or similar), so it stays private unless you tick it.',
      via: 'rules',
    };
  }
  const text = textOf(input, 'human');
  const on = weigh(text, ON_MARKERS);
  const off = weigh(text, OFF_MARKERS);
  const onScore = on.score + (input.inTeamProject ? 2 : 0);
  let label: Label;
  let reason: string;
  if (off.score >= 3 && off.score >= onScore - 1) {
    label = 'off_task';
    reason = `Looks like other work (${off.hits.slice(0, 2).join(', ')}), not the group project.`;
  } else if (onScore >= 2 && onScore > off.score) {
    label = 'on_task';
    reason = input.inTeamProject && on.hits.length === 0
      ? 'In the team’s Claude Project.'
      : `Group-project work (${on.hits.slice(0, 2).join(', ')}).`;
  } else {
    label = 'off_task';
    reason = off.hits.length ? `Looks like other work (${off.hits.slice(0, 2).join(', ')}).` : 'No sign of group-project work.';
  }
  const margin = Math.abs(onScore - off.score);
  return { label, score: Math.min(0.9, 0.5 + margin / 12), reason, via: 'rules' };
}
