import { describe, expect, it, vi, afterEach } from 'vitest';
import { sentencePatternHint, speakInBrowser, validSourceLanguage } from '@/components/reader/language-tools';
afterEach(()=>vi.unstubAllGlobals());
describe('language-aware reader controls',()=>{
 it('accepts only supported source languages from navigation',()=>{
  expect(validSourceLanguage('es')).toBe('es');expect(validSourceLanguage('en')).toBe('en');expect(validSourceLanguage('fr')).toBeNull();expect(validSourceLanguage(null)).toBeNull();
 });
 it('uses Spanish grammar concepts instead of English sentence templates',()=>{
  expect(sentencePatternHint('es')).toContain('tácito');expect(sentencePatternHint('es')).not.toContain('SVOC');expect(sentencePatternHint('en')).toContain('SVOC');
 });
 it('selects a Spanish voice and language instead of default English voice',async()=>{
  const voice={lang:'es-MX'};
  const speak=vi.fn(u=>u.onend());
  vi.stubGlobal('window',{speechSynthesis:{getVoices:()=>[{lang:'en-US'},voice],cancel:vi.fn(),speak}});
  vi.stubGlobal('SpeechSynthesisUtterance',class {constructor(public text:string){} });
  await speakInBrowser('El niño lee.','es');
  expect(speak.mock.calls[0][0]).toMatchObject({text:'El niño lee.',lang:'es-MX',voice});
 });
 it('reports missing Spanish voice rather than reading with English voice',async()=>{
  const speak=vi.fn();vi.stubGlobal('window',{speechSynthesis:{getVoices:()=>[{lang:'en-US'}],speak}});
  await expect(speakInBrowser('corazón','es')).rejects.toThrow('西班牙语语音');expect(speak).not.toHaveBeenCalled();
 });
});

function speechFixture(voices: {lang:string}[] = []) {
 class Utterance {
  lang='';
  voice: {lang:string} | null=null;
  onstart: (()=>void) | null=null;
  onend: (()=>void) | null=null;
  onerror: (()=>void) | null=null;
  constructor(public text:string) {}
 }
 const synth={getVoices:()=>voices,cancel:vi.fn(),speak:vi.fn<(utterance:Utterance)=>void>(),addEventListener:vi.fn(),removeEventListener:vi.fn()};
 vi.stubGlobal('window',{speechSynthesis:synth});
 vi.stubGlobal('SpeechSynthesisUtterance',Utterance);
 return synth;
}

it.each([['en','en-US'],['es','es-ES']] as const)('starts %s speech in the click call even before browser voice discovery',async(language,locale)=>{
 vi.useFakeTimers();
 try {
  const synth=speechFixture();
  synth.speak.mockImplementation(utterance=>utterance.onend?.());
  const result=speakInBrowser('fixture',language).catch(error=>error);
  const immediate=synth.speak.mock.calls[0]?.[0];
  await vi.advanceTimersByTimeAsync(1200);
  await result;
  expect(immediate).toMatchObject({lang:locale,voice:null});
 } finally {vi.useRealTimers();}
});

it('settles the superseded utterance even if cancel fires no event',async()=>{
 const synth=speechFixture([{lang:'en-US'}]);
 const firstController=new AbortController();
 const failure=vi.fn();
 const old=speakInBrowser('first','en',firstController.signal).catch(failure);
 synth.speak.mockImplementationOnce(utterance=>utterance.onend?.());
 await speakInBrowser('second','en');
 const beforeStaleAbort=synth.cancel.mock.calls.length;
 try {expect(failure).toHaveBeenCalledWith(expect.objectContaining({name:'AbortError'}));}
 finally {firstController.abort();await old;}
 expect(synth.cancel).toHaveBeenCalledTimes(beforeStaleAbort);
});

it('times out if the speech engine never starts playback',async()=>{
 vi.useFakeTimers();
 try {
  const synth=speechFixture([{lang:'en-US'}]);
  const controller=new AbortController();
  const failure=vi.fn();
  const result=speakInBrowser('fixture','en',controller.signal).catch(failure);
  await vi.advanceTimersByTimeAsync(8000);
  try {expect(failure).toHaveBeenCalledWith(expect.objectContaining({message:expect.stringContaining('朗读未能启动')}));}
  finally {controller.abort();await result;}
  expect(synth.cancel).toHaveBeenCalledTimes(2);
 } finally {vi.useRealTimers();}
});

it('does not cut off a long reading after the engine starts playback',async()=>{
 vi.useFakeTimers();
 try {
  const synth=speechFixture([{lang:'es-ES'}]);
  synth.speak.mockImplementation(utterance=>utterance.onstart?.());
  const result=speakInBrowser('A long passage.','es');
  await vi.advanceTimersByTimeAsync(30000);
  expect(synth.cancel).toHaveBeenCalledTimes(1);
  synth.speak.mock.calls[0][0].onend?.();
  await result;
 } finally {vi.useRealTimers();}
});
