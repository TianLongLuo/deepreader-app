import {expect,it,vi,afterEach} from 'vitest';
import {lookupDictionary} from '@/server/reading-assistant/dictionary';
afterEach(()=>vi.unstubAllGlobals());
it('reads English and Spanish locally even without network',async()=>{
 const network=vi.fn(()=>{throw Error('Network forbidden')});vi.stubGlobal('fetch',network);
 for(const [language,word] of [['en','occasion'],['es','niño'],['es','casa']] as const){const entry=await lookupDictionary(word,undefined,language);expect(entry.provider).toBe('local-wiktionary');expect(entry.phonetic).not.toBe('');}
 expect(network).not.toHaveBeenCalled();
});
it('returns a local miss',async()=>{await expect(lookupDictionary('unlistedfixtureword')).rejects.toMatchObject({status:404});});
it('cancels before IO',async()=>{const c=new AbortController();c.abort();await expect(lookupDictionary('word',c.signal)).rejects.toMatchObject({name:'AbortError'});});
it('includes exact morphology in the existing dictionary response, in both display languages',async()=>{
 const network=vi.fn(()=>{throw Error('No upstream requests')});vi.stubGlobal('fetch',network);
 for(const lang of ['en','zh'] as const){
  const plural=await lookupDictionary('capabilities',undefined,'en',lang);
  expect(plural.formation).toEqual({word:'capabilities',kind:'inflection',base:'capability',form:'plural'});
  const derived=await lookupDictionary('careless',undefined,'en',lang);
  expect(derived.formation).toEqual({word:'careless',kind:'derivation',base:'care',affix:'less',type:'suffix'});
 }
 expect((await lookupDictionary('casa',undefined,'es')).formation).toBeUndefined();
 expect((await lookupDictionary('through',undefined,'en')).formation).toBeUndefined();
 expect(network).not.toHaveBeenCalled();
});
it('enables lemma fallback only in the reader, using local evidence and the requested language',async()=>{
 const {lookupReaderDictionary}=await import('@/server/reading-assistant/dictionary');
 const network=vi.fn(()=>{throw Error('No upstream allowed')});vi.stubGlobal('fetch',network);
 const entry=await lookupReaderDictionary('Tenemos',undefined,'es','zh');
 expect(entry.meanings).toEqual((await lookupDictionary('tener',undefined,'es','zh')).meanings);
 await expect(lookupDictionary('tenemos',undefined,'es','zh')).rejects.toMatchObject({status:404});
 const english=await lookupReaderDictionary('tenemos',undefined,'es','en');
 expect(english.meanings[0].definitions[0].definition).toContain('to have');
 expect(english.formNote).toBe('first-person plural present indicative of tener');
 expect((await lookupDictionary('tenemos',undefined,'es','en')).meanings[0].definitions[0].definition).toBe(english.formNote);
 const c=new AbortController();c.abort();await expect(lookupReaderDictionary('tenemos',c.signal,'es','zh')).rejects.toMatchObject({name:'AbortError'});
 expect(network).not.toHaveBeenCalled();
});
