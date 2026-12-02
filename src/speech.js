/**
 * Dyktowanie w przeglądarce (Web Speech API) w trybie ciągłym.
 *
 * Zachowanie: mikrofon włącza się raz i słucha do końca egzaminu.
 * Chrome kończy sesję rozpoznawania po kilkudziesięciu sekundach ciszy
 * albo po błędzie „no-speech" — dlatego po każdym `onend` wznawiamy nasłuch.
 * Odpowiedź wysyłamy dopiero, gdy w buforze jest tekst i zapadnie cisza.
 *
 * Audio nie opuszcza urządzenia: rozpoznawanie robi system, my dostajemy tekst.
 */
export function createRecognizer({
  lang = 'pl-PL',
  onPartial,
  onFinal,
  onError,
  onStateChange,
  silenceMs = 2200,
} = {}) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return null;

  const recognition = new SpeechRecognition();
  recognition.lang = lang;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let armed = false; // czy mikrofon ma docelowo działać
  let paused = false; // chwilowa pauza (mówi egzaminatorka) — nie restartujemy
  let running = false; // czy silnik właśnie nasłuchuje
  let finalText = '';
  let silenceTimer = null;
  let restartTimer = null;
  let discardText = false; // przy pauzie/stopie nie wysyłamy tego, co zebrane

  const emit = (status) => onStateChange?.(status);

  const clearSilence = () => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = null;
  };

  const clearRestart = () => {
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = null;
  };

  /** Cisza z tekstem w buforze = koniec odpowiedzi. Cisza bez tekstu = słuchamy dalej. */
  function armSilence() {
    clearSilence();
    silenceTimer = setTimeout(() => {
      if (!armed || paused || !running) return;
      if (finalText.trim()) {
        try {
          recognition.stop(); // domknie wynik i wywoła onend
        } catch {
          /* silnik już stoi — onend i tak przyjdzie */
        }
      }
    }, silenceMs);
  }

  function scheduleRestart(delay = 250) {
    clearRestart();
    restartTimer = setTimeout(startEngine, delay);
  }

  function startEngine() {
    if (!armed || paused || running) return;
    try {
      recognition.start();
      running = true;
      discardText = false;
      emit('listening');
    } catch {
      // Chrome rzuca InvalidStateError, jeśli start() poleci za szybko po stop()
      running = false;
      if (armed) scheduleRestart(700);
    }
  }

  recognition.onstart = () => {
    running = true;
    emit('listening');
  };

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const chunk = res[0]?.transcript ?? '';
      if (res.isFinal) finalText = `${finalText} ${chunk}`.trim();
      else interim += chunk;
    }
    onPartial?.((finalText + ' ' + interim).trim());
    armSilence();
  };

  recognition.onerror = (event) => {
    const code = event.error;
    if (code === 'no-speech' || code === 'aborted') return; // norma przy ciągłym nasłuchu
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      armed = false;
      running = false;
      emit('blocked');
      onError?.(code);
      return;
    }
    onError?.(code);
  };

  recognition.onend = () => {
    running = false;
    clearSilence();

    const text = finalText.trim();
    finalText = '';

    if (text && !discardText) {
      onFinal?.(text);
    } else if (!text) {
      onPartial?.('');
    }
    discardText = false;

    // Silnik padł sam (cisza/„no-speech") — wracamy do nasłuchu,
    // chyba że trwa pauza na czas wypowiedzi egzaminatorki.
    if (armed && !paused) scheduleRestart();
    else if (!armed) emit('off');
  };

  const api = {
    /** Włącz mikrofon na stałe. */
    resume() {
      armed = true;
      paused = false;
      discardText = false;
      startEngine();
    },

    /** Chwilowa pauza (np. gdy mówi egzaminatorka) — mikrofon zostaje „włączony". */
    pause() {
      paused = true;
      clearSilence();
      clearRestart();
      discardText = true;
      finalText = '';
      running = false;
      try {
        recognition.abort();
      } catch {
        /* już stoi */
      }
      emit('paused');
    },

    /** Wyłącz całkowicie (koniec egzaminu albo decyzja użytkownika). */
    disable() {
      armed = false;
      paused = false;
      clearSilence();
      clearRestart();
      discardText = true;
      finalText = '';
      running = false;
      try {
        recognition.abort();
      } catch {
        /* już stoi */
      }
      onPartial?.('');
      emit('off');
    },

    get armed() {
      return armed;
    },

    get running() {
      return running;
    },

    get paused() {
      return paused;
    },

    get supported() {
      return true;
    },
  };

  return api;
}

export function speechSupported() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/** Czy jest polski głos systemowy (dla fallbacku TTS). */
export function polishVoiceAvailable() {
  if (!('speechSynthesis' in window)) return false;
  return window.speechSynthesis.getVoices().some((v) => v.lang?.toLowerCase().startsWith('pl'));
}
