const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function llmMode() {
  return process.env.GEMINI_API_KEY ? 'gemini' : 'offline';
}

export function modelName() {
  return process.env.GEMINI_MODEL || 'gemini-2.5-flash';
}

function thinkingConfig(model) {
  // 2.5-flash domyślnie "myśli" i potrafi zjeść cały budżet tokenów na reasoning.
  // Dla rozmowy na żywo chcemy odpowiedzi w ~1-2 s, więc wyłączamy thinking.
  return model.includes('2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {};
}

function extractJson(raw) {
  if (!raw) return null;
  let text = String(raw).trim();
  text = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Jedno wywołanie Gemini z wymuszonym JSON-em, twardym timeoutem i jednym retry.
 * Zwraca null, gdy się nie uda — wywołujący decyduje o fallbacku.
 */
export async function generateJson({ system, user, temperature = 0.8, timeoutMs = 15000 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

  const model = modelName();
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: {
      temperature,
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
      ...thinkingConfig(model),
    },
  };

  for (let attempt = 0; attempt < 2; attempt++) {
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
        const retryable = res.status === 429 || res.status >= 500;
        console.warn(`[llm] ${res.status} ${res.statusText} ${detail.slice(0, 200)}`);
        if (retryable && attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        return null;
      }

      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') ?? '';
      const parsed = extractJson(raw);
      if (!parsed) {
        console.warn('[llm] nie udało się sparsować JSON-a:', raw.slice(0, 200));
        return null;
      }
      return parsed;
    } catch (err) {
      console.warn('[llm] błąd:', err instanceof Error ? err.message : err);
      if (attempt === 0) continue;
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
