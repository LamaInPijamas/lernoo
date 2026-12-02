const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function ttsMode() {
  return process.env.GEMINI_API_KEY ? 'gemini' : 'browser';
}

export function ttsVoice() {
  return process.env.GEMINI_TTS_VOICE || 'Aoede';
}

/**
 * Free tier Gemini TTS ma limit ~10 żądań NA DOBĘ na model. Każdy model ma osobny
 * licznik, więc rotujemy między nimi (4 modele × 10 = ~40 wypowiedzi dziennie)
 * i pamiętamy, który już odmówił — żeby nie tracić sekundy na pewniaka.
 */
const TTS_MODELS = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
];

const exhaustedUntil = new Map();
let cursor = 0;

function ttsModelChain() {
  const primary = process.env.GEMINI_TTS_MODEL;
  const all = [...new Set([primary, ...TTS_MODELS].filter(Boolean))];
  const now = Date.now();
  const usable = all.filter((m) => (exhaustedUntil.get(m) || 0) < now);
  const list = usable.length ? usable : all;
  const offset = cursor++ % list.length;
  return [...list.slice(offset), ...list.slice(0, offset)];
}

/** Cache: powitania i przejścia fazowe są identyczne w każdej sesji. */
const cache = new Map();
const CACHE_MAX = 120;

function cacheKey(text, mood) {
  return `${ttsVoice()}|${mood}|${text}`;
}

function parseRate(mimeType) {
  const match = /rate=(\d+)/.exec(mimeType || '');
  const rate = match ? Number(match[1]) : 24000;
  return Number.isFinite(rate) ? rate : 24000;
}

/**
 * WAV → PCM 16-bit mono. Próbki inne niż 16-bit odrzucamy (Gemini zwraca 16-bit),
 * a kanały downmixujemy, bo odtwarzacz oczekuje mono.
 */
function parseWav(buffer) {
  if (buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return null;

  let offset = 12;
  let fmt = null;
  let data = null;

  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;

    if (id === 'fmt ') {
      fmt = {
        audioFormat: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        bitsPerSample: buffer.readUInt16LE(start + 14),
      };
    } else if (id === 'data') {
      data = buffer.subarray(start, Math.min(start + size, buffer.length));
    }

    offset = start + size + (size % 2);
  }

  if (!fmt || !data || fmt.audioFormat !== 1 || fmt.bitsPerSample !== 16) return null;

  if (fmt.channels > 1) {
    const frames = Math.floor(data.length / (2 * fmt.channels));
    const mono = Buffer.alloc(frames * 2);
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (let c = 0; c < fmt.channels; c++) sum += data.readInt16LE((i * fmt.channels + c) * 2);
      mono.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sum / fmt.channels))), i * 2);
    }
    return { pcm: mono, sampleRate: fmt.sampleRate };
  }

  return { pcm: data, sampleRate: fmt.sampleRate };
}

async function callModel({ model, key, text, style, timeoutMs }) {
  const body = {
    contents: [{ parts: [{ text: `${style} Mów po polsku:\n\n${text}` }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: ttsVoice() } } },
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_ROOT}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return { status: res.status, error: detail.slice(0, 160) };
    }

    const data = await res.json();
    const inline = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
    if (!inline?.data) {
      return { status: 200, error: `brak inlineData: ${JSON.stringify(data).slice(0, 160)}` };
    }

    const mimeType = inline.mimeType || 'audio/L16;codec=pcm;rate=24000';
    const buffer = Buffer.from(inline.data, 'base64');

    if (/wav|wave|riff/i.test(mimeType)) {
      const wav = parseWav(buffer);
      if (!wav) return { status: 200, error: `nieobsługiwany WAV (${mimeType})` };
      return { pcm: wav.pcm, sampleRate: wav.sampleRate, mimeType };
    }

    return { pcm: buffer, sampleRate: parseRate(mimeType), mimeType };
  } catch (err) {
    return { status: 0, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Zwraca PCM 16-bit mono (base64) + sampleRate. Klient nie musi wiedzieć,
 * czy model oddał WAV czy L16 — normalizujemy to tutaj. Model nie ma timestampów
 * słów, więc lip-sync liczymy po obwiedni amplitudy (src/avatar.js).
 * `null` oznacza: użyj lektora przeglądarki.
 */
export async function synthesize({ text, mood = 'neutral', timeoutMs = 20000 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !text) return null;

  const style =
    {
      warm: 'Powiedz to ciepło, spokojnie, jak doświadczona nauczycielka.',
      encouraging: 'Powiedz to z uznaniem i uśmiechem w głosie.',
      strict: 'Powiedz to rzeczowo i stanowczo, ale bez zniecierpliwienia.',
      thinking: 'Powiedz to z namysłem, wolniej, jakbyś właśnie notowała.',
      pleased: 'Powiedz to z wyraźną radością.',
      neutral: 'Powiedz to spokojnie i wyraźnie.',
    }[mood] || 'Powiedz to spokojnie i wyraźnie.';

  const clean = String(text).replace(/[*_#`]/g, '').slice(0, 900);

  const key2 = cacheKey(clean, mood);
  const hit = cache.get(key2);
  if (hit) return { ...hit, cached: true };

  for (const model of ttsModelChain()) {
    const result = await callModel({ model, key, text: clean, style, timeoutMs });
    if (result.pcm?.length) {
      const payload = {
        audio: result.pcm.toString('base64'),
        sampleRate: result.sampleRate,
        sourceMime: result.mimeType,
        model,
      };
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
      cache.set(key2, payload);
      return payload;
    }

    // Dobowy limit darmowego planu — tego modelu nie ruszamy przez 15 minut.
    if (result.status === 429) exhaustedUntil.set(model, Date.now() + 15 * 60 * 1000);
    console.warn(`[tts] ${model} → ${result.status} ${String(result.error).slice(0, 120)}`);
  }

  return null;
}
