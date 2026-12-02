/**
 * Bank tematów egzaminacyjnych.
 * `keywords` służą tylko fallbackowi offline (heurystyka trafności) — LLM ich nie potrzebuje.
 * `followups` to awaryjne pytania, gdy nie ma klucza API.
 */
export const TOPICS = [
  // Zestaw demo z 05_rubryka_Aneta_v7 (folder zespołu „Tutor AI”): 5 pytań jawnych z lekturami.
  {
    id: 'lalka',
    lektura: 'Bolesław Prus, „Lalka”',
    title: 'Konfrontacja marzeń z rzeczywistością',
    brief:
      'Omów zagadnienie na podstawie „Lalki” Bolesława Prusa i wybranego kontekstu. Przedstaw stanowisko, argumenty z lektury, kontekst i wniosek.',
    hints: [
      'Zacznij od stanowiska: co dzieje się z marzeniami bohatera w zderzeniu z rzeczywistością?',
      'Jedną scenę z lektury omów dokładnie i pokaż, JAK dowodzi Twojego stanowiska.',
    ],
    keywords: ['marzeni', 'rzeczywistoś', 'wokulski', 'izabel', 'rzecki', 'idealizm', 'romantyk', 'pozytywi', 'kontekst', 'wniosek'],
    followups: [
      'Którą konkretną scenę z „Lalki” uważasz za najmocniejszy dowód Twojego stanowiska?',
      'Jaki kontekst, historyczny, filozoficzny albo z innego utworu, pogłębi Twoje stanowisko?',
      'Jaki wniosek wyciągasz z tej konfrontacji marzeń z rzeczywistością?',
    ],
  },
  {
    id: 'dziady',
    lektura: 'Adam Mickiewicz, „Dziady cz. III”',
    title: 'Czym dla człowieka może być wolność?',
    brief:
      'Omów zagadnienie na podstawie „Dziadów cz. III” Adama Mickiewicza i wybranego kontekstu. Przedstaw stanowisko, argumenty z lektury, kontekst i wniosek.',
    hints: [
      'Stanowisko to Twoja odpowiedź na pytanie, nie streszczenie dramatu.',
      'Wybierz jedną scenę, np. z więzienia albo Wielką Improwizację, i powiedz, co z niej wynika.',
    ],
    keywords: ['wolnoś', 'konrad', 'improwizac', 'niewol', 'więzien', 'naród', 'romantyz', 'bunt', 'kontekst', 'wniosek'],
    followups: [
      'Która scena z „Dziadów” najlepiej pokazuje, czym jest dla bohatera wolność?',
      'Jaki kontekst pomoże Ci pokazać, że to pytanie jest ważne także poza dramatem?',
      'Jaki wniosek o wolności wyciągasz ze swojej wypowiedzi?',
    ],
  },
  {
    id: 'wesele',
    lektura: 'Stanisław Wyspiański, „Wesele”',
    title: 'Sen o Polsce czy sąd nad Polską?',
    brief:
      'Omów zagadnienie na podstawie „Wesela” Stanisława Wyspiańskiego i wybranego kontekstu. Przedstaw stanowisko, argumenty z lektury, kontekst i wniosek.',
    hints: [
      'Wybierz stronę: sen, sąd, a może jedno i drugie? Uzasadnij wybór.',
      'Postacie fantastyczne to dobry materiał na argument. Wybierz jedną i pokaż, co odsłania.',
    ],
    keywords: ['sen', 'sąd', 'polsk', 'chochoł', 'wernyhor', 'złoty róg', 'chłop', 'inteligen', 'kontekst', 'wniosek'],
    followups: [
      'Którą scenę albo postać z „Wesela” wybierasz jako główny dowód?',
      'Jaki kontekst, historyczny albo z innego utworu, wzmocni Twoje stanowisko?',
      'Jaki wniosek o Polsce wyciągasz z „Wesela”?',
    ],
  },
  {
    id: 'hiob',
    lektura: 'Biblia, Księga Hioba',
    title: 'Motyw cierpienia niezawinionego',
    brief:
      'Omów zagadnienie na podstawie Księgi Hioba i wybranego kontekstu. Przedstaw stanowisko, argumenty z lektury, kontekst i wniosek.',
    hints: [
      'Zacznij od stanowiska: czy cierpienie niewinnego człowieka ma sens?',
      'Pokaż konkretny moment: rozmowę z przyjaciółmi albo odpowiedź Boga.',
    ],
    keywords: ['cierpieni', 'hiob', 'niewinn', 'bóg', 'przyjaci', 'wiar', 'kar', 'próba', 'kontekst', 'wniosek'],
    followups: [
      'Który moment z historii Hioba najlepiej pokazuje, że jego cierpienie jest niezawinione?',
      'Jaki kontekst, na przykład z innego utworu, pogłębi Twoje stanowisko?',
      'Jaki wniosek o cierpieniu niewinnych wyciągasz z tej historii?',
    ],
  },
  {
    id: 'makbet',
    lektura: 'William Szekspir, „Makbet”',
    title: 'Moralna odpowiedzialność za czyny',
    brief:
      'Omów zagadnienie na podstawie „Makbeta” Williama Szekspira i wybranego kontekstu. Przedstaw stanowisko, argumenty z lektury, kontekst i wniosek.',
    hints: [
      'Kto odpowiada za zbrodnie: Makbet, Lady Makbet, czarownice? To Twoje stanowisko.',
      'Pokaż skutki czynów w jednej scenie, np. wyrzuty sumienia bohaterów.',
    ],
    keywords: ['odpowiedzialnoś', 'makbet', 'lady', 'czarownic', 'zbrodni', 'sumieni', 'władz', 'win', 'kontekst', 'wniosek'],
    followups: [
      'Która scena z „Makbeta” najlepiej pokazuje odpowiedzialność za czyny?',
      'Jaki kontekst, filozoficzny albo z innego utworu, pogłębi Twoje stanowisko?',
      'Jaki wniosek o odpowiedzialności wyciągasz z losu Makbeta?',
    ],
  },
];

/**
 * Teksty ikoniczne. Własne SVG w /cards — zero zewnętrznych licencji,
 * zero pobierania z sieci, więc demo działa też offline.
 */
export const CARDS = [
  {
    id: 'okno',
    src: '/cards/okno.svg',
    caption: 'Okno w kamienicy, za szybą jedno zapalone światło',
    questions: [
      'Co widzisz? Opisz kadr w dwóch zdaniach.',
      'Kto może być w środku i czego szuka?',
    ],
  },
  {
    id: 'tlum',
    src: '/cards/tlum.svg',
    caption: 'Tłum na przejściu dla pieszych, jedna osoba stoi w miejscu',
    questions: [
      'Opisz, co zwraca uwagę w tym kadrze.',
      'Dlaczego jedna osoba się zatrzymała? Jaką historię opowiada ten obraz?',
    ],
  },
  {
    id: 'droga',
    src: '/cards/droga.svg',
    caption: 'Droga wychodząca z miasta, ostatni budynek i otwarte pole',
    questions: [
      'Opisz kompozycję kadru.',
      'Co ten obraz mówi o wyborze: zostać czy wyjechać?',
    ],
  },
];

export function pickPair(seed) {
  const n = Math.abs(Number(seed) || 0) % TOPICS.length;
  return { topic: TOPICS[n], card: CARDS[n % CARDS.length] };
}
