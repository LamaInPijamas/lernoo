const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function llmMode() {
  return process.env.GEMINI_API_KEY ? 'gemini' : 'offline';
}

export function modelName() {
  return process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
}

/**
 * Kolejność prób. Modele Gemini bywają wyłączane dla nowych kont
 * (np. gemini-2.5-flash → 404 "no longer available to new users") albo
 * odpowiadają 503 przy skoku ruchu. Wtedy schodzimy niżej, a na końcu offline.
 */
function modelChain() {
  const primary = modelName();
  const candidates = [primary, 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];
  return [...new Set(candidates.filter(Boolean))];
}

function thinkingConfig(model) {
  // Modele 2.5 przyjmują budżet 0, ale 3.x odrzuca thinkingBudget i chce thinkingLevel.
  // Bez tego 3.x "myśli" po kilka sekund, co przy rozmowie na żywo jest nie do przyjęcia.
  if (model.includes('2.5')) return { thinkingConfig: { thinkingBudget: 0 } };
  if (/gemini-(3|4)/.test(model)) return { thinkingConfig: { thinkingLevel: 'low' } };
  return {};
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

async function callModel({ model, key, system, user, temperature, timeoutMs, withThinking }) {
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: {
      temperature,
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
      ...(withThinking ? thinkingConfig(model) : {}),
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
      if (res.status === 402) {
        console.error('[llm] 402 — brak środków na koncie Gemini (doładuj w AI Studio → Billing)');
      }
      return { status: res.status, error: detail.slice(0, 200) };
    }

    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') ?? '';
    const parsed = extractJson(raw);
    if (!parsed) return { status: 200, error: `nie-JSON: ${raw.slice(0, 120)}` };
    return { status: 200, data: parsed };
  } catch (err) {
    return { status: 0, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Jedno wywołanie Gemini z wymuszonym JSON-em, twardym timeoutem i łańcuchem modeli.
 * Zwraca null, gdy wszystko zawiedzie — wywołujący decyduje o fallbacku.
 */
export async function generateJson({ system, user, temperature = 0.8, timeoutMs = 12000 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

  for (const model of modelChain()) {
    let result = await callModel({ model, key, system, user, temperature, timeoutMs, withThinking: true });

    // Parametry "thinking" różnią się między rodzinami modeli — jeśli to one
    // wywaliły żądanie, ponawiamy bez nich, zamiast tracić całą turę.
    if (result.status === 400) {
      result = await callModel({ model, key, system, user, temperature, timeoutMs, withThinking: false });
    }

    if (result.data) return result.data;

    const retryable = result.status === 503 || result.status === 429 || result.status === 0;
    console.warn(`[llm] ${model} → ${result.status} ${String(result.error).slice(0, 120)}`);
    if (!retryable) continue;

    // Jedna szybka ponowna próba na tym samym modelu, potem następny.
    await new Promise((r) => setTimeout(r, 350));
    const retry = await callModel({ model, key, system, user, temperature, timeoutMs, withThinking: false });
    if (retry.data) return retry.data;
  }

  return null;
}
