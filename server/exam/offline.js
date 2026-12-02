/**
 * Fallback bez LLM-a: skryptowany egzaminator + heurystyczna ocena.
 * Dzięki temu demo działa od pierwszej minuty po deployu, bez klucza API,
 * a jak klucz padnie w trakcie — rozmowa nie umiera.
 */

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

function analyse(text, topic) {
  const clean = String(text || '').trim();
  const words = clean.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const sentences = clean.split(/[.!?]+/).filter((s) => s.trim().length > 2).length || (words.length ? 1 : 0);
  const fillers = (clean.match(/\b(yyy+|eee+|hmm+|jakby|ogólnie|wiesz|normalnie|po prostu)\b/giu) || []).length;
  const lower = clean.toLowerCase();
  const hits = topic.keywords.filter((k) => lower.includes(k)).length;
  const unique = new Set(words.map((w) => w.toLowerCase())).size / Math.max(1, words.length);
  const avg = words.length / Math.max(1, sentences);

  // Długość + trafność tematyczna + różnorodność - wata
  let value = 1.5;
  if (words.length >= 8) value = 2;
  if (words.length >= 20) value = 2.8;
  if (words.length >= 45) value = 3.4;
  if (words.length >= 80) value = 3.8;
  value += Math.min(1, hits * 0.25);
  value += unique > 0.65 ? 0.3 : 0;
  value += avg >= 8 && avg <= 25 ? 0.25 : -0.2;
  value -= Math.min(0.8, fillers * 0.15);
  if (/\bnie wiem\b/i.test(clean) || words.length < 5) value = Math.min(value, 1.2);

  return { words: words.length, sentences, fillers, hits, unique, avg, value: clamp(Math.round(value * 2) / 2, 0, 5) };
}

function spread(value) {
  const wobble = (n) => clamp(Math.round((value + n) * 2) / 2, 0, 5);
  return {
    tresc: wobble(0.5),
    struktura: wobble(-0.5),
    jezyk: wobble(0),
    slownictwo: wobble(-0.5),
    plynnosc: wobble(0),
  };
}

/** Ocena bez modelu — używana też wtedy, gdy model zapomni zwrócić "score". */
export function heuristicScore(session, text) {
  const a = analyse(text, session.topic);
  return {
    value: a.value,
    label: a.value >= 4 ? 'pełna, samodzielna wypowiedź' : a.value >= 2.5 ? 'zalążek odpowiedzi' : 'za mało treści',
    why:
      a.value >= 4
        ? 'Trzymasz się tematu i mówisz pełnymi zdaniami.'
        : a.value >= 2.5
          ? 'Widać kierunek, ale brakuje przykładu i wniosku.'
          : 'Odpowiedź jest zbyt krótka, żebym mogła ją ocenić.',
    criteria: spread(a.value),
  };
}

export function offlineReaction({ session, text, reactOnly = false, prevPhase = null }) {
  const a = analyse(text, session.topic);
  const score = {
    value: a.value,
    label: a.value >= 4 ? 'pełna, samodzielna wypowiedź' : a.value >= 2.5 ? 'zalążek odpowiedzi' : 'za mało treści',
    why:
      a.value >= 4
        ? 'Trzymasz się tematu i mówisz pełnymi zdaniami.'
        : a.value >= 2.5
          ? 'Widać kierunek, ale brakuje przykładu i wniosku.'
          : 'Odpowiedź jest zbyt krótka, żebym mogła ją ocenić.',
    criteria: session.phase === 'zadanie1' || session.phase === 'zadanie2' ? spread(a.value) : undefined,
  };

  const unused = session.topic.followups.filter((q) => !session.memory.asked.includes(q));

  let say;
  let mood = 'warm';
  let gesture = 'none';

  if (reactOnly) {
    if (prevPhase === 'intro') {
      say = 'Świetnie, że jesteś.';
      mood = 'warm';
      gesture = 'handup';
      return {
        say,
        mood,
        gesture,
        score: null,
        memory: { facts: [], errors: [], strengths: [] },
      };
    }
    say =
      a.value >= 3
        ? 'Dobrze, to była konkretna odpowiedź.'
        : a.words < 12
          ? 'Dobrze, że próbujesz — pójdziemy krok dalej.'
          : 'Dziękuję, notuję to.';
    mood = a.value >= 3 ? 'pleased' : 'encouraging';
    gesture = 'ok';
    return {
      say,
      mood,
      gesture,
      score,
      memory: { facts: [], errors: a.fillers > 2 ? ['powtarzające się „yyy" i wtrącenia'] : [], strengths: [] },
    };
  }

  if (session.phase === 'intro') {
    say = 'Dobrze, zaczynamy.';
  } else if (session.phase === 'zadanie1') {
    if (a.words < 12) {
      say = 'Zatrzymajmy się na chwilę. Powiedz mi, o czym ta historia jest dla Ciebie — jednym zdaniem, własnymi słowami.';
      mood = 'encouraging';
      gesture = 'handup';
    } else {
      say = a.hits > 0 ? 'Dobrze, słyszę twoją tezę. Jest konkret.' : 'Dziękuję. Chciałabym teraz zawęzić temat.';
      mood = 'pleased';
      gesture = 'ok';
    }
  } else if (session.phase === 'pytania') {
    say = unused[0] || 'A co w tej sytuacji było najtrudniejsze dla bohatera?';
    mood = 'thinking';
    gesture = 'index';
  } else if (session.phase === 'zadanie2') {
    say = session.card.questions[session.phaseTurns % session.card.questions.length];
    mood = 'thinking';
    gesture = 'side';
  } else {
    const rep = offlineReport(session);
    const values = session.scores.map((x) => x.value);
    const avg = values.length ? Math.round((values.reduce((x, y) => x + y, 0) / values.length) * 10) / 10 : 0;
    say = `Dziękuję za rozmowę. Twoja średnia to ${avg} na 5. Na dobry początek: ${rep.tips[0]}`;
    mood = 'pleased';
    gesture = 'thumbup';
  }

  return {
    say,
    mood,
    gesture,
    score,
    memory: {
      facts: a.hits > 0 && a.words > 20 ? [`odnosi się do motywu: ${session.topic.keywords.find((k) => text.toLowerCase().includes(k))}`] : [],
      errors: a.fillers > 2 ? ['powtarzające się „yyy" i wtrącenia'] : [],
      strengths: a.words >= 45 ? ['potrafi mówić dłużej niż jedno zdanie'] : [],
    },
  };
}

export function offlineReport(session) {
  const scores = session.scores.filter((s) => s.criteria);
  const criteriaKeys = ['tresc', 'struktura', 'jezyk', 'slownictwo', 'plynnosc'];
  const avg = {};
  for (const key of criteriaKeys) {
    const values = scores.map((s) => s.criteria?.[key]).filter((v) => typeof v === 'number');
    avg[key] = values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : 0;
  }

  const worst = criteriaKeys.filter((k) => avg[k] > 0).sort((a, b) => avg[a] - avg[b])[0];

  return {
    summary:
      'Twoja wypowiedź ma zarys tezy, ale potrzebuje więcej konkretu: jednego przykładu omówionego do końca, zamiast kilku po jednym zdaniu. Najmocniej zabrakło wniosku, który połączyłby przykład z tematem.',
    tips: [
      'Zawsze kończ wypowiedź wnioskiem: „To pokazuje, że…".',
      'Jeden przykład > trzy wymienione tytuły.',
      worst ? `Popracuj nad kryterium „${worst}" — to dziś najsłabsze ogniwo.` : 'Nagraj się i policz, ile razy mówisz „yyy".',
    ],
    criteria: avg,
  };
}
