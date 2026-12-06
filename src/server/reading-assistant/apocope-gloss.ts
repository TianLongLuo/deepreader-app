// Original Chinese learner glosses restricted to the *prenominal* form;
// do not copy every meaning of the lemma (e.g. the title of nobility "grande").
// Sense/usage checks: Diccionario de la lengua española, https://dle.rae.es/
// entries grande, bueno, alguno, ninguno and primero. No runtime lookup.
const prenominal: ReadonlyArray<readonly [word: string, lemma: string, gloss: string]> = [
  ['gran', 'grande', '很大的；重要的；出色的'],
  ['buen', 'bueno', '好的；出色的'],
  ['algún', 'alguno', '某个；某种'],
  ['ningún', 'ninguno', '没有任何一个；一个也没有'],
  ['primer', 'primero', '第一；最先的'],
];

/** Both strings must come from the already-normalized, verified lookup. */
export function readerSpanishApocopeGloss(word: string, lemma: string): string | undefined {
  return prenominal.find(([surface, base]) => surface === word && base === lemma)?.[2];
}
