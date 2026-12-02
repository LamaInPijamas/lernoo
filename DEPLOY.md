# Wdrożenie: Dokploy v0.26.3 + domena z OVH

Aplikacja to **jeden kontener**: Express serwuje API i zbudowany frontend z `dist/`.
Nie potrzebujesz bazy, Redisa ani drugiego serwisu. Jeden `Application` w Dokploy wystarczy.

> Uwaga o wersjach: **v0.26.3** wydano 2 stycznia 2026. Publiczna dokumentacja
> (docs.dokploy.com) opisuje już nowszą wersję, więc nazwy pól poniżej pochodzą
> z kodu źródłowego tagu `v0.26.3`, nie z docs.

---

## 0. Co musisz mieć

| | |
|---|---|
| VPS | min. 2 GB RAM / 30 GB dysku. Oficjalne minimum Dokploy to 2 GB, ale UI samego Dokploy ostrzega, że buildery wolą **4 GB**. Przy 2 GB dorzuć 2 GB swapu — inaczej `docker build` potrafi zamrozić maszynę. |
| Dokploy | zainstalowany, panel dostępny (najlepiej pod własną subdomeną, nie po `IP:3000`) |
| Domena | kupiona w OVH, z rekordem `A` wskazującym na IP VPS |
| Porty | **22, 80, 443 otwarte** w firewallu. Let's Encrypt używa HTTP-01, czyli port 80 musi być osiągalny z internetu. |
| Klucz Gemini | opcjonalny: [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Bez niego aplikacja działa w trybie offline (bank pytań + lektor przeglądarki). |

---

## 1. Kod na GitHub

```bash
cd /Users/ruslantrytsetskyi/Downloads/lernoo
git init                       # jeśli jeszcze nie ma repo
git add .
git commit -m "lernoo: trener egzaminu ustnego"
git branch -M main
git remote add origin git@github.com:TWOJ-LOGIN/lernoo.git
git push -u origin main
```

`.env` jest w `.gitignore` — klucza nie wysyłasz do repo. `node_modules/` i `dist/` też.

---

## 2. DNS w OVH (zrób to PRZED dodaniem domeny w Dokploy)

Traefik zamawia certyfikat dopiero wtedy, gdy domena już wskazuje na VPS. Jeśli dodasz
domenę za wcześnie, cert nie powstanie i trzeba będzie domenę usunąć i dodać ponownie.

OVH → **Web Cloud → Domeny i DNS → [twoja domena] → Strefa DNS**:

| Typ | Subdomena | Wartość | TTL |
|---|---|---|---|
| `A` | `@` (pusta = domena główna) | IPv4 Twojego VPS | 3600 |
| `A` | `www` | ten sam IPv4 (albo `CNAME www → @`) | 3600 |

- **Rekord `AAAA` usuń**, jeśli istnieje i wskazuje gdzie indziej (np. na hosting OVH).
  Zostawiony `AAAA` potrafi zepsuć HTTPS, bo przeglądarka pójdzie po IPv6, a tam nie ma aplikacji.
- Propagacja: OVH oficjalnie do 24 h, w praktyce minuty. Pospiesz się tylko z TTL.
- Sprawdzenie z terminala:

```bash
dig +short twojadomena.pl A
dig +short www.twojadomena.pl A
```

Oba muszą zwrócić IP VPS.

---

## 3. Aplikacja w Dokploy

**Projects → [projekt] → [environment, np. production] → `+ Create Service` → Application.**

### 3a. General → Provider (źródło kodu)

| Pole | Wartość |
|---|---|
| GitHub Account | Twoja integracja (dodasz ją w **Settings → Git Providers**, jeśli nie ma) |
| Repository | `TWOJ-LOGIN/lernoo` |
| Branch | `main` |
| Build Path | `/` |
| Trigger Type | `On Push` |

Kliknij **Save** (każda karta ma własny przycisk — bez tego zmiana nie istnieje).

### 3b. General → Build Type

Wybierz **Dockerfile** i wypełnij:

| Pole | Wartość | Dlaczego |
|---|---|---|
| Docker File | `Dockerfile` | plik jest w rootcie repo |
| Docker Context Path | `.` | `COPY` w Dockerfile sięga do roota |
| Docker Build Stage | *(puste)* | bierzemy ostatni stage = runtime |

Kliknij **Save** na tej karcie.

> `EXPOSE` nie jest wymagane przez Dokploy, ale mamy je w Dockerfile dla jasności.
> Nie używaj **Advanced → Ports** — przy pracy z domeną koliduje z Traefikiem.

---

## 4. Environment (zmienne + sekret)

Zakładka **Environment → Environment Settings**, po jednej zmiennej na linię:

```env
PORT=3000
GEMINI_API_KEY=wklej-tutaj-swoj-klucz
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_TTS_MODEL=gemini-3.8-flash-tts
GEMINI_TTS_VOICE=Aoede
```

**Kliknij Save.** To jest najczęstszy błąd: bez Save deploy czyta poprzedni stan z bazy
i w kontenerze nie ma klucza. UI pokazuje „You have unsaved changes" — dopóki tego nie
zapiszesz, przycisk Save jest nieaktywny.

Przełącznik **Create Environment File** możesz zostawić włączony: nasz Dockerfile kopiuje
tylko `package.json`, `index.html`, `vite.config.js`, `src/`, `public/`, `server/` — nie robi
`COPY . .`, więc plik `.env` z sekretami nie wpadnie do obrazu.

> **Limit, o którym warto wiedzieć przed demo:** darmowy Gemini TTS to ok. **10 wypowiedzi
> na dobę na model**. Aplikacja rotuje cztery modele (~40 wypowiedzi) i cache'uje powtarzalne
> kwestie, ale przy dłuższym pokazie limit się skończy i egzaminatorka przejdzie na lektora
> systemowego. Jeśli to ma być demo dla kilku osób, rozważ płatny plan Gemini albo Piper.

Bez `GEMINI_API_KEY` aplikacja też wstanie — sprawdź w logach, który tryb działa:

```
lernoo → http://0.0.0.0:3000
  LLM: gemini (gemini-3.5-flash-lite)
  TTS: gemini (Aoede)
```

albo `LLM: offline`, `TTS: browser` (wersja bez klucza).

---

## 5. Pierwszy deploy

**Deploy** (prawy górny róg) → zakładka **Deployments** → **View** przy najnowszym wpisie.

Build trwa 1–3 min (instalacja zależności + `vite build`). Na końcu powinno być
`Successfully tagged ...` i start kontenera. Jeśli build padnie z braku pamięci
(`Killed`, `exit code 137`) — dodaj swap albo zbuduj obraz w GitHub Actions i użyj
opcji *Deploy z Docker Image*.

Runtime sprawdzisz w **Logs** oraz pod adresem wewnętrznym:

```bash
curl -s http://IP-VPS:3000/api/health   # jeśli wystawiłeś port (na co dzień nie trzeba)
```

Wolisz domenę — patrz krok 6.

---

## 6. Domena + HTTPS

**Domains → Add Domain**:

| Pole | Wartość |
|---|---|
| Host | `twojadomena.pl` |
| Path | `/` |
| Internal Path | *(puste)* |
| Strip Path | wyłączone |
| **Container Port** | `3000` ← to jest port, na którym słucha Express |
| HTTPS | **włączone** |
| Certificate Provider | `Let's Encrypt` |

Powtórz dla `www.twojadomena.pl` (albo ustaw redirect `www → @` w **Advanced → Redirects**).

Po zapisaniu:

- **Validate DNS** na liście domen — Dokploy powie, czy widzi już Twój rekord `A`.
- Wejdź na `https://twojadomena.pl/api/health` → `{"ok":true,...}`.
- Wejdź na `https://twojadomena.pl` → ekran powitalny z „Zacznij próbę".

Domeny działają **bez redeployu** (Traefik czyta konfigurację z pliku i przeładowuje ją na żywo).
Certyfikat Let's Encrypt odnawia się sam, ok. 30 dni przed wygaśnięciem.

### Jeden warunek, o którym łatwo zapomnieć

Mikrofon działa **tylko po HTTPS** (albo na `localhost`). Bez certyfikatu `SpeechRecognition`
zwróci `not-allowed` i zostanie pole tekstowe. Czyli: póki nie ma zielonej kłódki,
egzamin nie będzie „głosowy".

---

## 7. Checklist po wdrożeniu

```bash
# 1. health i tryby
curl -s https://twojadomena.pl/api/health

# 2. czy harness przechodzi całą sesję (6 tur, raport, TTS)
BASE_URL=https://twojadomena.pl node scripts/smoke.js
```

Oczekiwany wynik `smoke`:

```
  tryb: llm=gemini tts=gemini
  wynik: 3.6/5, XP: 216
  fazy: intro → zadanie1 → pytania → zadanie2 → ocena
OK — harness, raport i TTS odpowiadają.
```

W przeglądarce (Chrome/Edge/Safari):

- [ ] ekran powitalny się otwiera, awatar się wczytuje (pierwsze ładowanie ~13 MB, potem cache)
- [ ] po „Zacznij próbę" Pani Zofia mówi i rusza ustami
- [ ] kliknięcie mikrofonu prosi o zgodę i pokazuje „Słucham"
- [ ] po odpowiedzi pojawia się ocena i nowe pytanie
- [ ] na końcu otwiera się raport z 5 kryteriami

---

## 8. Aktualizacje

```bash
git push            # przy Autodeploy ON Dokploy zbuduje sam
```

Ręcznie: **Deploy** (nowy kod), **Rebuild** (ten sam kod, świeży build),
**Reload** (restart bez przebudowy — np. po zmianie zmiennych env).

Zmiana zmiennej środowiskowej wymaga **Reload** albo **Redeploy**, żeby trafiła do kontenera.

---

## 9. Typowe problemy

| Objaw | Przyczyna | Naprawa |
|---|---|---|
| `502 Bad Gateway` / domena nie odpowiada | zły `Container Port`, albo aplikacja nie słucha na `0.0.0.0` | `Container Port = 3000`; w logach musi być `http://0.0.0.0:3000` |
| Certyfikat się nie tworzy | domena dodana przed propagacją DNS, albo port 80 zamknięty | popraw DNS, usuń i dodaj domenę ponownie albo zrestartuj Traefika |
| `EACCES` przy starcie kontenera | pliki bez prawa odczytu dla użytkownika `node` | Dockerfile ma `COPY --chown` + `chmod -R a+rX`; upewnij się, że nie nadpisujesz `USER` |
| Mikrofon nie startuje | brak HTTPS albo przeglądarka bez `SpeechRecognition` (Firefox) | certyfikat LE; Chrome/Edge/Safari |
| Egzaminator mówi głosem systemowym | brak `GEMINI_API_KEY` albo limit TTS | sprawdź `api/health` → `tts`, zobacz logi `[tts] 429` |
| Odpowiedzi są „sztywne", powtarzają bank pytań | tryb `llm=offline` | dodaj `GEMINI_API_KEY` i zrób Reload |
| `Killed` / `exit code 137` przy buildzie | za mało RAM | swap 2 GB albo build w CI |
| Sesja wygasła po restarcie | sesje trzymane w pamięci procesu | to zamierzone w MVP; przy skali potrzebny Redis |

---

## 10. Co jest w kontenerze

```
/app
├── server/            # API, harness, skille, fallback offline
├── dist/              # zbudowany frontend + /avatars/*.glb (13 MB + 2,2 MB)
├── node_modules/      # tylko zależności produkcyjne
└── package.json
```

- proces: `node server/index.js`, użytkownik `node` (nie root)
- `HEALTHCHECK` co 30 s na `/api/health`
- port wewnętrzny: `3000`
- brak stanu na dysku — kontener można zabić i podmienić bez migracji

## 11. Skala (poza MVP)

Sesje trzymamy w `Map` w pamięci procesu (TTL 2 h). To znaczy:

- **jedna replika** — działa bez zmian,
- **więcej replik** — potrzebny Redis albo sticky sessions po `sessionId`,
- **długotrwałe logi sesji** — warto dopisać zapis raportów (np. Postgres),
  bo teraz raport żyje tylko w pamięci i w otwartej karcie.
