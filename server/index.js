import 'dotenv/config';
import express from 'express';
import compression from 'compression';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

import { createSession, greeting, submitTurn, buildReport, snapshot, PHASES, PHASE_LABEL } from './exam/harness.js';
import { synthesize, ttsMode, ttsVoice } from './exam/tts.js';
import { llmMode, modelName } from './exam/llm.js';
import { loadSkill } from './exam/skills.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const sessions = new Map();
const skill = loadSkill();
const startedAt = Date.now();

const app = express();
app.disable('x-powered-by');
// Za Traefikiem w Dokploy: bez tego rate limit liczy wszystkie osoby jako jeden IP.
app.set('trust proxy', 1);
app.use(compression());
app.use(express.json({ limit: '256kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

/* --------------------------- prosty rate limit -------------------------- */

const buckets = new Map();
function rateLimit(req, res, next) {
  const key = req.ip || 'anon';
  const now = Date.now();
  const bucket = buckets.get(key) || { count: 0, reset: now + 60_000 };
  if (now > bucket.reset) {
    bucket.count = 0;
    bucket.reset = now + 60_000;
  }
  bucket.count += 1;
  buckets.set(key, bucket);
  if (bucket.count > 120) {
    return res.status(429).json({ error: 'Za dużo prób. Odczekaj minutę.' });
  }
  next();
}

function getSession(req, res) {
  const session = sessions.get(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Sesja wygasła. Zacznij nową.' });
    return null;
  }
  return session;
}

/* ------------------------------- API ----------------------------------- */

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    uptime: Math.round((Date.now() - startedAt) / 1000),
    sessions: sessions.size,
    llm: llmMode(),
    tts: ttsMode(),
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    examiner: { name: 'Pani Zofia', skill: skill.name, version: skill.version },
    llm: { mode: llmMode(), model: llmMode() === 'gemini' ? modelName() : 'fallback skryptowy' },
    tts: { mode: ttsMode(), voice: ttsVoice() },
    phases: PHASES.map((id) => ({ id, label: PHASE_LABEL[id] })),
    moods: skill.moods,
  });
});

app.post('/api/session', rateLimit, async (req, res) => {
  const raw = String(req.body?.name ?? '').replace(/\s+/g, ' ').trim();
  const name = raw.replace(/[^\p{L}\p{M}\s'\-.]/gu, '').slice(0, 40).trim();

  if (name.length < 2) {
    return res.status(400).json({ error: 'Podaj imię (co najmniej 2 znaki).' });
  }

  const id = crypto.randomUUID();
  const session = createSession(id, { name });
  sessions.set(id, session);
  const turn = greeting(session);
  res.json({ id, mode: llmMode(), ...turn });
});

app.post('/api/session/:id/turn', rateLimit, async (req, res) => {
  const session = getSession(req, res);
  if (!session) return;

  const text = String(req.body?.text ?? '').trim();
  if (!text) return res.status(400).json({ error: 'Brak wypowiedzi.' });
  if (session.ended) return res.status(409).json({ error: 'Sesja zakończona.', report: buildReport(session) });

  try {
    const turn = await submitTurn(session, text);
    res.json({ id: session.id, ...turn });
  } catch (err) {
    console.error('[turn]', err);
    res.status(500).json({ error: 'Egzaminator stracił wątek. Spróbuj jeszcze raz.' });
  }
});

app.post('/api/session/:id/tts', rateLimit, async (req, res) => {
  const session = getSession(req, res);
  if (!session) return;

  const text = String(req.body?.text ?? '').slice(0, 900);
  const mood = String(req.body?.mood ?? 'neutral');
  if (!text) return res.status(400).json({ error: 'Brak tekstu.' });

  const audio = await synthesize({ text, mood });
  if (!audio) {
    // Klient zejdzie na Web Speech API (darmowy lektor systemowy).
    return res.json({ audio: null, fallback: 'browser' });
  }
  res.json(audio);
});

app.get('/api/session/:id/report', (req, res) => {
  const session = getSession(req, res);
  if (!session) return;
  res.json({ report: buildReport(session), ...snapshot(session) });
});

/* ------------------------------ statycznie ----------------------------- */

if (existsSync(DIST)) {
  app.use(
    express.static(DIST, {
      setHeaders(res, filePath) {
        if (filePath.endsWith('.glb')) {
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );
  app.get(/^(?!\/api\/).*/, (req, res) => {
    res.sendFile(path.join(DIST, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res
      .status(200)
      .type('text/plain')
      .send('Frontend nie jest zbudowany. Uruchom `npm run build` albo `npm run dev`.');
  });
}

/* -------------------------------- GC ----------------------------------- */

setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now - session.updatedAt > SESSION_TTL_MS) sessions.delete(id);
  }
  for (const [ip, bucket] of buckets) {
    if (now > bucket.reset + 60_000) buckets.delete(ip);
  }
}, 10 * 60 * 1000).unref();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`lernoo → http://0.0.0.0:${PORT}`);
  console.log(`  LLM: ${llmMode()}${llmMode() === 'gemini' ? ` (${modelName()})` : ' — tryb skryptowy'}`);
  console.log(`  TTS: ${ttsMode()}${ttsMode() === 'gemini' ? ` (${ttsVoice()})` : ' — lektor przeglądarki'}`);
});
