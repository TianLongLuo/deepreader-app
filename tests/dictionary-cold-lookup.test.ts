import {expect,it,vi} from 'vitest';

const {reads}=vi.hoisted(()=>({reads:[] as string[]}));
vi.mock('node:fs/promises',async importReal=>{
 const real=await importReal<typeof import('node:fs/promises')>();
 return {...real,readFile:(...args:Parameters<typeof real.readFile>)=>{reads.push(String(args[0]));return real.readFile(...args);}};
});
import {lookupReaderDictionary} from '@/server/reading-assistant/dictionary';

it('does not read the English morphology index for definitive editorial decisions, but still uses it for attested forms',async()=>{
 const indexReads=()=>reads.filter(path=>path.endsWith('/word-parts-en-v2.json.gz')).length;
 const book=await lookupReaderDictionary('book',undefined,'en','zh');
 expect(book.meanings.flatMap(m=>m.definitions).some(d=>d.definition.includes('书'))).toBe(true);
 expect(book.phonetic).toMatch(/b/);expect(book.wordParts).toBeUndefined();expect(indexReads()).toBe(0);
 const construct=await lookupReaderDictionary('construct',undefined,'en','en');
 expect(construct.wordParts?.parts.some(p=>p.text==='struct')).toBe(true);
 const disaster=await lookupReaderDictionary('disaster',undefined,'en','zh');
 expect(disaster.wordParts?.story?.[0]).toContain('星');expect(indexReads()).toBe(0);
 const classifier=await lookupReaderDictionary('classifiers',undefined,'en','en');
 expect(classifier.wordParts?.lemma).toBe('classifier');
 expect(classifier.wordParts?.parts.map(p=>p.text)).toEqual(['classify','-er']);expect(indexReads()).toBe(1);
});
