import * as api from './api.js';
import { Avatar } from './avatar.js';
import { createRecognizer, speechSupported } from './speech.js';

const $ = (selector) => document.querySelector(selector);

const el = {
  body: document.body,
  start: $('#start'),
  name: $('#name'),
  nameHint: $('#name-hint'),
  who: $('#who'),
  whoName: $('#who-name'),
  reportWho: $('#report-who'),
  intro: $('#intro'),
  introNote: $('#intro-note'),
  avatar: $('#avatar'),
  stage: $('#stage'),
  line: $('#line'),
  nameplate: $('#nameplate'),
  score: $('#score'),
  scoreValue: $('#score-value'),
  scoreLabel: $('#score-label'),
  xp: $('#stat-xp'),
  timer: $('#stat-timer'),
  rundown: $('#rundown'),
  railNote: $('#rail-note'),
  topicCard: $('#topic-card'),
  topicTitle: $('#topic-title'),
  topicBrief: $('#topic-brief'),
  cardCard: $('#card-card'),
  cardImg: $('#card-img'),
  cardCaption: $('#card-caption'),
  memory: $('#memory'),
  heardCard: $('#heard-card'),
  heard: $('#heard'),
  mic: $('#mic'),
  hint: $('#hint'),
  levels: $('#levels'),
  typebar: $('#typebar'),
  typed: $('#typed'),
  report: $('#report'),
  reportClose: $('#report-close'),
  reportOverall: $('#report-overall'),
  reportBars: $('#report-bars'),
  reportSummary: $('#report-summary'),
  reportTips: $('#report-tips'),
  again: $('#again'),
  reportPrint: $('#report-print'),
  reportBtn: $('#btn-report'),
};

const PHASE_ORDER = ['intro', 'zadanie1', 'pytania', 'zadanie2', 'ocena'];
const CRITERIA_LABEL = {
  tresc: 'treść',
  struktura: 'struktura',
  jezyk: 'język',
  slownictwo: 'słownictwo',
  plynnosc: 'płynność',
};

const HINTS = {
  loading: 'Ładuję awatara…',
  idle: 'Mikrofon wyłączony — kliknij, żeby wrócić do rozmowy.',
  listening: 'Mikrofon włączony. Mów, kiedy chcesz — wyślę, gdy skończysz.',
  thinking: 'Notuję i oceniam…',
  speaking: 'Pani Zofia mówi.',
  blocked: 'Mikrofon zablokowany. Wpisz odpowiedź w polu poniżej.',
};

const state = {
  sessionId: null,
  avatar: null,
  recognizer: null,
  busy: false,
  micArmed: false,
  levelsTimer: null,
  startedAt: 0,
  clock: null,
  lastReport: null,
};

/* ------------------------------- pomocnicze ----------------------------- */

const setStatus = (status) => {
  el.body.dataset.state = status;
  el.hint.textContent = HINTS[status] || HINTS.idle;
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(total / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/* --------------------------------- rail -------------------------------- */

function updateRail(phase) {
  const current = PHASE_ORDER.indexOf(phase);
  for (const li of el.rundown.children) {
    const index = PHASE_ORDER.indexOf(li.dataset.phase);
    li.dataset.status = index < current ? 'done' : index === current ? 'now' : 'todo';
  }
  el.railNote.textContent =
    phase === 'ocena' ? 'Po ocenie dostajesz raport z pięcioma kryteriami.' : 'Około 6 minut mówienia.';
}

/* -------------------------------- pamięć ------------------------------- */

function renderMemory(memory) {
  const chips = [];
  (memory?.facts || []).forEach((text) => chips.push({ text, kind: '' }));
  (memory?.errors || []).forEach((text) => chips.push({ text, kind: 'err' }));
  (memory?.strengths || []).forEach((text) => chips.push({ text, kind: 'good' }));

  el.memory.replaceChildren();
  if (!chips.length) {
    const empty = document.createElement('span');
    empty.className = 'chip muted';
    empty.textContent = 'Jeszcze nic nie zapisałam.';
    el.memory.append(empty);
    return;
  }
  for (const chip of chips.slice(-6)) {
    const node = document.createElement('span');
    node.className = `chip ${chip.kind}`.trim();
    node.textContent = chip.text;
    el.memory.append(node);
  }
}

function renderScore(score) {
  if (!score) {
    el.score.hidden = true;
    return;
  }
  el.score.hidden = false;
  el.scoreValue.textContent = String(score.value).replace('.', ',');
  el.scoreLabel.textContent = score.label || '';
}

/* -------------------------------- tura --------------------------------- */

function applyTurn(turn) {
  el.line.textContent = turn.say;
  el.xp.textContent = turn.xp ?? 0;
  updateRail(turn.phase);
  renderScore(turn.score);
  renderMemory(turn.memory);

  if (turn.topic) {
    el.topicCard.hidden = false;
    el.topicTitle.textContent = turn.topic.title;
    el.topicBrief.textContent = turn.topic.brief;
  }

  const showCard = turn.card && PHASE_ORDER.indexOf(turn.phase) >= PHASE_ORDER.indexOf('zadanie2');
  if (showCard) {
    el.cardCard.hidden = false;
    if (el.cardImg.getAttribute('src') !== turn.card.src) el.cardImg.src = turn.card.src;
    el.cardCaption.textContent = turn.card.caption;
  }
}

async function speak(turn) {
  if (!state.sessionId) return;
  setStatus('speaking');

  if (state.avatar?.ready) {
    state.avatar.setMood(turn.mood);
    if (turn.gesture && turn.gesture !== 'none') {
      setTimeout(() => state.avatar.gesture(turn.gesture), 250);
    }
  }

  let played = false;
  try {
    const tts = await api.requestTts(state.sessionId, turn.say, turn.mood);
    if (tts?.audio) {
      const result = state.avatar?.speakPcm(tts);
      if (result?.durationMs) {
        await wait(result.durationMs);
        played = true;
      }
    }
  } catch {
    /* lecimy na lektorze przeglądarki */
  }

  if (!played) played = (await state.avatar?.speakBrowser(turn.say)) ?? false;
  if (!played) played = await speakSystem(turn.say);
  if (!played) await wait(Math.min(9000, 55 * turn.say.length));

  if (state.micArmed) {
    setStatus('listening');
    state.recognizer?.resume();
    pulseLevels();
  } else {
    setStatus('idle');
  }
}

/* Lektor systemowy — ostatnia linia obrony, gdy nie ma ani awatara, ani TTS z API. */
function speakSystem(text) {
  if (!('speechSynthesis' in window)) return Promise.resolve(false);
  return new Promise((resolve) => {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pl-PL';
    utterance.rate = 0.98;
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith('pl'));
    if (voice) utterance.voice = voice;

    let started = false;
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      clearTimeout(limit);
      resolve(value);
    };
    // Czasem synteza nie rusza wcale (brak głosów / przeglądarka bez audio).
    const guard = setTimeout(() => {
      if (!started) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* nic */
        }
        finish(false);
      }
    }, 1600);
    const limit = setTimeout(() => finish(started), Math.min(90000, 400 + text.length * 90));

    utterance.onstart = () => {
      started = true;
    };
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    window.speechSynthesis.speak(utterance);
  });
}

/* ------------------------------ mikrofon ------------------------------- */

function pulseLevels() {
  clearInterval(state.levelsTimer);
  const bars = [...el.levels.children];
  state.levelsTimer = setInterval(() => {
    bars.forEach((bar) => {
      bar.style.height = `${3 + Math.random() * 11}px`;
    });
  }, 90);
}

function stopLevels() {
  clearInterval(state.levelsTimer);
  for (const bar of el.levels.children) bar.style.height = '3px';
}

function toggleMic() {
  if (!state.recognizer) {
    el.typed.focus();
    el.hint.textContent = HINTS.blocked;
    return;
  }

  // Klik = wyłącz/włącz na stałe. Mikrofon sam się nie wyłącza.
  if (state.micArmed) {
    state.micArmed = false;
    state.recognizer.disable();
    stopLevels();
    setStatus('idle');
    return;
  }

  state.micArmed = true;
  setStatus('listening');
  pulseLevels();
  state.recognizer.resume();
}

/* ------------------------------ odpowiedź ------------------------------ */

async function submitAnswer(text) {
  const clean = String(text || '').trim();
  if (!clean || state.busy) return;

  state.busy = true;
  state.recognizer?.pause();
  stopLevels();
  setStatus('thinking');
  // Barge-in: uczeń zaczyna mówić → egzaminatorka natychmiast przestaje.
  state.avatar?.stop();
  state.avatar?.lookAway();

  el.heardCard.hidden = false;
  el.heard.textContent = clean;

  try {
    const turn = await api.sendTurn(state.sessionId, clean);
    state.busy = false;
    applyTurn(turn);

    if (turn.ended) {
      state.micArmed = false;
      state.recognizer?.disable();
      stopLevels();
    }

    await speak(turn);
    if (turn.ended && turn.report) showReport(turn.report);
  } catch (error) {
    state.busy = false;
    setStatus('idle');
    el.line.textContent =
      error.status === 404
        ? 'Ta sesja wygasła. Odśwież stronę, żeby zacząć nową.'
        : 'Nie udało się wysłać odpowiedzi. Spróbuj jeszcze raz.';
  }
}

/* -------------------------------- raport ------------------------------- */

function showReport(report) {
  state.lastReport = report;
  el.reportOverall.textContent = String(report.overall).replace('.', ',');
  el.reportBars.replaceChildren();

  for (const [key, label] of Object.entries(CRITERIA_LABEL)) {
    const value = report.criteria?.[key] ?? 0;
    const row = document.createElement('div');
    row.className = 'bar';
    row.innerHTML = `
      <span>${label}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${Math.round((value / 5) * 100)}%"></span></span>
      <span>${String(value).replace('.', ',')}</span>
    `;
    el.reportBars.append(row);
  }

  el.reportSummary.textContent = report.summary || '';
  el.reportTips.replaceChildren(
    ...(report.tips || []).map((tip) => {
      const li = document.createElement('li');
      li.textContent = tip;
      return li;
    }),
  );

  el.report.hidden = false;
  el.reportBtn.hidden = false;
  el.report.querySelector('.primary')?.focus();
}

/* --------------------------------- start ------------------------------- */

/** Imię jest wymagane — bez niego nie ma egzaminu. */
function readName() {
  return el.name.value.replace(/\s+/g, ' ').trim().slice(0, 40);
}

function nameIsValid(name) {
  return name.length >= 2;
}

function syncStartState() {
  const ok = nameIsValid(readName());
  el.start.disabled = !ok;
  el.nameHint.textContent = ok
    ? 'Egzaminatorka zwróci się do Ciebie po imieniu.'
    : 'Wpisz imię (co najmniej 2 znaki), żeby zacząć.';
}

function setStudent(name) {
  el.who.hidden = false;
  el.whoName.textContent = name;
  el.reportWho.textContent = `Raport dla: ${name}`;
  el.reportWho.hidden = false;
}

async function startExam() {
  const name = readName();
  if (!nameIsValid(name)) {
    el.name.focus();
    syncStartState();
    return;
  }

  try {
    localStorage.setItem('lernoo:name', name);
  } catch {
    /* tryb prywatny — trudno */
  }

  setStudent(name);
  el.start.disabled = true;
  el.intro.classList.add('is-leaving');
  setTimeout(() => {
    el.intro.hidden = true;
  }, 520);

  state.startedAt = Date.now();
  state.clock = setInterval(() => {
    el.timer.textContent = formatTime(Date.now() - state.startedAt);
  }, 1000);

  try {
    const session = await api.createSession(name);
    state.sessionId = session.id;
    applyTurn(session);
    resetSessionUi();
    el.mic.hidden = false;
    el.mic.focus({ preventScroll: true });
    await speak(session);

    if (!session.ended) {
      state.micArmed = true;
      state.recognizer?.resume();
      pulseLevels();
      setStatus('listening');
    }
  } catch (error) {
    el.start.disabled = false;
    el.introNote.textContent = 'Serwer nie odpowiada. Sprawdź, czy backend działa, i spróbuj ponownie.';
    el.intro.classList.remove('is-leaving');
    el.intro.hidden = false;
    console.error(error);
  }
}

function resetSessionUi() {
  state.micArmed = false;
  el.heardCard.hidden = true;
  el.heard.textContent = '';
  el.score.hidden = true;
  updateRail('intro');
  if (speechSupported()) {
    setStatus('idle');
  } else {
    setStatus('blocked');
  }
}

/* --------------------------------- boot -------------------------------- */

function setupSpeech() {
  if (!speechSupported()) {
    el.mic.disabled = true;
    el.hint.textContent = HINTS.blocked;
    return;
  }

  state.recognizer = createRecognizer({
    onPartial: (text) => {
      el.heardCard.hidden = false;
      el.heard.textContent = text || '…';
    },
    onFinal: (text) => {
      if (text.trim()) submitAnswer(text);
    },
    onStateChange: (status) => {
      if (status === 'listening' && !state.busy) setStatus('listening');
      if (status === 'off' && !state.busy) setStatus('idle');
      if (status === 'blocked') {
        state.micArmed = false;
        stopLevels();
        setStatus('blocked');
      }
    },
    onError: (code) => {
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        state.micArmed = false;
        stopLevels();
        setStatus('blocked');
      }
    },
  });
}

async function initAvatar() {
  const param = new URLSearchParams(location.search);
  const url = param.get('avatar') || '/avatars/avaturn.glb';
  state.avatar = new Avatar(el.avatar);

  try {
    await state.avatar.load(url);
  } catch (error) {
    console.warn('Awatar się nie wczytał:', error);
    el.body.dataset.avatar = 'off';
    el.avatar.innerHTML = '<div class="avatar-fallback" aria-hidden="true"><i></i></div>';
    state.avatar = null;
  }
}

async function boot() {
  // Nie nadpisujemy tego, co użytkownik zdążył wpisać, zanim wstał awatar.
  if (!el.name.value.trim()) {
    try {
      el.name.value = localStorage.getItem('lernoo:name') || '';
    } catch {
      /* tryb prywatny */
    }
  }
  syncStartState();

  setStatus('loading');
  setupSpeech();
  bindEvents();
  await initAvatar();
  setStatus(state.recognizer ? 'idle' : 'blocked');

  // Haczyk diagnostyczny: w konsoli widać stan sesji i uchwyt do awatara.
  window.__lernoo = { state, api };

  // ?start=1 pomija ekran powitalny (wymaga imienia: ?start=1&name=Marek).
  const params = new URLSearchParams(location.search);
  const fromUrl = (params.get('name') || '').trim();
  if (fromUrl) {
    el.name.value = fromUrl.slice(0, 40);
    syncStartState();
  }
  if (params.get('start') === '1' && nameIsValid(readName())) startExam();
}

function bindEvents() {
  el.start.addEventListener('click', startExam);
  el.name.addEventListener('input', syncStartState);
  el.name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!el.start.disabled) startExam();
    }
  });
  el.mic.addEventListener('click', toggleMic);

  el.typebar.hidden = false;
  el.typebar.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = el.typed.value.trim();
    if (!text) return;
    el.typed.value = '';
    submitAnswer(text);
  });

  el.reportClose.addEventListener('click', () => {
    el.report.hidden = true;
  });
  el.reportBtn.addEventListener('click', () => {
    if (state.lastReport) showReport(state.lastReport);
  });
  el.again.addEventListener('click', () => location.reload());
  el.reportPrint.addEventListener('click', () => window.print());

  document.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && !event.repeat && document.activeElement?.tagName !== 'INPUT') {
      event.preventDefault();
      if (!el.mic.hidden) toggleMic();
    }
    if (event.key === 'Escape') el.report.hidden = true;
  });

  window.addEventListener('beforeunload', () => state.avatar?.stop());
}

// Głosy systemowe ładują się asynchronicznie — odświeżamy wybór, gdy dojdą.
if ('speechSynthesis' in window) {
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    if (state.avatar) state.avatar.voice = null;
  });
}

boot();
