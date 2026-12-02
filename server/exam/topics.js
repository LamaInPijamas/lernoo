/**
 * Bank tematów egzaminacyjnych.
 * `keywords` służą tylko fallbackowi offline (heurystyka trafności) — LLM ich nie potrzebuje.
 * `followups` to awaryjne pytania, gdy nie ma klucza API.
 */
export const TOPICS = [
  {
    id: 'samotnosc',
    title: 'Człowiek wobec samotności',
    brief:
      'Opowiedz, jak samotność zmienia bohatera literackiego. Możesz odwołać się do jednej lektury lub do własnego doświadczenia.',
    hints: [
      'Zacznij od tezy: czy samotność niszczy, czy buduje?',
      'Jeden przykład omów dokładnie, zamiast trzech po jednym zdaniu.',
    ],
    keywords: ['samotność', 'bohater', 'lektura', 'uczucia', 'wybór', 'człowiek', 'relacja', 'świat'],
    followups: [
      'Powiedziałeś o samotności bohatera. Skąd wiemy, że to samotność, a nie po prostu brak ludzi wokół?',
      'Czy w Twoim przykładzie samotność była wyborem, czy koniecznością? Co na to wskazuje?',
      'Gdybyś miał jednym zdaniem nazwać cenę tej samotności, co by to było?',
    ],
  },
  {
    id: 'prawda',
    title: 'Prawda i kłamstwo w relacjach',
    brief:
      'Czy kłamstwo dla czyjegoś dobra może być usprawiedliwione? Zajmij stanowisko i uzasadnij je przykładem.',
    hints: [
      'Stanowisko to nie „to zależy" — wybierz stronę, potem pokaż niuans.',
      'Przykład z lektury albo z życia, ale opowiedz go w trzech krokach: sytuacja, decyzja, skutek.',
    ],
    keywords: ['prawda', 'kłamstwo', 'relacja', 'moralność', 'wybór', 'zaufanie', 'bohater', 'decyzja'],
    followups: [
      'Mówiłeś o dobru drugiego człowieka. Kto decyduje, co jest dla niego dobre?',
      'Czy są granice, po których kłamstwo przestaje być „dla dobra"? Podaj jedną.',
      'Jak zmieniłaby się Twoja ocena, gdyby prawda miała kogoś zranić?',
    ],
  },
  {
    id: 'miasto',
    title: 'Miasto jako przestrzeń człowieka',
    brief:
      'Czy miasto kształtuje człowieka, czy tylko jest tłem? Uzasadnij, odwołując się do przykładu z kultury.',
    hints: [
      'Tło czy bohater — to Twoja teza, nie pytanie do mnie.',
      'Zwróć uwagę na przestrzeń: ulica, kamienica, tłum, samotność w tłumie.',
    ],
    keywords: ['miasto', 'przestrzeń', 'człowiek', 'kultura', 'bohater', 'ulica', 'wspólnota', 'samotność'],
    followups: [
      'Wspomniałeś o przestrzeni miasta. Które miejsce w tej przestrzeni jest dla Ciebie najważniejsze? Dlaczego?',
      'Czy bohater, o którym mówisz, mógłby przeżyć to samo na wsi? Co by się zmieniło?',
      'Jak nazwałbyś jednym słowem relację tego człowieka z miastem?',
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
