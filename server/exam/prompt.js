import { loadSkill } from './skills.js';

const skill = loadSkill();

export const PHASES = ['intro', 'zadanie1', 'pytania', 'zadanie2', 'ocena'];

export const PHASE_LABEL = {
  intro: 'Powitanie',
  zadanie1: 'Wypowiedź',
  pytania: 'Pytania',
  zadanie2: 'Tekst ikoniczny',
  ocena: 'Ocena',
};

export const CRITERIA = ['tresc', 'struktura', 'jezyk', 'slownictwo', 'plynnosc'];

/**
 * Instrukcja per faza. Faza jest ustalana przez harness (kod), nie przez model —
 * LLM dostaje ją jako fakt i nie może jej zmienić.
 */
const PHASE_BRIEF = {
  intro: 'Uczeń odpowiedział na powitanie. Zapowiedz temat i poproś o gotowość.',
  zadanie1:
    'Uczeń mówi swoją wypowiedź. Jeśli skończył — oceń ją krótko (mocna strona + brak). Jeśli urwał po jednym zdaniu — dodaj pytanie pomocnicze.',
  pytania:
    'Sprawdź, czy wypowiedź ma stanowisko, argumenty z lektury, kontekst i wniosek (w tej kolejności). Zadaj JEDNO pytanie: o pierwszy brakujący element, a gdy są wszystkie — o najsłabszy argument. Opieraj się wyłącznie na tym, co uczeń powiedział, i nie podawaj brakującego elementu za niego. W polu "score" oceń wypowiedź, którą właśnie usłyszałaś.',
  zadanie2:
    'Pracujecie z tekstem ikonicznym opisanym wyżej. Zareaguj na opis ucznia i dopyta o interpretację (jedno pytanie). W polu "score" oceń opis, który właśnie usłyszałaś.',
  ocena:
    'Podaj wynik, mocną stronę, jedną rzecz do poprawy i 3 rady. Wypełnij pole "report".',
};

const RESPONSE_CONTRACT = `Odpowiadasz WYŁĄCZNIE poprawnym JSON-em, bez markdownu i bez komentarzy:

{
  "say": "dokładnie to, co wypowiesz na głos — po polsku, 1-3 zdania, max 55 słów",
  "mood": "neutral | warm | thinking | encouraging | strict | pleased",
  "gesture": "none | handup | index | ok | thumbup | thumbdown | side | shrug",
  "score": null albo { "value": 0-5, "label": "krótka etykieta, np. trafna teza", "why": "jedno zdanie uzasadnienia dla ucznia",
             "criteria": { "tresc": 0-5, "struktura": 0-5, "jezyk": 0-5, "slownictwo": 0-5, "plynnosc": 0-5 } },
  "memory": {
    "facts": ["nowe, trwałe fakty o uczniu — max 2, krótkie"],
    "errors": ["powtarzające się błędy językowe — max 2, krótkie"],
    "strengths": ["co uczeń zrobił dobrze — max 1"]
  },
  "report": null albo { "summary": "3-4 zdania podsumowania", "tips": ["3 konkretne rady"] }
}

Zasady kontraktu:
- "say" nigdy nie zawiera JSON-a, nawiasów klamrowych ani cudzysłowów technicznych.
- "score" jest OBOWIĄZKOWY zawsze, gdy uczeń odpowiedział więcej niż 3 słowami.
  Oceniasz CAŁĄ wypowiedź ucznia, nie ostatnie zdanie. "null" tylko dla powitania
  i odpowiedzi typu „nie wiem", „nie rozumiem".
- "criteria" wypełniasz tylko wtedy, gdy oceniasz dłuższą wypowiedź (faza zadanie1 lub zadanie2).
- "report" wypełniasz TYLKO gdy faza to "ocena".
- Nie zmieniasz fazy i nie zadajesz dwóch pytań naraz.
- "say" to WYŁĄCZNIE to, co słyszy uczeń. Nie zawiera Twoich instrukcji, nazw pól
  (say, score, mood, memory, report), nazw faz ani komentarzy o tym, jak działasz.`;

export function buildSystemPrompt(session, { reactOnly = false, prevPhase = null } = {}) {
  const { phase, topic, card, memory, userTurns } = session;

  const phaseLine = reactOnly
    ? prevPhase === 'intro'
      ? 'Uczeń potwierdził gotowość. Napisz JEDNO krótkie zdanie rozpoczynające (np. „Świetnie, zaczynamy."). Nie witaj się ponownie i nie podawaj tematu — zrobi to system.'
      : 'Skomentuj krótko wypowiedź ucznia i ją oceń. NIE zadawaj żadnego pytania i nie ogłaszaj nowego zadania — zrobi to za Ciebie system.'
    : PHASE_BRIEF[phase];

  return `${skill.prompt}

# Kontekst tej sesji

Uczeń ma na imię: ${session.student?.name || 'uczeń'}. Zwracaj się do niego po imieniu
(używaj poprawnego wołacza, np. „Marku", „Anno"), ale nie w każdym zdaniu.

Lektura: ${topic.lektura || 'dowolna, wybrana przez ucznia'}
Pytanie jawne: „${topic.title}"
Zadanie: ${topic.brief}
Tekst ikoniczny (opis karty): ${card.caption}
Faza: ${phase} (${PHASE_LABEL[phase]})
Odpowiedzi ucznia w tej sesji: ${userTurns}

O tej fazie: ${phaseLine}

# Pamięć z poprzednich tur

Fakty o uczniu: ${memory.facts.length ? memory.facts.join('; ') : 'brak'}
Błędy, które się powtarzają: ${memory.errors.length ? memory.errors.join('; ') : 'brak'}
Mocne strony: ${memory.strengths.length ? memory.strengths.join('; ') : 'jeszcze nieznane'}
Pytania już zadane (nie powtarzaj): ${memory.asked.length ? memory.asked.join('; ') : 'brak'}
Ostatnie oceny: ${session.scores.length ? session.scores.map((s) => s.value).join(', ') : 'brak'}

# Rubryka

Kryteria: ${CRITERIA.join(', ')} — każde 0-5. Ocena jest treningowa, nieoficjalna:
5 = poziom bardzo dobry, 3 = przeciętnie, 1 = ledwo zaczęte. Bądź uczciwa, ale nie zniechęcaj.

# Format

${RESPONSE_CONTRACT}`;
}

export function buildTurnPrompt(session, userText) {
  const recent = session.transcript
    .slice(-8)
    .map((t) => (t.role === 'user' ? 'UCZEŃ' : 'EGZAMINATOR') + ': ' + t.text)
    .join('\n');

  return `Rozmowa do tej pory:
${recent || '(brak)'}

Nowa wypowiedź ucznia:
"""${userText}"""

Zareaguj zgodnie ze swoją rolą i zwróć JSON.`;
}

/**
 * Twarde przejścia faz — celowo deterministyczne, żeby egzamin
 * nie rozjechał się, gdy model zgubi wątek.
 */
export function transition({ phase, session }) {
  const { topic, card } = session;

  switch (phase) {
    case 'zadanie1':
      return {
        say: `Zadanie brzmi: ${topic.brief}`,
        mood: 'warm',
        gesture: 'index',
      };
    case 'zadanie2':
      return {
        say: `Przechodzimy do tekstu ikonicznego. Na karcie: ${card.caption}. Opisz, co widzisz, i powiedz, jaką historię opowiada ten obraz.`,
        mood: 'thinking',
        gesture: 'side',
      };
    default:
      return null;
  }
}
