import {afterEach,expect,it,vi} from 'vitest';
import {lookupDictionary} from '@/server/reading-assistant/dictionary';
afterEach(()=>vi.unstubAllGlobals());
it.each([['en','occasion'],['es','niño'],['es','casa']] as const)('reads %s → Chinese definitions locally for %s',async(language,word)=>{const network=vi.fn(()=>{throw Error('No network')});vi.stubGlobal('fetch',network);const entry=await lookupDictionary(word,undefined,language,'zh');expect(entry.definitionLanguage).toBe('zh');expect(JSON.stringify(entry.meanings)).toMatch(/[\u3400-\u9fff]/);expect(entry.sourceUrl).toContain(language==='en'?'skywind3000/ECDICT':'zh.wiktionary.org');expect(network).not.toHaveBeenCalled();});
it('keeps the English-definition default',async()=>{expect((await lookupDictionary('occasion')).definitionLanguage).toBe('en');});
it('does not silently return English for a Chinese miss',async()=>{await expect(lookupDictionary('unlistedfixtureword',undefined,'es','zh')).rejects.toMatchObject({status:404});});

it.each([
  ['en', 'occasion', '/əˈkeɪ̯ʒən/', 'skywind3000/ECDICT', 'English'],
  ['es', 'casa', '/ˈkasa/', 'zh.wiktionary.org', 'Spanish'],
] as const)('supplies local IPA for %s → Chinese lookup of %s without replacing definitions', async (language, word, ipa, definitionsSource, fragment) => {
  const network = vi.fn(() => { throw Error('No network'); });
  vi.stubGlobal('fetch', network);
  const entry = await lookupDictionary(word, undefined, language, 'zh');
  expect(entry).toMatchObject({
    definitionLanguage: 'zh',
    phonetic: ipa,
    phoneticSource: {
      sourceUrl: `https://en.wiktionary.org/wiki/${word}#${fragment}`,
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
    },
  });
  expect(entry.sourceUrl).toContain(definitionsSource);
  expect(JSON.stringify(entry.meanings)).toMatch(/[\u3400-\u9fff]/);
  expect(network).not.toHaveBeenCalled();
});

it('preserves pronunciation already supplied by the local Spanish → Chinese entry', async () => {
  const entry = await lookupDictionary('niño', undefined, 'es', 'zh');
  expect(entry.phonetic).toBe('/ˈniɲo/');
  expect(entry).not.toHaveProperty('phoneticSource');
});
