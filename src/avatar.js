import { TalkingHead } from '@met4citizen/talkinghead';

/**
 * Owinięcie TalkingHead.
 *
 * Dlaczego nie używamy wbudowanego lip-syncu: TalkingHead nie ma modułu polskiego
 * (ma en, de, fr, pt-BR, fi, lt, bn), a Gemini TTS nie zwraca timestampów słów.
 * Więc liczymy własną obwiednię amplitudy z PCM-a i sterujemy blend shape'ami
 * (jawOpen / mouthFunnel / mouthPucker) w rytm mowy. Język nie ma tu nic do rzeczy.
 */

const MOOD_TO_AVATAR = {
  neutral: 'neutral',
  warm: 'happy',
  thinking: 'neutral',
  encouraging: 'happy',
  strict: 'neutral',
  pleased: 'happy',
};

const GESTURES = new Set(['handup', 'index', 'ok', 'thumbup', 'thumbdown', 'side', 'shrug']);

function base64ToInt16(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  // PCM 16-bit LE — na niektórych platformach ArrayBuffer nie jest wyrównany,
  // więc kopiujemy przez widok bajtowy zamiast Int16Array na oryginalnym buforze.
  const pcm = new Int16Array(bytes.length / 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
  return pcm;
}

export class Avatar {
  constructor(container) {
    this.container = container;
    this.head = null;
    this.ready = false;
    this.flapTimer = null;
    this.voice = null;
  }

  async load(url) {
    this.head = new TalkingHead(this.container, {
      // Żadnego zewnętrznego TTS-a w klasie: audio dostarczamy sami.
      ttsEndpoint: null,
      ttsApikey: null,
      lipsyncModules: [],
      lipsyncLang: 'en',
      cameraView: 'upper',
      cameraRotateEnable: true,
      cameraRotateY: 0,
      cameraZoomEnable: false,
      cameraPanEnable: false,
      modelPixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      modelFPS: 30,
      avatarMood: 'neutral',
      avatarIdleEyeContact: 0.5,
      avatarIdleHeadMove: 0.32,
      avatarSpeakingEyeContact: 0.62,
      avatarSpeakingHeadMove: 0.55,
      mixerGainSpeech: 1.8,
      lightAmbientColor: '#fff3e6',
      lightAmbientIntensity: 2.4,
      lightDirectColor: '#ffd9b4',
      lightDirectIntensity: 26,
      lightDirectPhi: 1.35,
      lightDirectTheta: 2.2,
      lightSpotColor: '#ffb37b',
      lightSpotIntensity: 0.4,
      lightSpotPhi: 1.1,
      lightSpotTheta: 2.2,
      lightSpotDispersion: 1.4,
    });

    await this.head.showAvatar({
      url,
      body: 'F',
      avatarMood: 'neutral',
      lipsyncLang: 'en',
      baseline: { eyeBlinkLeft: 0.06, eyeBlinkRight: 0.06 },
    });

    this.head.setView('upper', { cameraDistance: 0.05, cameraY: 0.04 });
    this.ready = true;
    return this;
  }

  get mouthShapes() {
    const names = Object.keys(this.head?.mtAvatar || {});
    return {
      jaw: names.includes('jawOpen'),
      funnel: names.includes('mouthFunnel'),
      pucker: names.includes('mouthPucker'),
    };
  }

  /* ------------------------------ stany ------------------------------- */

  setMood(mood) {
    if (!this.ready) return;
    try {
      this.head.setMood(MOOD_TO_AVATAR[mood] || 'neutral');
    } catch {
      /* nieistotne dla działania */
    }
  }

  gesture(name) {
    if (!this.ready || !GESTURES.has(name)) return;
    try {
      this.head.playGesture(name, 2.4);
    } catch {
      /* nieistotne */
    }
  }

  lookAway() {
    if (!this.ready) return;
    try {
      this.head.lookAhead(1800);
    } catch {
      /* nieistotne */
    }
  }

  lookAtUser() {
    if (!this.ready) return;
    try {
      this.head.lookAtCamera(1200);
    } catch {
      /* nieistotne */
    }
  }

  stop() {
    this.stopFlap();
    try {
      this.head?.stopSpeaking();
    } catch {
      /* nieistotne */
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  /* ------------------------------ mowa -------------------------------- */

  /** Odtwarza PCM z backendu (16-bit LE, mono) i rusza ustami z obwiedni. */
  speakPcm({ audio, sampleRate }) {
    if (!this.ready) return null;
    const pcm = base64ToInt16(audio);
    if (!pcm.length) return null;

    const ctx = this.head.audioCtx;
    if (!ctx) return null;

    const floats = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) floats[i] = pcm[i] / 32768;

    const buffer = ctx.createBuffer(1, floats.length, sampleRate || 24000);
    buffer.copyToChannel(floats, 0);

    const anim = this.envelopeAnim(floats, sampleRate || 24000);
    this.head.speakAudio(anim ? { audio: buffer, anim } : { audio: buffer });

    const rate = sampleRate || 24000;
    return { durationMs: Math.round((pcm.length / rate) * 1000) + 120 };
  }

  /**
   * Animacja ust z obwiedni głośności.
   * 45 ms na klatkę — przy 24 kHz to ~1080 próbek, dość, by złapać sylabę.
   * Skala jest celowo zaniżona: pełne 1.0 na jawOpen wygląda jak krzyk, a nie mowa.
   */
  envelopeAnim(samples, sampleRate) {
    const shapes = this.mouthShapes;
    if (!shapes.jaw) return null;

    const frameMs = 45;
    const step = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
    const frames = Math.max(1, Math.floor(samples.length / step));

    const rms = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      let sum = 0;
      const offset = f * step;
      for (let i = 0; i < step; i++) {
        const v = samples[offset + i] || 0;
        sum += v * v;
      }
      rms[f] = Math.sqrt(sum / step);
    }

    const sorted = Array.from(rms).sort((a, b) => a - b);
    const peak = sorted[Math.floor(sorted.length * 0.92)] || 0.05;

    const dt = [];
    const jaw = [0];
    const funnel = [0];
    const pucker = [0];
    let smooth = 0;

    for (let f = 0; f < frames; f++) {
      const local =
        (rms[Math.max(0, f - 1)] + 2 * rms[f] + rms[Math.min(frames - 1, f + 1)]) / 4;
      let v = Math.min(1, Math.pow(local / peak, 0.85));
      smooth = v * 0.55 + smooth * 0.45;
      dt.push(frameMs);
      // 0.5 to maksimum przy głośnej sylabie — usta mają się otwierać, nie rozdzierać.
      jaw.push(Number((smooth * 0.5).toFixed(3)));
      funnel.push(Number((smooth * 0.14).toFixed(3)));
      pucker.push(Number((smooth * 0.08).toFixed(3)));
    }

    const vs = { jawOpen: jaw };
    if (shapes.funnel) vs.mouthFunnel = funnel;
    if (shapes.pucker) vs.mouthPucker = pucker;

    return { name: 'envelope', dt, vs };
  }

  /** Fallback: lektor systemowy. Prawdziwego lip-syncu nie ma — tylko ruch ust. */
  speakBrowser(text) {
    if (!('speechSynthesis' in window)) return Promise.resolve(false);

    window.speechSynthesis.cancel();

    return new Promise((resolve) => {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'pl-PL';
      utterance.rate = 0.98;
      utterance.pitch = 1;

      const voice = this.pickPolishVoice();
      if (voice) utterance.voice = voice;

      let started = false;
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        clearTimeout(limit);
        this.stopFlap();
        resolve(value);
      };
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
        this.startFlap();
      };
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);

      window.speechSynthesis.speak(utterance);
    });
  }

  pickPolishVoice() {
    if (!('speechSynthesis' in window)) return null;
    if (this.voice) return this.voice;

    const polish = window.speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('pl'));
    // Kolejność ma znaczenie: na macOS najlepiej brzmi „Zosia", na Windows „Paulina".
    const preferred = ['zosia', 'paulina', 'zofia', 'ewa', 'maja', 'google polski', 'microsoft'];
    this.voice =
      preferred.map((name) => polish.find((v) => v.name?.toLowerCase().includes(name))).find(Boolean) ||
      polish[0] ||
      null;
    return this.voice;
  }

  startFlap() {
    if (!this.ready || !this.mouthShapes.jaw) return;
    this.stopFlap();
    let phase = 0;
    this.flapTimer = setInterval(() => {
      phase += 1;
      // Kształt zbliżony do sylab: sin z losowym oddechem, nie sinusoida.
      const v = 0.06 + 0.26 * Math.abs(Math.sin(phase * 0.9)) * (0.65 + Math.random() * 0.35);
      try {
        this.head.setFixedValue('jawOpen', Math.min(0.34, v));
      } catch {
        /* nieistotne */
      }
    }, 75);
  }

  stopFlap() {
    if (this.flapTimer) {
      clearInterval(this.flapTimer);
      this.flapTimer = null;
    }
    try {
      this.head?.setFixedValue('jawOpen', null);
    } catch {
      /* nieistotne */
    }
  }
}
