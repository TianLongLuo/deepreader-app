import {describe,expect,it} from 'vitest';
import {lookupSpanishWordParts} from '@/server/reading-assistant/word-parts-es';

describe('Spanish evidence, not spelling guesses',()=>{
 it('distinguishes attested irregular verb forms from derivation',async()=>{
   const guide=await lookupSpanishWordParts('Tenemos');
   expect(guide?.formOf?.lemma).toBe('tener');
   expect(guide?.formOf?.label[0]).toMatch(/第一人称复数/);
   expect(guide?.parts).toEqual([]);
   expect((await lookupSpanishWordParts('anduvieron'))?.formOf?.lemma).toBe('andar');
 });
 it('preserves diacritics and handles grammatical and enclitic forms',async()=>{
   expect((await lookupSpanishWordParts('de\u0301jame'))?.formOf).toMatchObject({lemma:'dejar'});
   expect((await lookupSpanishWordParts('ponérselo'))?.formOf?.label[0]).toContain('代词');
   expect((await lookupSpanishWordParts('niñas'))?.formOf?.lemma).toBe('niña');
   expect((await lookupSpanishWordParts('felices'))?.formOf?.lemma).toBe('feliz');
 });
 it('attributes evidence from a Chinese-only entry to the Chinese Wiktionary',async()=>{
   const guide=await lookupSpanishWordParts('abonanzaré');
   expect(guide).toMatchObject({source:'zhwiktionary',formOf:{lemma:'abonanzar',source:'zhwiktionary'}});
 });
 it('shows both the witnessed inflection and the underlying semantic construction',async()=>{
   const guide=await lookupSpanishWordParts('desconectó');
   expect(guide?.formOf?.lemma).toBe('desconectar');
   expect(guide?.parts.map(p=>p.text)).toContain('des-');
   for(const word of ['imposible','decoración','desconectado']) {
     expect((await lookupSpanishWordParts(word))?.parts.length).toBeGreaterThan(1);
   }
 });
 it('covers verified derivations outside the editorial set',async()=>{
   const guide=await lookupSpanishWordParts('abiertamente');
   expect(guide?.parts.map(x=>x.text)).toEqual(['abierto','-mente']);
 });
 it('disambiguates productive affixes by the attested modern sense, not their spelling',async()=>{
   const gloss=async (w:string,a:string)=>(await lookupSpanishWordParts(w))?.parts.find(p=>p.text===a)?.gloss?.[0];
   expect(await gloss('extrafirme','extra-')).toBe('格外');
   expect(await gloss('extrafino','extra-')).toBe('格外');
   expect(await gloss('extracelular','extra-')).toBe('之外');
   expect(await gloss('telepromoción','tele-')).toBe('电视');
   expect(await gloss('telebasura','tele-')).toBe('电视');
   expect(await gloss('superagresivo','super-')).toBe('格外');
   for(const w of ['sublimar','subrogar','telesilla','auto','automotor','nerviosismo','platense'])
     expect(await lookupSpanishWordParts(w),w).toBeNull();
 });
 it('abstains on conflicting lemmas, proper names, unrelated strings and mixed lexical senses',async()=>{
   for(const word of ['fui','fueron','vete','experimento','Manila','mas','más','pazco','bardas','vapores','travestis','ZZinventadamente','<casa>','']) {
     expect(await lookupSpanishWordParts(word),word).toBeNull();
   }
 });
});
