import {describe,expect,it} from 'vitest';
import {compactWordLookupContext as compact,selectedLookupOccurrence,WORD_LOOKUP_CONTEXT_LIMITS as limits} from '@/lib/word-lookup-context';

describe('compact word lookup evidence',()=>{
 it('sends the matching sentence and at most one contextual sentence on each side',()=>{
  const text='Esto sobra. Era tarde. Llegó hace unos seis meses. Se quedó allí. Se fue después.';
  const result=compact({text,sourceLanguage:'es',targetWord:'meses',previousText:'No necesario.',nextText:'Tampoco necesario.'});
  expect(result).toEqual({text:'Llegó hace unos seis meses.',previousText:'Era tarde.',nextText:'Se quedó allí.',targetOffset:21});
  expect(compact({...result,sourceLanguage:'es',targetWord:'meses'})).toEqual(result);
 });
 it('borrows only the closest sentence from each adjacent paragraph',()=>{
  const result=compact({text:'They took over.',targetWord:'took',sourceLanguage:'en',
   previousText:'Earlier unrelated. The owners retired.',nextText:'Now they run it. They sold it later.'});
  expect(result).toEqual({text:'They took over.',targetOffset:5,previousText:'The owners retired.',nextText:'Now they run it.'});
  expect(compact({...result,sourceLanguage:'en',targetWord:'took'})).toEqual(result);
 });
 it.each([
  ['en','She waited. Mr. Ortiz received the parcel. She went home.','Ortiz','Mr. Ortiz received the parcel.'],
  ['es','Ya era tarde. El Sr. Martín llegó. ¿Qué quería?','Martín','El Sr. Martín llegó.'],
  ['es','Era tarde. ¿Qué quería? Ella salió.','quería','¿Qué quería?'],
 ] as const)('preserves titles, punctuation and adjacent sentence boundaries (%s)',(sourceLanguage,text,targetWord,sentence)=>{
  expect(compact({text,sourceLanguage,targetWord}).text).toBe(sentence);
 });
 it('uses the clicked occurrence, rebases its index, and is idempotent with adjacent duplicate spellings',()=>{
  const text='I deposited cash at the bank. Later I walked along the bank. The river was high.';
  const result=compact({text,targetWord:'bank',sourceLanguage:'en',targetOffset:text.lastIndexOf('bank')});
  expect(result).toEqual({text:'Later I walked along the bank.',targetOffset:25,previousText:'I deposited cash at the bank.',nextText:'The river was high.'});
  expect(compact({...result,targetWord:'bank',sourceLanguage:'en'})).toEqual(result);
 });
 it('carries the precise offset for a repeat within one sentence',()=>{
  const text='The bank beside the bank of the river was closed.';
  const result=compact({text,targetWord:'bank',targetOffset:text.lastIndexOf('bank')});
  expect(result).toEqual({text,targetOffset:20});
  expect(compact({...result,targetWord:'bank'})).toEqual(result);
 });
 it('reports a 1-based occurrence only for a verified repeat in the exact current text',()=>{
  const text='AHÍ mismo dijo que ahi\u0301 no estaba.';
  const match={text,targetWord:'ahí',targetOffset:text.indexOf('ahi')};
  expect(selectedLookupOccurrence(match)).toBe(2);
  expect(selectedLookupOccurrence({...match,targetOffset:0})).toBe(1);
  expect(selectedLookupOccurrence({...match,targetOffset:1})).toBeUndefined();
  expect(selectedLookupOccurrence({...match,targetOffset:undefined})).toBeUndefined();
  expect(selectedLookupOccurrence({text:'AHÍ dijo algo.',targetWord:'ahí',targetOffset:0})).toBeUndefined();
 });
 it('keeps a bounded cluster without selecting one occurrence when there is no reliable offset',()=>{
  const text='Earlier. I deposited cash at the bank. We ate. The bank of the river was flooded. Later.';
  const result=compact({text,targetWord:'bank',targetOffset:31});
  expect(result).toEqual({text:'I deposited cash at the bank. We ate. The bank of the river was flooded.'});
  expect(compact({...result,targetWord:'bank'})).toEqual(result);
 });
 it('does not widen the context to many short sentences merely because the byte budget permits it',()=>{
  expect(compact({text:'The bank shut. We left. It rained. The bank flooded.',targetWord:'bank'})).toEqual({text:'bank'});
 });
 it('does not choose a distant occurrence arbitrarily when both cannot fit',()=>{
  const text='The bank closed. '+('An unrelated sentence. '.repeat(100))+'He sat on the bank of the river.';
  expect(compact({text,targetWord:'bank'})).toEqual({text:'bank'});
  expect(compact({text:'bank',targetWord:'bank'})).toEqual({text:'bank'});
 });
 it('matches complete lookup words case-insensitively without changing NFC accents or apostrophes in context',()=>{
  const spanish='Otro texto. AHI\u0301 empieza. Sigue igual.';
  const result=compact({text:spanish,targetWord:'ahí',sourceLanguage:'es',targetOffset:spanish.indexOf('AHI')});
  expect(result.text).toBe('AHI\u0301 empieza.');
  expect(result.targetOffset).toBe(0);
  const english=compact({text:'Earlier. The author’s book sold. Later.',targetWord:"AUTHOR'S"});
  expect(english.text).toBe('The author’s book sold.');
  expect(english.targetOffset).toBe(4);
  expect(compact({text:'Unrelated: banking and river-bank.',targetWord:'bank',previousText:'Do not forward this.'})).toEqual({text:'bank'});
 });
 it('does not strip accents to make a false occurrence',()=>{
  expect(compact({text:'Si viene, salimos.',targetWord:'sí',sourceLanguage:'es'})).toEqual({text:'sí'});
 });
 it('accepts a phrase and matches the selected spelling across line wrapping',()=>{
  const text='Earlier. They took\nover the shop. Later.';
  expect(compact({text,targetWord:'took over'})).toEqual({text:'They took\nover the shop.',targetOffset:5,previousText:'Earlier.',nextText:'Later.'});
 });
 it('keeps the exact target in an oversized unpunctuated sentence and bounds both neighbors',()=>{
  const text='😀 '.repeat(1100)+'tenemos '+'🤞 '.repeat(1100);
  const result=compact({text,targetWord:'tenemos',targetOffset:text.indexOf('tenemos'),sourceLanguage:'es',
   previousText:'á '.repeat(450),nextText:'é '.repeat(450)});
  expect(result.text.length).toBeLessThanOrEqual(limits.text);
  expect(result.previousText?.length).toBeLessThanOrEqual(limits.adjacent);
  expect(result.nextText?.length).toBeLessThanOrEqual(limits.adjacent);
  expect(result.text.slice(result.targetOffset!,result.targetOffset!+7)).toBe('tenemos');
  expect(result.text).toBe(result.text.toWellFormed());
  expect(compact({...result,targetWord:'tenemos',sourceLanguage:'es'})).toEqual(result);
 });
 it('has a deterministic bounded fallback for text-only callers and blank or missing context',()=>{
  expect(compact({text:'One sentence. More here.'})).toEqual({text:'One sentence.',nextText:'More here.'});
  expect(compact({text:'\n  ',targetWord:'meses'})).toEqual({text:'meses'});
 });
});
