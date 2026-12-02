# context.md — przekazanie projektu dla agenta

Ten plik jest dla agenta AI (albo człowieka), który przejmuje projekt. Stan: **działa lokalnie
i w kontenerze, z prawdziwym Gemini**. Cel: nie zgadywać, tylko wejść i pracować.

---

## 1. Co to jest

**lernoo** — trener ustnego egzaminu z języka polskiego. Awatar 3D („Pani Zofia") prowadzi
rozmowę: wita, daje temat, słucha wypowiedzi, dopytuje o to, co uczeń powiedział, przechodzi
do tekstu ikonicznego i wystawia ocenę wg pięciu kryteriów. Na końcu raport.

Wymagania, które ukształtowały architekturę (od właściciela produktu):

- 100% kontroli po stronie własnego kodu: harness, pamięć, skill egzaminatora, stany awatara.
- Zero zależności od zamkniętych platform awatarowych (Convai/Inworld odrzucone).
- Zero/minimalny koszt: Gemini free tier + Web Speech API.
- MVP, nie produkt: brak bazy danych, brak auth, brak multi-tenant.

---

## 2. Ścieżka i uruchomienie

```
/Users/ruslantrytsetskyi/Downloads/lernoo
```

```bash
npm install
cp .env.example .env       # wklej GEMINI_API_KEY
npm run dev                # API :3000 + Vite :5173 (proxy /api)
# albo produkcyjnie:
npm run build && npm start # wszystko na :3000
```

Aplikacja właśnie działa pod **http://localhost:3000** (jeśli nie — `npm start`).

Testy:

```bash
npm run smoke                    # backend: 6 tur, fazy, raport, TTS (bez przeglądarki)
BASE_URL=http://localhost:3000 npm run smoke

npm run e2e                      # prawdziwy Chrome: klika, wpisuje, sprawdza raport
                                 # wymaga działającego serwera i lokalnego Chrome
```

`npm run e2e` zapisuje zrzuty do `/tmp/lernoo-shots` (albo `SHOTS_DIR`).

---

## 3. Stos

| warstwa | technologia | uwagi |
|---|---|---|
| backend | Node 20 + Express 4 (ESM) | jeden proces, `server/index.js` |
| frontend | Vanilla JS + Vite 7 | bez frameworka, świadomie — mniej ruchomych części |
| awatar | `@met4citizen/talkinghead` 1.8.2 (MIT) + three | awatary `.glb` w `public/avatars` |
| LLM | Gemini API (`gemini-3.5-flash-lite`) | structured JSON |
| TTS | Gemini TTS (`gemini-3.8-flash-tts`) | zwraca WAV lub PCM — normalizujemy do PCM |
| STT | Web Speech API (`pl-PL`) | w przeglądarce, audio nie opuszcza urządzenia |

Sesje: `Map` w pamięci procesu, TTL 2 h. Jedna replika = OK. Więcej replik = potrzebny Redis.

---

## 4. Mapa plików

```
server/
├── index.js                 Express: /api/*, statyczny dist, rate limit, GC sesji
├── skills/egzaminator.md    SKILL: persona, ton, rubryka, zasady (markdown + frontmatter)
└── exam/
    ├── skills.js            loader skilla (frontmatter → meta + prompt)
    ├── harness.js           MASZYNA STANÓW — najważniejszy plik
    ├── prompt.js            system prompt z sesji + kontrakt JSON + teksty przejść
    ├── llm.js               Gemini: JSON, timeout, łańcuch modeli, thinking config
    ├── tts.js               Gemini TTS → PCM 16-bit mono (obsługa WAV)
    ├── offline.js           fallback: egzaminator skryptowy + ocena heurystyczna
    └── topics.js            tematy + karty tekstu ikonicznego
src/
├── main.js                  UI, stany, pętla tury, raport
├── avatar.js                TalkingHead: mood, gesty, mowa, obwiednia ust
├── speech.js                Web Speech API w trybie ciągłym: auto-restart po onend,
│                            pauza na czas mowy awatara, cisza 2,2 s kończy turę
├── api.js                   fetch do /api
└── styles.css               design system (tokeny, siatka, responsywność)
public/
├── avatars/avaturn.glb      domyślny awatar (13 MB, licencja non-commercial!)
├── avatars/vroid.glb        alternatywny (2,2 MB, non-commercial)
└── cards/*.svg              trzy teksty ikoniczne (własne, bez licencji)
scripts/
├── dev.js                   API + Vite razem
├── smoke.js                 test backendu
└── e2e.mjs                  test w Chrome (playwright-core + systemowy Chrome)
```

---

## 5. Jak działa harness (`server/exam/harness.js`)

Fazy: `intro → zadanie1 → pytania → zadanie2 → ocena`.

**Kluczowa zasada: fazę ustala kod, nie model.** LLM dostaje fazę jako fakt w system prompcie
i nie może jej zmienić. Dzięki temu egzamin nie rozjeżdża się, gdy model zgubi wątek.

Przejścia (`plan()` + `commit()`):

| z fazy | do fazy | warunek |
|---|---|---|
| `intro` | `zadanie1` | pierwsza odpowiedź |
| `zadanie1` | `pytania` | wypowiedź ≥ 12 słów (inaczej jedna próba naprowadzenia, `monologueRetries`) |
| `pytania` | `pytania` | `pytaniaAnswers = 0` → pyta o Q1, po Q1 pyta o Q2 |
| `pytania` | `zadanie2` | `pytaniaAnswers ≥ 1` (czyli po dwóch pytaniach) |
| `zadanie2` | `zadanie2` | pierwsza odpowiedź → dopytanie o interpretację |
| `zadanie2` | `ocena` | `cardAnswers ≥ 1` |
| dowolna | `ocena` | bezpiecznik `LIMITS.maxUserTurns = 9` |

**Mechanizm `reactOnly`** — gdy wchodzimy w fazę, która wnosi nowy materiał (temat w `zadanie1`,
karta w `zadanie2`), model dostaje instrukcję „tylko skomentuj i oceń, nie zadawaj pytań",
a zdanie wprowadzające dokłada `transition()` z `prompt.js`. Dzięki temu polecenie zawsze zgadza
się z tematem i nie ma dwóch pytań w jednej wypowiedzi.

**Pamięć** (`session.memory`): `facts`, `errors`, `strengths`, `asked` — model zwraca je w JSON-ie,
harness deduplikuje i podaje w kolejnym prompcie. To jest „pamięć kontekstu" bez bazy danych.

**Ocena**: model zwraca `score { value 0-5, label, why, criteria { tresc, struktura, jezyk,
slownictwo, plynnosc } }`. Harness liczy średnie kryteriów samodzielnie (`buildReport`),
więc raport nie zależy od tego, czy model poda spójne liczby.

Odpowiedź z powitania (`prevPhase === 'intro'`) **nie jest oceniana** — to nie odpowiedź na pytanie.

---

## 6. Kontrakt API

```
GET  /api/health                    → { ok, uptime, sessions, llm, tts }
GET  /api/config                    → persona, tryby, fazy, moody
POST /api/session                   → { id, say, mood, gesture, phase, topic, card, memory, ... }
POST /api/session/:id/turn {text}   → j.w. + score, report (gdy koniec), ended
POST /api/session/:id/tts {text,mood} → { audio: base64 PCM16 mono, sampleRate } albo { audio: null, fallback: 'browser' }
GET  /api/session/:id/report        → raport + snapshot
```

Kody: `400` brak tekstu, `404` sesja wygasła, `409` sesja zakończona, `429` rate limit (120/min/IP,
`trust proxy: 1` bo za Traefikiem).

Kształt JSON-a z modelu jest w `prompt.js` (`RESPONSE_CONTRACT`) i walidowany w `normalizeTurn()`
— moody i gesty są whitelistowane, `say` przycinane do 700 znaków.

---

## 7. Lip-sync — decyzja, której nie cofaj

TalkingHead **nie ma modułu polskiego** (`en, de, fr, pt-BR, fi, lt, bn`), a Gemini TTS nie zwraca
timestampów słów. Dlatego `src/avatar.js`:

1. dostaje PCM 16-bit z `/api/tts`,
2. liczy RMS w oknach 45 ms,
3. normalizuje po 92. percentylu i wygładza,
4. wysyła do `head.speakAudio({ audio, anim })` animację `{ jawOpen, mouthFunnel, mouthPucker }`.

Zmierzone: `jawOpen` przybiera 23 różne wartości w trakcie wypowiedzi (0 → 0,98). Usta ruszają
się w rytm mowy, ale nie rozróżniają fonemów. To świadomy kompromis MVP.

Jeśli chcesz prawdziwe visemy: Azure Speech zwraca `viseme ID` dla polskiego → użyj
`speakAudio({ visemes, vtimes, vdurations })` i moduł polski nie jest potrzebny.

Fallback: brak audio z API → `speechSynthesis` (pl-PL) + „klapa" ust na `setFixedValue('jawOpen')`.

---

## 7a. Limity Gemini (zmierzone, nie z docs)

| rzecz | limit na free tier | co robi kod |
|---|---|---|
| TTS (`*-tts`) | **10 żądań/dobę na model** | rotacja 4 modeli, cache 120 wpisów, cooldown 15 min na wyczerpany model |
| tekst (`3.5-flash-lite`) | dzienny limit jest wysoki (dziesiątki wywołań przeszły bez 429) | łańcuch fallbacków modeli |
| `gemini-2.5-flash` | **404 „no longer available to new users"** | nie jest już domyślny |

Objętość: jedna sesja to ~7 wypowiedzi TTS (powitanie + 5-6 tur), więc świeży klucz wystarcza
na ~5 sesji dziennie przy rotacji. Po wyczerpaniu wszystko dalej działa — tylko innym głosem.

## 8. Pułapki, na które już się nadzialiśmy

| problem | rozwiązanie w kodzie |
|---|---|
| `gemini-2.5-flash` → 404 „no longer available to new users" | domyślnie `gemini-3.5-flash-lite` + łańcuch fallbacków w `llm.js` |
| `thinkingBudget: 0` → 400 na modelach 3.x | `thinkingLevel: 'low'` dla 3.x/4.x, retry bez thinkingConfig przy 400 |
| `gemini-3.8-flash-tts` zwraca **audio/wav**, nie PCM | `parseWav()` w `tts.js` normalizuje do PCM mono |
| TTS ~3,5 s na wypowiedź | akceptowalne: tekst pojawia się natychmiast, audio dochodzi po chwili |
| **TTS free tier = 10 żądań/dobę na model** (429 `GenerateRequestsPerDayPerProjectPerModel-FreeTier`) | rotacja 4 modeli + cache + cooldown 15 min w `tts.js`; ostatecznie lektor przeglądarki |
| `speechSynthesis` potrafi nigdy nie odpalić | guard 1,6 s + limit czasu w `speakBrowser()` / `speakSystem()` |
| uczeń mówi podczas mowy awatara | barge-in: `avatar.stop()` na początku `submitAnswer()` |
| **mikrofon wyłączał się po 2,4 s ciszy** i po każdej odpowiedzi | tryb ciągły: `armed` (ma działać) + `paused` (mówi awatar); `onend` restartuje silnik, dopóki `armed && !paused` |
| **TTS czytał na głos instrukcję stylu** (36 znaków → 15 s audio) | do modelu idzie tylko `{ text }`; zero promptu w `tts.js` — sprawdzone, że bez instrukcji to 2,2 s |
| **model włożył instrukcje w pole `say`** (uczeń słyszał prompt) | reguła w skillu + `sanitizeSay()` w `harness.js` (wzorce meta + limit 320 znaków) |
| usta otwierały się jak przy krzyku | skala `jawOpen` × 0,5 w `envelopeAnim`, fallback flap max 0,34 |
| `hidden` nie działał na elementach z `display:flex` | globalna reguła `[hidden]{display:none!important}` |
| paski w raporcie niewidoczne | `<span>` w `<span>` nie przyjmuje `height` → `display:block` |
| awatar patrzył w sufit | usunięte `lookAtCamera()` przy starcie; `avatarIdleHeadMove` 0,32 |
| pliki w obrazie bez prawa odczytu dla `node` | `COPY --chown=node:node` + `chmod -R a+rX` |
| build Dockera wywalał się na `~/.docker` | lokalnie `DOCKER_BUILDKIT=0` (tylko na tej maszynie) |

---

## 9. Wdrożenie (Dokploy v0.26.3 + OVH)

Pełna instrukcja: `DEPLOY.md`. Skrót decyzji:

- **Application** (nie Compose), Build Type **Dockerfile**, `Docker Context Path = .`,
  `Docker Build Stage` puste.
- Port ustawia się **nie** w General, tylko w **Domains → Container Port = 3000**.
- Zmienne w **Environment** trzeba **zapisać** (Save) przed deployem — inaczej kontener ich nie ma.
- Domena: HTTPS ON + `Certificate Provider = Let's Encrypt`; **najpierw DNS, potem domena**.
- 2 GB RAM wystarczy na runtime, ale `docker build` potrafi zamrozić maszynę → swap albo build w CI.

---

## 9c. Tło i mikrofon — decyzje produktowe

- Tło sceny: `public/backgrounds/sala.jpg` (sala egzaminacyjna), warstwa `.stage::before`
  w `src/styles.css` — przygaszona (`brightness` przez gradient), rozmyta 1,8 px, `isolate`
  na `.stage` pilnuje kolejności warstw: tło 0 → awatar 1 → kurtyna 2 → napisy 3.
- Mikrofon **domyślnie wyłączony**; `startExam()` nie woła już `resume()`, tylko `setStatus('idle')`.
  Włącza się po kliknięciu i od tego momentu działa ciągle (patrz 9b).

## 9b. Mikrofon (stan obecny)

`src/speech.js` trzyma trzy flagi: `armed` (użytkownik chce słuchać), `paused` (egzaminatorka
mówi — silnik zatrzymany, ale `armed` zostaje), `running` (silnik faktycznie nasłuchuje).
`onend` restartuje nasłuch po 250 ms, dopóki `armed && !paused`. Odpowiedź leci do serwera
dopiero, gdy minie 2,2 s ciszy **i** w buforze jest tekst. Wejście w turę wywołuje
`pause()`, koniec wypowiedzi awatara — `resume()`. Koniec egzaminu wywołuje `disable()`.

## 9a. Imię ucznia

`POST /api/session` wymaga `{ "name": "..." }` (2–40 znaków, walidacja i sanityzacja
w `server/index.js`). Imię trafia do `session.student.name`, do system promptu
(„zwracaj się po imieniu, poprawny wołacz"), do `snapshot()` i do raportu.
Frontend: bramka w `index.html` (`#name`) + `localStorage['lernoo:name']`,
przycisk „Zacznij próbę" jest zablokowany do skutku.

## 10. Co jest zrobione, a czego nie ma

Zrobione i sprawdzone:

- [x] pełna pętla egzaminu (6 tur) z LLM-em i TTS-em Gemini
- [x] lip-sync z obwiedni PCM (zmierzony)
- [x] fallback offline (bez klucza działa całość, tylko skryptowo)
- [x] raport z 5 kryteriami, XP, timer, pamięć egzaminatora w panelu
- [x] responsywność (desktop + 390×844), `prefers-reduced-motion`
- [x] Docker (multi-stage, non-root, healthcheck) — obraz zbudowany i przetestowany
- [x] `smoke` + `e2e` (playwright-core na systemowym Chrome)
- [x] bramka z imieniem ucznia i raport podpisany imieniem
- [x] filtr meta-treści w mowie (`sanitizeSay`) — przetestowany na 6 przypadkach

Świadomie poza zakresem MVP (kolejność, jaką bym obrał):

1. **Zapis sesji** (Postgres/SQLite) — teraz raport ginie po restarcie procesu.
2. **Replay audio** — nagranie odpowiedzi ucznia do odsłuchania w raporcie.
3. **Tryb egzaminu ósmoklasisty** i poziomy trudności (`A2/B1/B2`) — `topics.js` ma tylko 3 tematy.
4. **Prawdziwe visemy** (Azure) zamiast obwiedni.
5. **Auth + quota** — teraz każdy może wygenerować dowolną liczbę sesji (rate limit 120/min/IP).
6. **Licencja awatara** — `avaturn.glb`/`vroid.glb` są **non-commercial**; do produkcji MPFB (CC0).

---

## 11. Zasady dla agenta, który tu wejdzie

1. **Nie zmieniaj faz na sterowane przez model.** Deterministyczne przejścia to celowa decyzja.
2. **Nie commituj `.env`.** Klucz API żyje tylko lokalnie i w Dokploy (Environment).
3. **Nie usuwaj `offline.js`.** To bezpiecznik: demo musi działać bez klucza i przy 429/503.
4. **Testuj na trzech poziomach**: `npm run build` → `npm run smoke` → `npm run e2e`.
   Bez tego nie twierdź, że coś działa.
5. **Nie zmieniaj modeli bez sprawdzenia `/v1beta/models`** — Gemini wyłącza stare modele
   dla nowych kont i dostajesz 404, nie 400.
6. Nazwy pól w Dokploy sprawdzaj w tagu wersji, którą ma właściciel (v0.26.3) — docs opisują nowszą.

Debugowanie w przeglądarce: `window.__lernoo` (stan + `api`), `GET /api/health` pokazuje tryby.
Logi serwera: `[llm]`, `[tts]` z modelem i statusem, `[turn]` z błędami.
