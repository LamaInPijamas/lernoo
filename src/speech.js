/**
 * Dyktowanie w przeglądarce (Web Speech API).
 * Zero kluczy, zero kosztów — ale tylko Chrome / Edge / Safari.
 * Audio nie opuszcza urządzenia: rozpoznawanie robi system, my dostajemy tekst.
 */
export function createRecognizer({ lang = 'pl-PL', onPartial, onFinal, onError, silenceMs = 2400 } = {}) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return null;

  const recognition = new SpeechRecognition();
  recognition.lang = lang;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finalText = '';
  let silenceTimer = null;
  let active = false;

  const clearSilence = () => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = null;
  };

  const armSilence = () => {
    clearSilence();
    silenceTimer = setTimeout(() => {
      if (active && finalText.trim()) stop();
    }, silenceMs);
  };

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const chunk = result[0]?.transcript ?? '';
      if (result.isFinal) finalText = `${finalText} ${chunk}`.trim();
      else interim += chunk;
    }
    onPartial?.((finalText + ' ' + interim).trim());
    armSilence();
  };

  recognition.onerror = (event) => {
    if (event.error === 'aborted' || event.error === 'no-speech') return;
    active = false;
    clearSilence();
    onError?.(event.error);
  };

  recognition.onend = () => {
    clearSilence();
    active = false;
    const text = finalText.trim();
    finalText = '';
    onFinal?.(text);
  };

  function start() {
    if (active) return;
    finalText = '';
    active = true;
    try {
      recognition.start();
      armSilence();
    } catch {
      active = false;
    }
  }

  function stop() {
    clearSilence();
    if (!active) return;
    try {
      recognition.stop();
    } catch {
      active = false;
    }
  }

  return {
    start,
    stop,
    get active() {
      return active;
    },
    get supported() {
      return true;
    },
  };
}

export function speechSupported() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/** Czy jest polski głos systemowy (dla fallbacku TTS). */
export function polishVoiceAvailable() {
  if (!('speechSynthesis' in window)) return false;
  return window.speechSynthesis.getVoices().some((v) => v.lang?.toLowerCase().startsWith('pl'));
}
