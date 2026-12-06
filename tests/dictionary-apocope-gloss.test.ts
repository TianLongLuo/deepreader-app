import {describe, expect, it} from 'vitest';
import {readerSpanishApocopeGloss} from '@/server/reading-assistant/apocope-gloss';

describe('Chinese learner glosses specific to verified Spanish prenominal forms', () => {
  it.each([
    ['gran', 'grande', '很大的；重要的；出色的'],
    ['buen', 'bueno', '好的；出色的'],
    ['algún', 'alguno', '某个；某种'],
    ['ningún', 'ninguno', '没有任何一个；一个也没有'],
    ['primer', 'primero', '第一；最先的'],
  ])('returns the restricted sense for %s, not the other senses of %s', (word, lemma, meaning) => {
    expect(readerSpanishApocopeGloss(word, lemma)).toBe(meaning);
  });

  it.each([
    ['buen', 'buena'], ['algun', 'alguno'], ['ningun', 'ninguno'],
    ['buenas', 'bueno'], ['cualquier', 'cualquiera'], ['gran', ''],
    ['constructor', 'toString'], ['__proto__', 'grande'],
  ])('leaves unsupported or mismatched pairs (%s, %s) unchanged', (word, lemma) => {
    expect(readerSpanishApocopeGloss(word, lemma)).toBeUndefined();
  });
});
