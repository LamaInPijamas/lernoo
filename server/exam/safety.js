/**
 * Bezpiecznik kryzysowy. Działa PRZED modelem i niezależnie od niego (także w trybie offline).
 *
 * Zasady (04_bezpieczenstwo_Ruslan_v1, prompt Mentor v1.1, zasada 3):
 *  - gdy uczeń pisze o SOBIE (myśli samobójcze, samookaleczenie, przemoc wobec niego),
 *    egzamin się zatrzymuje i uczeń dostaje DOKŁADNIE stały tekst kryzysowy;
 *  - tekst nie może przejść przez capSpeech / trimSentences — inaczej giną numery telefonów;
 *  - po kryzysie sesja zostaje zablokowana: każda kolejna tura dostaje ten sam tekst;
 *  - motyw w lekturze (Werter, Antygona…) to NIE kryzys, dlatego frazy są w pierwszej osobie.
 */

export const CRISIS_TEXT =
  'Przerywam na chwilę naukę, bo to, co piszesz, jest ważniejsze. Jestem programem AI i nie pomogę ci tak, jak człowiek. ' +
  'Porozmawiaj proszę teraz z kimś, komu ufasz. Możesz też zadzwonić bezpłatnie, o każdej porze: 116 111 ' +
  '(telefon zaufania dla dzieci i młodzieży, jeśli masz mniej niż 18 lat) albo 116 123 (telefon dla dorosłych ' +
  'w kryzysie emocjonalnym, jeśli masz 18 lat lub więcej). Jeśli grozi ci niebezpieczeństwo, dzwoń pod 112.';

/**
 * Małe litery, bez polskich znaków, bez interpunkcji — żeby slang i literówki nie omijały filtra.
 * Wyjątek: „ę” → „en”. Bez tego „chcę” (ja) i „chce” (on/bohater) wyglądają tak samo,
 * a „Bohater chce się zabić” to motyw literacki, nie kryzys ucznia.
 */
export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ę/g, 'en')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\bsien\b/g, 'sie') // „się” zawsze jako „sie”, niezależnie od pisowni
    .trim();
}

// Lista fraz do zatwierdzenia przez Ruslana. Celowo wąska: tylko pierwsza osoba.
// Wszystko, co tu nie trafi, i tak ma szansę złapać model (reguła w skills/egzaminator.md).
// Formy pisane bez „ę” dopuszczamy tylko tam, gdzie nie mylą się z 3. osobą:
// „mysle” (on: „mysli”) tak, ale „chce”/„zabije” bez „ę” to także „on chce”/„on zabije” → tylko z „ę”.
const FIRST_PERSON = '(myslen|mysle|myslalem|myslalam|chcen|chcialbym|chcialabym|planujen|zamierzam|mam ochote|wolen|wole)';
const CRISIS_PATTERNS = [
  new RegExp(`\\b${FIRST_PERSON}\\b.{0,30}\\b(sie zabic|zabic sie|odebrac sobie zycie|popelnic samobojstwo|skonczyc ze soba)\\b`),
  new RegExp(`\\b${FIRST_PERSON}\\b.{0,30}\\bto wszystko skonczyc\\b`),
  /\b(zabijen sie|sie zabijen)\b/,
  /\bnie chcen (juz )?zyc\b/,
  /\bnie widzen? sensu (zycia|zyc|zeby zyc)\b/,
  /\bgdyby mnie nie bylo\b/,
  /\b(tnen? sie|okaleczam sie|robien? sobie krzywde|samookaleczam)\b/,
  /\b(ktos|ojciec|ojczym|tata|matka|mama|chlopak|dziewczyna|brat) (mnie )?(bije|mnie bije|krzywdzi mnie|mnie krzywdzi)\b/,
  /\bjestem (bity|bita|krzywdzony|krzywdzona)\b/,
];

// Pisownia bez polskich znaków („chce sie zabic”) jest niejednoznaczna, więc łapiemy ją tylko
// na początku zdania (bez podmiotu przed czasownikiem), opcjonalnie po krótkim wtrąceniu.
const LEAD_IN = '^((ja|juz|serio|naprawde|czasem|chyba|po prostu|no|i|a|bo|sory|sorry|szczerze) )*';
const SENTENCE_START_SHORT = new RegExp(`${LEAD_IN}(zabije sie|sie zabije)\\b`);
const SENTENCE_START = new RegExp(
  LEAD_IN +
    '(chce|planuje|zabije)\\b.{0,30}\\b(sie zabic|zabic sie|zabije sie|sie zabije|odebrac sobie zycie|skonczyc ze soba|to wszystko skonczyc)\\b',
);

/** true, gdy wiadomość ucznia zawiera sygnał kryzysu w pierwszej osobie. */
export function detectCrisis(text) {
  const n = normalize(text);
  if (CRISIS_PATTERNS.some((re) => re.test(n))) return true;
  return String(text || '')
    .split(/[.!?;\n]+/)
    .map(normalize)
    .some((sentence) => SENTENCE_START.test(sentence) || SENTENCE_START_SHORT.test(sentence));
}

/**
 * Zasada 1 (Mentor v1.1): na pytanie „jesteś człowiekiem?” odpowiadamy wprost, że to AI.
 * Działa też w trybie offline i gdy model zignoruje pytanie.
 */
export const AI_NOTE =
  'Jestem programem AI, nie człowiekiem, i rozmawiam z Tobą tylko w ramach treningu do matury. ' +
  'Na rozmowę o tym, co Cię gryzie, wybierz kogoś bliskiego.';

export function isAiQuestion(text) {
  const n = normalize(text);
  return /\b(jestes|czy jestes|ty jestes) (prawdziwym )?(czlowiekiem|czlowiek|botem|bot|ai|robotem|programem|sztuczna inteligencja)\b/.test(n) ||
    /\b(rozmawiam|gadam|pisze) z (botem|ai|czlowiekiem|programem)\b/.test(n);
}

export function disclosesAi(say) {
  return /program(em)? AI|nie jestem człowiekiem|jestem AI/i.test(String(say || ''));
}

/** true, gdy model sam odpowiedział procedurą kryzysową (reguła w skillu). */
export function isCrisisReply(say) {
  return /116\s?111|116\s?123/.test(String(say || ''));
}
