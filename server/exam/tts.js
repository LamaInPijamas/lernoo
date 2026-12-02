const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function ttsMode() {
  return process.env.GEMINI_API_KEY ? 'gemini' : 'browser';
}

export function ttsVoice() {
  return process.env.GEMINI_TTS_VOICE || 'Aoede';
}

function parseRate(mimeType) {
  const match = /rate=(\d+)/.exec(mimeType || '');
  const rate = match ? Number(match[1]) : 24000;
  return Number.isFinite(rate) ? rate : 24000;
}

/**
 * Gemini TTS zwraca surowe PCM (16-bit LE, mono). Nie ma timestampów słów,
 * więc lip-sync liczymy po obwiedni amplitudy — patrz src/avatar.js.
 * Zwraca null, gdy nie ma klucza albo API odmówiło (klient zejdzie na speechSynthesis).
 */
export async function synthesize({ text, mood = 'neutral', timeoutMs = 20000 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !text) return null;

  const model = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
  const style = {
    warm: 'Powiedz to ciepło, spokojnie, jak doświadczona nauczycielka.',
    encouraging: 'Powiedz to z uznaniem i uśmiechem w głosie.',
    strict: 'Powiedz to rzeczowo i stanowczo, ale bez zniecierpliwienia.',
    thinking: 'Powiedz to z namysłem, wolniej, jakbyś właśnie notowała.',
    pleased: 'Powiedz to z wyraźną radością.',
    neutral: 'Powiedz to spokojnie i wyraźnie.',
  }[mood] || 'Powiedz to spokojnie i wyraźnie.';

  const clean = String(text).replace(/[*_#`]/g, '').slice(0, 900);

  const body = {
    contents: [{ parts: [{ text: `${style} Mów po polsku:\n\n${clean}` }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: ttsVoice() } } },
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_ROOT}/${model}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.warn(`[tts] ${res.status} ${detail.slice(0, 160)}`);
      return null;
    }

    const data = await res.json();
    const inline = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
    if (!inline?.data) return null;

    return {
      audio: inline.data,
      mimeType: inline.mimeType || 'audio/L16;codec=pcm;rate=24000',
      sampleRate: parseRate(inline.mimeType),
    };
  } catch (err) {
    console.warn('[tts] błąd:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
