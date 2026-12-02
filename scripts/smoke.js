#!/usr/bin/env node
/**
 * Test dymny backendu: sprawdza, że harness przechodzi wszystkie fazy
 * i domyka raport. Nie potrzebuje klucza API — działa też w trybie offline.
 *
 * Użycie:  node server/index.js  (w drugim terminalu)  +  npm run smoke
 *          BASE_URL=https://twoja-domena.pl npm run smoke
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

const ANSWERS = [
  'Tak, jestem gotowy.',
  'Uważam, że miasto naprawdę kształtuje człowieka. Bohater, o którym myślę, mieszka w kamienicy wśród ludzi, ale czuje się w tłumie sam. To pokazuje, że przestrzeń miasta nie daje bliskości automatycznie, trzeba jej szukać.',
  'Najważniejsze jest podwórko, bo tam ludzie rozmawiają po pracy. To jest prawdziwa wspólnota, a nie tylko przejście z bramy na ulicę.',
  'Na wsi byłoby inaczej, bo wszyscy się znają, ale też wszystko o wszystkich wiedzą. Miasto daje wolność i samotność jednocześnie.',
  'Na karcie widzę okno kamienicy i jedno zapalone światło. Reszta okien jest ciemna, więc dom jest prawie pusty.',
  'To światło jest jak ktoś, kto jeszcze czeka na drugiego człowieka. Obraz mówi o nadziei, która nie gaśnie do końca.',
];

const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};

async function call(path, options) {
  const res = await fetch(BASE + path, {
    headers: { 'content-type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

console.log(`Test dymny: ${BASE}`);

const health = await call('/api/health');
check(health.status === 200 && health.data.ok, `health zwrócił ${health.status}`);
console.log(`  tryb: llm=${health.data.llm} tts=${health.data.tts}`);

const session = await call('/api/session', { method: 'POST', body: JSON.stringify({ name: 'Marek' }) });
check(session.status === 200, `POST /api/session zwrócił ${session.status}`);
check(typeof session.data.say === 'string' && session.data.say.length > 20, 'brak powitania');
check(session.data.student?.name === 'Marek', 'imię ucznia nie trafiło do sesji');
check(session.data.phase === 'intro', `start w fazie ${session.data.phase}, oczekiwano intro`);

const id = session.data.id;
const phases = new Set([session.data.phase]);
let report = null;

for (const answer of ANSWERS) {
  const turn = await call(`/api/session/${id}/turn`, {
    method: 'POST',
    body: JSON.stringify({ text: answer }),
  });
  if (turn.status !== 200) {
    failures.push(`tura zwróciła ${turn.status}: ${turn.data.error || ''}`);
    break;
  }
  phases.add(turn.data.phase);
  check(typeof turn.data.say === 'string' && turn.data.say.length > 3, 'pusta wypowiedź egzaminatora');
  check(turn.data.say.length < 900, 'wypowiedź egzaminatora jest za długa na mowę');
  if (turn.data.ended) {
    report = turn.data.report;
    break;
  }
}

for (const phase of ['intro', 'zadanie1', 'pytania', 'zadanie2', 'ocena']) {
  check(phases.has(phase), `faza "${phase}" nie wystąpiła`);
}

check(report, 'sesja nie zakończyła się raportem');
if (report) {
  check(typeof report.overall === 'number', 'raport bez wyniku ogólnego');
  check(Object.keys(report.criteria || {}).length === 5, 'raport bez 5 kryteriów');
  check(Array.isArray(report.tips) && report.tips.length === 3, 'raport bez 3 rad');
  console.log(`  wynik: ${report.overall}/5, XP: ${report.xp}`);
}

const tts = await call(`/api/session/${id}/tts`, {
  method: 'POST',
  body: JSON.stringify({ text: 'To jest test głosu.', mood: 'warm' }),
});
check(tts.status === 200, `TTS zwrócił ${tts.status}`);
console.log(`  TTS: ${tts.data.audio ? 'audio PCM z Gemini' : 'fallback przeglądarki'}`);

console.log(`  fazy: ${[...phases].join(' → ')}`);

if (failures.length) {
  console.error('\nPROBLEMY:');
  for (const failure of failures) console.error('  -', failure);
  process.exit(1);
}

console.log('\nOK — harness, raport i TTS odpowiadają.');
