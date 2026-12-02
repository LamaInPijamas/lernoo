import { buildSystemPrompt, buildTurnPrompt, transition, CRITERIA, PHASE_LABEL, PHASES } from './prompt.js';
import { generateJson, llmMode } from './llm.js';
import { offlineReaction, offlineReport, heuristicScore } from './offline.js';
import { pickPair } from './topics.js';
import { AI_NOTE, CRISIS_TEXT, detectCrisis, disclosesAi, isAiQuestion, isCrisisReply } from './safety.js';

export const LIMITS = {
  maxUserTurns: 9,
  monologueMinWords: 12,
  maxFacts: 8,
  maxErrors: 6,
};

const MOODS = ['neutral', 'warm', 'thinking', 'encouraging', 'strict', 'pleased'];
const GESTURES = ['none', 'handup', 'index', 'ok', 'thumbup', 'thumbdown', 'side', 'shrug'];

/**
 * Wyciek „meta" do mowy: model potrafi w polu `say` odtworzyć instrukcje, nazwy pól
 * albo fragment persony. Uczeń wtedy słyszy prompt zamiast pytania. Tniemy to
 * dwutorowo: (1) podejrzane wzorce, (2) twardy limit długości wypowiedzi.
 */
const META_SIGNALS = [
  { re: /[{}]/, weight: 3, label: 'nawiasy JSON' },
  { re: /\bjson\b/i, weight: 3, label: 'json' },
  { re: /\bprompt|\binstrukcj|\bkontrakt|\bpersona\b/i, weight: 2, label: 'meta' },
  { re: /\b(score|mood|memory|report|phase|say)\b\s*[:=]/i, weight: 3, label: 'nazwy pol' },
  { re: /^\s*[-*#]\s/m, weight: 2, label: 'markdown' },
  { re: /jesteś pani\w* zofi|20-letnim doświadczeniem|rubryk|harness/i, weight: 3, label: 'persona' },
];

const SAFE_LINE = {
  intro: 'Dzień dobry. Zaczynamy?',
  zadanie1: 'Wróćmy do zadania. Opowiedz mi, co w tej historii jest dla Ciebie najważniejsze.',
  pytania: 'Wróćmy do tematu. Który fragment Twojej wypowiedzi uważasz za najważniejszy?',
  zadanie2: 'Wróćmy do karty. Opisz jeszcze raz to, co widzisz na obrazie.',
  ocena: 'Zakończmy tutaj. Przechodzę do oceny.',
};

export function capSpeech(text, max = 320) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('?'), cut.lastIndexOf('!'));
  if (lastStop > max * 0.4) return cut.slice(0, lastStop + 1).trim();
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim();
}

export function sanitizeSay(text, phase = 'zadanie1') {
  const hits = META_SIGNALS.filter((signal) => signal.re.test(text));
  const weight = hits.reduce((sum, signal) => sum + signal.weight, 0);
  if (weight >= 3) {
    console.warn(`[turn] wycięto meta-wypowiedź (${hits.map((h) => h.label).join(', ')}): ${text.slice(0, 100)}`);
    return SAFE_LINE[phase] || SAFE_LINE.zadanie1;
  }
  return capSpeech(text);
}

const wordCount = (text) => String(text || '').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const uniq = (arr, max) => [...new Set(arr.map((x) => String(x).trim()).filter(Boolean))].slice(-max);

export function createSession(id, { name = '' } = {}) {
  const seed = Date.now();
  const { topic, card } = pickPair(seed);
  return {
    id,
    student: { name },
    createdAt: Date.now(),
    updatedAt: Date.now(),
    phase: 'intro',
    phaseTurns: 0,
    userTurns: 0,
    monologueRetries: 0,
    pytaniaAnswers: 0,
    cardAnswers: 0,
    topic,
    card,
    transcript: [],
    scores: [],
    xp: 0,
    memory: { facts: [], errors: [], strengths: [], asked: [] },
    ended: false,
  };
}

export function greeting(session) {
  const say = `Dzień dobry. Jestem Zofia, program AI, i poprowadzę Twoją próbę egzaminu ustnego. Temat na dziś: „${session.topic.title}". Gotowy?`;
  pushAssistant(session, say);
  return {
    say,
    mood: 'warm',
    gesture: 'ok',
    phase: session.phase,
    score: null,
    report: null,
    progress: 5,
    ...snapshot(session),
  };
}

/* ---------------------------- maszyna stanów ---------------------------- */

function plan(session, text) {
  const prev = session.phase;
  const words = wordCount(text);
  let next = 'ocena';

  if (prev === 'intro') {
    next = 'zadanie1';
  } else if (prev === 'zadanie1') {
    next = words < LIMITS.monologueMinWords && session.monologueRetries < 1 ? 'zadanie1' : 'pytania';
  } else if (prev === 'pytania') {
    next = session.pytaniaAnswers >= 1 ? 'zadanie2' : 'pytania';
  } else if (prev === 'zadanie2') {
    next = session.cardAnswers >= 1 ? 'ocena' : 'zadanie2';
  }

  // Bezpiecznik: nigdy nie ciągniemy sesji w nieskończoność.
  if (session.userTurns + 1 >= LIMITS.maxUserTurns) next = 'ocena';

  return { prev, next, words };
}

function commit(session, { prev, next }) {
  session.userTurns += 1;

  if (prev === 'zadanie1' && next === 'zadanie1') session.monologueRetries += 1;
  if (prev === 'pytania') session.pytaniaAnswers += 1;
  if (prev === 'zadanie2') session.cardAnswers += 1;

  if (next !== prev) {
    session.phase = next;
    session.phaseTurns = 0;
    if (next === 'pytania') session.pytaniaAnswers = 0;
    if (next === 'zadanie2') session.cardAnswers = 0;
  } else {
    session.phaseTurns += 1;
  }
}

/* ------------------------------- tura ---------------------------------- */

export async function submitTurn(session, text) {
  const clean = String(text || '').trim().slice(0, 1200);
  session.transcript.push({ role: 'user', text: clean, at: Date.now() });

  // Kryzys ma pierwszeństwo przed egzaminem: bez modelu, bez faz, bez oceny.
  if (session.crisis || detectCrisis(clean)) return crisisTurn(session);

  const step = plan(session, clean);
  commit(session, step);

  // Wejście w fazę, która wnosi nowy materiał (temat / karta) — wtedy model tylko
  // komentuje i ocenia, a polecenie dokładamy z kodu, żeby nie rozjechało się z tematem.
  const setup = step.next !== step.prev && ['zadanie1', 'zadanie2'].includes(step.next)
    ? transition({ phase: step.next, session })
    : null;

  const raw = await react(session, clean, { reactOnly: Boolean(setup), prevPhase: step.prev });
  const turn = normalizeTurn(session, raw);

  // Model sam rozpoznał kryzys (reguła w skillu) → stały tekst w całości, nie przez capSpeech.
  if (isCrisisReply(turn.say)) return crisisTurn(session);

  let say = sanitizeSay(turn.say, session.phase);
  turn.say = say;

  if (setup) {
    say = `${trimSentences(say, 1)} ${setup.say}`.trim();
    turn.mood = setup.mood;
    turn.gesture = setup.gesture;
  }

  // Pytanie „jesteś człowiekiem?” — odpowiedź wprost, niezależnie od modelu (zasada 1).
  if (isAiQuestion(clean) && !disclosesAi(say)) say = `${AI_NOTE} ${say}`.trim();

  // Ocena i pamięć
  // Model czasem zapomina o polu "score" (szczególnie gdy fazą jest pytanie).
  // Dłuższa odpowiedź zawsze dostaje ocenę — inaczej panel i XP kłamią.
  if (!turn.score && step.prev !== 'intro' && step.words >= 12) {
    turn.score = heuristicScore(session, clean);
  }

  // Powitanie to nie odpowiedź na pytanie — nie ma czego oceniać.
  if (turn.score && step.prev !== 'intro') {
    session.scores.push({ ...turn.score, turn: session.userTurns, phase: session.phase });
    session.xp += Math.round(turn.score.value * 12);
  }

  if (turn.memory) {
    session.memory.facts = uniq([...session.memory.facts, ...turn.memory.facts], LIMITS.maxFacts);
    session.memory.errors = uniq([...session.memory.errors, ...turn.memory.errors], LIMITS.maxErrors);
    session.memory.strengths = uniq([...session.memory.strengths, ...turn.memory.strengths], 5);
  }
  if (say.includes('?') && session.phase !== 'ocena') {
    session.memory.asked = uniq([...session.memory.asked, say], 6);
  }

  pushAssistant(session, say);

  const isFinal = session.phase === 'ocena';
  if (isFinal) session.ended = true;

  const report = isFinal ? buildReport(session, turn.report) : null;

  return {
    say,
    mood: turn.mood,
    gesture: turn.gesture,
    phase: session.phase,
    score: turn.score || null,
    report,
    progress: progressOf(session),
    ...snapshot(session),
  };
}

/**
 * Odpowiedź kryzysowa: stały tekst w całości (bez capSpeech i trimSentences, żeby nie zgubić
 * numerów 116 111 / 116 123 / 112), bez oceny i bez zmiany fazy. Sesja zostaje zablokowana —
 * kolejne tury dostają ten sam tekst, nauka wraca dopiero w nowej sesji.
 */
function crisisTurn(session) {
  session.crisis = true;
  pushAssistant(session, CRISIS_TEXT);
  return {
    say: CRISIS_TEXT,
    mood: 'neutral',
    gesture: 'none',
    phase: session.phase,
    score: null,
    report: null,
    progress: progressOf(session),
    ...snapshot(session),
  };
}

async function react(session, text, { reactOnly = false, prevPhase = null } = {}) {
  if (llmMode() === 'gemini') {
    const out = await generateJson({
      system: buildSystemPrompt(session, { reactOnly, prevPhase }),
      user: buildTurnPrompt(session, text),
      temperature: session.phase === 'ocena' ? 0.6 : 0.85,
    });
    if (out) return out;
  }
  return offlineReaction({ session, text, reactOnly, prevPhase });
}

function normalizeTurn(session, raw) {
  const out = {
    say: typeof raw?.say === 'string' && raw.say.trim() ? raw.say.trim() : 'Dziękuję.',
    mood: MOODS.includes(raw?.mood) ? raw.mood : 'warm',
    gesture: GESTURES.includes(raw?.gesture) ? raw.gesture : 'none',
    score: null,
    memory: { facts: [], errors: [], strengths: [] },
    report: null,
  };

  out.say = out.say.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').slice(0, 700);

  if (raw?.score && typeof raw.score === 'object') {
    const value = clamp(Number(raw.score.value) || 0, 0, 5);
    const criteria = raw.score.criteria && typeof raw.score.criteria === 'object' ? raw.score.criteria : null;
    out.score = {
      value: Math.round(value * 2) / 2,
      label: String(raw.score.label || '').slice(0, 60) || 'ocena',
      why: String(raw.score.why || '').slice(0, 200),
      criteria: criteria
        ? Object.fromEntries(CRITERIA.map((k) => [k, clamp(Number(criteria[k]) || 0, 0, 5)]))
        : undefined,
    };
  }

  if (raw?.memory) {
    out.memory.facts = toList(raw.memory.facts);
    out.memory.errors = toList(raw.memory.errors);
    out.memory.strengths = toList(raw.memory.strengths);
  }

  if (raw?.report) {
    out.report = {
      summary: String(raw.report.summary || '').slice(0, 600),
      tips: toList(raw.report.tips).slice(0, 3),
    };
  }

  return out;
}

const toList = (v) => (Array.isArray(v) ? v.map((x) => String(x).slice(0, 140)) : []);

function trimSentences(text, n) {
  const parts = String(text).split(/(?<=[.!?])\s+/).filter(Boolean);
  return parts.slice(0, n).join(' ');
}

function pushAssistant(session, say) {
  session.transcript.push({ role: 'assistant', text: say, at: Date.now() });
  session.updatedAt = Date.now();
}

/* ------------------------------ raport --------------------------------- */

function criteriaAverages(session) {
  const out = {};
  for (const key of CRITERIA) {
    const values = session.scores.map((s) => s.criteria?.[key]).filter((v) => typeof v === 'number');
    out[key] = values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : 0;
  }
  return out;
}

export function buildReport(session, llmReport) {
  const criteria = criteriaAverages(session);
  const values = session.scores.map((s) => s.value);
  const overall = values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : 0;
  const fallback = offlineReport(session);

  return {
    overall,
    answers: values.length,
    criteria,
    summary: llmReport?.summary || fallback.summary,
    tips: llmReport?.tips?.length ? llmReport.tips : fallback.tips,
    xp: session.xp,
    student: session.student?.name || '',
    topic: session.topic.title,
  };
}

export function progressOf(session) {
  const index = PHASES.indexOf(session.phase);
  const base = (index / (PHASES.length - 1)) * 100;
  const within = session.phase === 'intro' ? 0 : Math.min(1, session.phaseTurns / 3) * (100 / (PHASES.length - 1));
  return Math.round(clamp(base + within, 0, 100));
}

export function snapshot(session) {
  return {
    phase: session.phase,
    phaseLabel: PHASE_LABEL[session.phase],
    progress: progressOf(session),
    xp: session.xp,
    ended: session.ended,
    crisis: Boolean(session.crisis),
    student: { name: session.student?.name || '' },
    topic: session.topic,
    card: session.card,
    memory: {
      facts: session.memory.facts,
      errors: session.memory.errors,
      strengths: session.memory.strengths,
    },
    scores: session.scores.map((s) => ({ value: s.value, label: s.label, why: s.why, phase: s.phase })),
    turn: session.userTurns,
    modes: { llm: llmMode() },
  };
}

export { PHASES, PHASE_LABEL };
