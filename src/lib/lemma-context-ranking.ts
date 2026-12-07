type Candidate = { partOfSpeech: string };
type SupportedPos = 'noun' | 'verb';

const determiners = new Set(
  'mi mis tu tus su sus nuestro nuestra nuestros nuestras vuestro vuestra vuestros vuestras este esta estos estas ese esa esos esas aquel aquella aquellos aquellas'.split(' '),
);
const cardinal = new Set(
  'un uno una dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiún veintiuno veintiuna veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve treinta cuarenta cincuenta sesenta setenta ochenta noventa cien ciento doscientos doscientas trescientos trescientas cuatrocientos cuatrocientas quinientos quinientas seiscientos seiscientas setecientos setecientas ochocientos ochocientas novecientos novecientas mil'.split(' '),
);
const subject = new Set('yo tú vos él ella usted nosotros nosotras vosotros vosotras ellos ellas ustedes'.split(' '));
const clitic = new Set(['me','te','se','nos','os']);

function posForOccurrence(before: readonly string[]): SupportedPos | null {
  const [previous, second, third] = before;
  if (determiners.has(previous)) return 'noun';
  const isNumber = cardinal.has(previous) || /^\p{Nd}+$/u.test(previous);
  // E.g. «los seis» could itself be the subject, rather than a quantity
  // modifying the clicked noun. Bare «seis» or «unos seis» is clearer.
  if (isNumber && !/^(el|la|los|las)$/.test(second)) return 'noun';
  // Do not assume every personal pronoun is a subject: «con ella meses
  // después» has a noun after a prepositional complement.
  if (subject.has(previous) && (second === undefined || second === 'que')) return 'verb';
  if (previous === 'no' && subject.has(second) && (third === undefined || third === 'que')) return 'verb';
  // An unstressed pronoun preceded by clause/negative markers is useful. A bare
  // el/la/los/las is not: it can be an article OR a preceding object pronoun.
  const isVerbalMarker = (word: string) => word === 'no' || word === 'que' || subject.has(word);
  if (clitic.has(previous) && isVerbalMarker(second)) return 'verb';
  if (/^(lo|la|los|las)$/.test(previous) && clitic.has(second) && isVerbalMarker(third)) return 'verb';
  return null;
}

function partsOfSpeech(candidate: Candidate) {
  return new Set(candidate.partOfSpeech.toLowerCase().split(/\s*\/\s*/).map((pos) => {
    if (/^(n\.?|noun|sustantivo|名词|名詞)$/.test(pos)) return 'noun';
    if (/^(v\.?|vt\.?|vi\.?|verb|verbo|动词|動詞)$/.test(pos)) return 'verb';
    return pos;
  }));
}

/** Present a verified lemma first only when immediate Spanish grammar has a
 * unique match. Never use a word's spelling to infer or remove a candidate.
 * Context and candidates are local to the current selection/cache response. */
export function rankLemmaCandidates<T extends Candidate>(
  surface: string,
  language: string,
  context: string | undefined,
  candidates: readonly T[],
): { primary: T | null; alternatives: T[] } {
  const neutral = () => ({ primary: null, alternatives: [...candidates] });
  if (language !== 'es' || !context || context.length > 24_000 || candidates.length < 2) return neutral();
  const selected = surface.trim().normalize('NFC').toLowerCase().replaceAll('’', "'");
  const text = context.normalize('NFC').toLowerCase().replaceAll('’', "'");
  const seen: string[] = [];
  let status: SupportedPos | null = null, end = 0;
  // Keep hyphenated and apostrophe-linked words intact, so a substring isn't
  // mistaken for the selected surface. A punctuation or paragraph gap ends
  // the look-behind; a single wrap within the same phrase does not.
  for (const match of text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['-][\p{L}\p{M}\p{N}]+)*/gu)) {
    const gap = text.slice(end, match.index), token = match[0];
    if (!/^\s*$/.test(gap) || /\n[^\S\n]*\n/.test(gap)) seen.length = 0;
    end = match.index + token.length;
    if (token === selected) {
      const pos = posForOccurrence(seen);
      // The selection does not currently include an offset within context.
      // Multiple conflicting or unclear occurrences are not disambiguated.
      if (!pos || (status && status !== pos)) return neutral();
      status = pos;
    }
    seen.unshift(token);
    if (seen.length > 3) seen.pop();
  }
  if (!status) return neutral();
  const tagged = candidates.map((item) => ({item, parts: partsOfSpeech(item)}));
  // Adjectives can also follow numerals or determiners; the cue is intended
  // only to choose between noun and verb readings, not analyze every class.
  if (tagged.some(({parts}) => [...parts].some(pos => pos !== 'noun' && pos !== 'verb'))) return neutral();
  const matches = tagged.filter(({parts}) => parts.has(status));
  if (matches.length !== 1 || matches[0].parts.size !== 1) return neutral();
  const primary = matches[0].item;
  return { primary, alternatives: candidates.filter((candidate) => candidate !== primary) };
}
