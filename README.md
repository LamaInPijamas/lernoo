# lernoo

Trener ustnego egzaminu z języka polskiego. Awatar 3D (Pani Zofia) prowadzi rozmowę:
wita, zadaje temat, dopyta o to, co powiedziałeś, przechodzi do tekstu ikonicznego
i wystawia ocenę wg pięciu kryteriów. Przed startem uczeń podaje imię — egzaminatorka
zwraca się do niego po imieniu, a raport jest podpisany.

Wszystko, co decyduje o rozmowie — persona, pamięć, kolejność faz, ocena — siedzi
w tym repozytorium. Nie ma tu zamkniętej platformy awatarowej ani agentowej.

```
przeglądarka                          serwer (Express)
┌───────────────────────┐             ┌──────────────────────────────┐
│ TalkingHead (3D)      │             │ harness.js  ── maszyna stanów │
│  ├ awatar .glb        │  POST turn  │ skills/egzaminator.md ─ persona│
│  └ usta z obwiedni    │ ──────────▶ │ prompt.js   ── kontrakt JSON  │
│ Web Speech API (STT)  │ ◀────────── │ llm.js      ── Gemini         │
│ odtwarzanie PCM/TTS   │  say+mood   │ tts.js      ── Gemini TTS     │
└───────────────────────┘  +score     │ offline.js  ── plan B         │
                                      └──────────────────────────────┘
```

## Jak to wygląda

| start | egzamin | raport |
|---|---|---|
| ![start](docs/screens/01-start.png) | ![egzamin](docs/screens/02-egzamin.png) | ![raport](docs/screens/04-raport.png) |

## Szybki start

```bash
npm install
cp .env.example .env      # opcjonalnie: wklej GEMINI_API_KEY
npm run dev               # http://localhost:5173 (Vite + API na :3000)
```

Produkcyjnie:

```bash
npm run build
npm start                 # http://localhost:3000
```

Bez klucza API aplikacja **działa** — egzaminator korzysta z banku pytań, ocenia
heurystycznie, a mówi lektorem systemowym. Klucz dokłada LLM i głos Gemini.

## Tryby

| | bez `GEMINI_API_KEY` | z `GEMINI_API_KEY` |
|---|---|---|
| prowadzenie rozmowy | skrypt + bank pytań (`offline.js`) | Gemini (`GEMINI_MODEL`) |
| reakcja na treść wypowiedzi | heurystyka: długość, słowa kluczowe, wata | model czyta transkrypt i pamięć |
| głos | `speechSynthesis` (pl-PL) | Gemini TTS, PCM 24 kHz (model rotowany, z cache) |
| ruchy ust | „klapa" na czas mowy | obwiednia amplitudy z PCM |

## Gdzie jest „mózg"

| plik | rola |
|---|---|
| `server/exam/harness.js` | maszyna stanów: `intro → zadanie1 → pytania → zadanie2 → ocena`, limity tur, pamięć, punktacja |
| `server/skills/egzaminator.md` | skill egzaminatorki: ton, długość wypowiedzi, rubryka, zasady zachowania. Markdown z frontmatterem — podmienisz personę bez dotykania kodu |
| `server/exam/prompt.js` | składa system prompt z sesji (temat, pamięć, faza) + kontrakt JSON odpowiedzi |
| `server/exam/llm.js` | Gemini z wymuszonym JSON-em, timeoutem i jednym retry; `null` → fallback |
| `server/exam/tts.js` | Gemini TTS → PCM 16-bit |
| `server/exam/offline.js` | egzaminator awaryjny + heurystyczna ocena |
| `src/avatar.js` | TalkingHead: `setMood`, `playGesture`, mowa z PCM lub lektora |
| `src/speech.js` | dyktowanie w przeglądarce (bez wysyłania audio na serwer) |
| `src/main.js` | UI, stany, raport, bramka z imieniem |

Fazy ustala kod, nie model. Model dostaje fazę jako fakt i nie może jej zmienić —
dzięki temu egzamin nie rozjeżdża się, gdy LLM zgubi wątek.

## Lip-sync po polsku

TalkingHead nie ma modułu polskiego (ma `en, de, fr, pt-BR, fi, lt, bn`), a Gemini TTS
nie zwraca timestampów słów. Dlatego `src/avatar.js` liczy obwiednię amplitudy z PCM-a
(klatka 45 ms) i steruje `jawOpen`, `mouthFunnel`, `mouthPucker`. Język nie ma znaczenia,
więc działa też dla polskiego — kosztem tego, że usta nie rozróżniają `p` od `a`.
Jeśli chcesz prawdziwe visemy, podmień TTS na Azure Speech (zwraca viseme ID) i użyj
`head.speakAudio({ visemes, vtimes, vdurations })`.

## Awatary

| plik | rozmiar | licencja |
|---|---|---|
| `public/avatars/avaturn.glb` | 13 MB | demo Avaturn, **non-commercial** |
| `public/avatars/vroid.glb` | 2,2 MB | demo VRoid, **non-commercial** |

Podmiana: `?avatar=/avatars/vroid.glb`. Własny model musi mieć rig zgodny z Mixamo,
blend shape'y ARKit + Oculus i root o nazwie `Armature` — szczegóły w
[Appendix A TalkingHead](https://github.com/met4citizen/TalkingHead#appendix-a-create-your-own-3d-avatar).

Do wersji komercyjnej: [MPFB](https://static.makehumancommunity.org/mpfb.html) (CC0),
[Microsoft RocketBox](https://github.com/microsoft/Microsoft-Rocketbox) (MIT) albo
własne konto Avaturn z licencją komercyjną.

## Testy

```bash
npm run smoke                     # backend: fazy, raport, TTS (bez przeglądarki)
BASE_URL=http://localhost:3000 npm run smoke

npm run e2e                       # pełna pętla w Chrome + zrzuty ekranu
```

`npm run e2e` wymaga uruchomionego serwera i lokalnego Chrome
(`CHROME_PATH`, domyślnie macOS). Zrzuty lądują w `/tmp/lernoo-shots`.

## Zmienne środowiskowe

| zmienna | domyślnie | znaczenie |
|---|---|---|
| `PORT` | `3000` | port HTTP |
| `GEMINI_API_KEY` | — | klucz z [AI Studio](https://aistudio.google.com/apikey); bez niego tryb offline |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | model rozmowy |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-tts` | model głosu |
| `GEMINI_TTS_VOICE` | `Aoede` | barwa głosu |

## Koszt na płatnym planie (stan: grudzień 2026)

| model | rola | cena |
|---|---|---|
| `gemini-3.8-flash-tts` | głos | $9 / 1M tokenów audio = **$0,00225 za 10 s mowy** (≈ $0,013/min) |
| `gemini-3.8-flash-lite-tts` | tańszy głos | $6 / 1M = $0,0015 za 10 s |
| `gemini-3.5-flash-lite` | rozmowa | $0,30 / 1M wejścia, $2,50 / 1M wyjścia |

Jedna sesja egzaminu to ~60 s mowy + ~7 wywołań modelu → **ok. $0,02**.
Minimalne doładowanie w AI Studio to **$5**, czyli ~250 sesji.
Od 1 stycznia 2027 ceny TTS rosną dwukrotnie ($18 / 1M).

## Ograniczenia, o których warto wiedzieć

- **Dyktowanie**: Chrome, Edge, Safari. Firefox nie ma `SpeechRecognition` — zostaje
  pole tekstowe (jest zawsze widoczne jako alternatywa).
- **Mikrofon włącza się raz i zostaje włączony** do końca egzaminu. Pauzuje tylko na czas
  wypowiedzi egzaminatorki (żeby nie słyszeć samej siebie) i wznawia się automatycznie.
  Odpowiedź wysyła się po ~2,2 s ciszy, ale tylko gdy w buforze jest tekst — cisza bez
  słów nie wyłącza nasłuchu. Chrome kończy sesję rozpoznawania po dłuższej ciszy, dlatego
  `src/speech.js` wznawia ją po każdym `onend`.
- **Mikrofon wymaga HTTPS** (albo `localhost`). Na produkcji certyfikat jest obowiązkowy.
- **Sesje trzymane w pamięci procesu** (2 h TTL). Przy więcej niż jednej replice
  potrzebny Redis albo sticky sessions.
- **Gemini TTS: ~10 żądań na dobę na model (free tier).** Aplikacja rotuje między czterema
  modelami (~40 wypowiedzi dziennie), cache'uje powtarzalne kwestie (powitanie, przejścia fazowe)
  i pomija modele, które właśnie zwróciły 429. Mimo to dłuższa sesja demonstracyjna potrafi
  wyczerpać limit — wtedy egzaminatorka mówi lektorem systemowym (`"tts": "browser"` w `/api/health`).
  Do pokazów bez limitu: lokalny [Piper](https://github.com/rhasspy/piper) (MIT) albo płatny plan Gemini.
- **Ocena jest treningowa**, nieoficjalna. Nie udajemy punktacji CKE.
- **Tło sali** (`public/backgrounds/sala.jpg`) to zdjęcie poglądowe ze znakiem wodnym agencji.
  Do publicznego wdrożenia potrzebna jest licencja albo własne zdjęcie — podmiana to jeden plik.
- **Mikrofon startuje wyłączony.** Włącza go dopiero klik użytkownika i od tego momentu
  zostaje włączony do końca egzaminu (pauza tylko na czas wypowiedzi awatara).
- **TTS dostaje wyłącznie tekst do przeczytania.** Żadnych instrukcji stylu w prompcie —
  sprawdzone: dopisane „Powiedz to ciepło…" model czytał na głos (36 znaków → 15 s audio
  zamiast 2,2 s). Styl wynika więc z doboru głosu, nie z promptu.
- **Wyciek „meta" do mowy jest cięty po stronie serwera** (`sanitizeSay`): jeśli model
  włoży w `say` instrukcje, nazwy pól albo fragment persony, uczeń dostaje bezpieczne
  zdanie zamiast promptu. Limit wypowiedzi: 320 znaków.

## Wdrożenie

Krok po kroku: [DEPLOY.md](./DEPLOY.md).
