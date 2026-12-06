import { describe, expect, it, vi, afterEach } from 'vitest';
import { sentencePatternHint, speakInBrowser, validSourceLanguage } from '@/components/reader/language-tools';
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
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
  vi.useFakeTimers();
  const synth=speechFixture([{lang:'en-US'}]);
  const result=expect(speakInBrowser('corazón','es')).rejects.toThrow('西班牙语语音');
  await vi.advanceTimersByTimeAsync(3000);
  await result;expect(synth.speak).not.toHaveBeenCalled();
 });
});

function speechFixture(voices: {lang:string;localService?:boolean;default?:boolean}[] = []) {
 class Utterance {
  lang='';
  voice: {lang:string} | null=null;
  onstart: (()=>void) | null=null;
  onend: (()=>void) | null=null;
  onerror: ((event:{error:SpeechSynthesisErrorCode})=>void) | null=null;
  constructor(public text:string) {}
 }
 const synth=Object.assign(new EventTarget(),{getVoices:()=>voices,paused:false,resume:vi.fn(),cancel:vi.fn(),speak:vi.fn<(utterance:Utterance)=>void>()});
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
  await vi.advanceTimersByTimeAsync(3500);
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
  expect(synth.cancel).not.toHaveBeenCalled();
  synth.speak.mock.calls[0][0].onend?.();
  await result;
 } finally {vi.useRealTimers();}
});

it('resumes a paused engine and submits the first word without cancelling the idle queue',async()=>{
 const synth=speechFixture([{lang:'en-US'}]);
 synth.paused=true;
 synth.speak.mockImplementation(u=>{if(synth.resume.mock.calls.length&&!synth.cancel.mock.calls.length) u.onend?.();});
 const result=speakInBrowser('Petunia','en');
 expect(synth.cancel).not.toHaveBeenCalled();
 expect(synth.resume).toHaveBeenCalledOnce();
 await result;
});

it('waits for the requested voice when Windows enumerates an unrelated language first',async()=>{
 vi.useFakeTimers();
 const voices=[{lang:'zh-CN',localService:true}];
 const synth=speechFixture(voices);
 synth.speak.mockImplementation(u=>u.onend?.());
 const result=speakInBrowser('Petunia','en').catch(e=>e);
 expect(synth.speak).not.toHaveBeenCalled();
 voices.push({lang:'en-US',localService:false},{lang:'en_GB',localService:true});
 synth.dispatchEvent(new Event('voiceschanged'));
 await vi.advanceTimersByTimeAsync(10);
 expect(synth.speak.mock.calls[0]?.[0].voice).toBe(voices[2]);
 await expect(result).resolves.toBeUndefined();
});

it('retries a cold, unavailable default voice when the installed voice appears',async()=>{
 vi.useFakeTimers();
 const voices:{lang:string}[]=[];
 const synth=speechFixture(voices);
 synth.speak.mockImplementation(u=>{if(u.voice)u.onend?.();else u.onerror?.({error:'voice-unavailable'});});
 const result=speakInBrowser('Petunia','en').catch(e=>e);
 expect(synth.speak.mock.calls[0]?.[0].lang).toBe('en-US');
 await vi.advanceTimersByTimeAsync(100);
 voices.push({lang:'en-US'});
 synth.dispatchEvent(new Event('voiceschanged'));
 await vi.advanceTimersByTimeAsync(10);
 expect(synth.speak.mock.calls[1]?.[0].voice).toBe(voices[0]);
 await expect(result).resolves.toBeUndefined();
});

it('does not queue a replacement in the same task as a Windows cancellation',async()=>{
 vi.useFakeTimers();
 const synth=speechFixture([{lang:'en-US'}]);
 let flushing=false;
 synth.cancel.mockImplementation(()=>{flushing=true;setTimeout(()=>{flushing=false;},0);});
 synth.speak.mockImplementation(u=>{if(u.text==='new'&&!flushing)u.onend?.();});
 const controller=new AbortController();
 const old=speakInBrowser('old','en',controller.signal).catch(e=>e.name);
 controller.abort();
 const next=speakInBrowser('new','en');
 expect(synth.speak.mock.calls.map(([u])=>u.text)).toEqual(['old']);
 await vi.advanceTimersByTimeAsync(100);
 await expect(next).resolves.toBeUndefined();
 expect(await old).toBe('AbortError');
});

it('surfaces user-activation denial without retrying the engine',async()=>{
 vi.useFakeTimers();
 const synth=speechFixture();
 synth.speak.mockImplementation(u=>u.onerror?.({error:'not-allowed'}));
 const result=speakInBrowser('Petunia','en').catch(e=>e.name);
 await vi.advanceTimersByTimeAsync(3000);
 expect(await result).toBe('NotAllowedError');
 expect(synth.speak).toHaveBeenCalledTimes(1);
});

it('drops a superseded request while waiting for voice discovery',async()=>{
 vi.useFakeTimers();
 const voices=[{lang:'zh-CN'}], synth=speechFixture(voices);
 synth.speak.mockImplementation(u=>u.onend?.());
 const old=speakInBrowser('old','en').catch(e=>e.name);
 const next=speakInBrowser('nuevo','es').catch(e=>e);
 voices.push({lang:'en-US'},{lang:'es-MX'});
 synth.dispatchEvent(new Event('voiceschanged'));
 await vi.advanceTimersByTimeAsync(1000);
 expect(await old).toBe('AbortError');
 expect(await next).toBeUndefined();
 expect(synth.speak.mock.calls.map(([u])=>u.text)).toEqual(['nuevo']);
});

it('tries another matching installed voice if the preferred one fails before playback',async()=>{
 const voices=[{lang:'en-US',localService:true,default:true},{lang:'en-GB',localService:true}];
 const synth=speechFixture(voices);
 synth.speak.mockImplementation(u=>{if(u.voice===voices[1])u.onend?.();else u.onerror?.({error:'synthesis-failed'});});
 await expect(speakInBrowser('Petunia','en')).resolves.toBeUndefined();
 expect(synth.speak.mock.calls.map(([u])=>u.voice)).toEqual(voices);
});

it('waits briefly for a local voice if the only enumerated voice needs an unavailable network',async()=>{
 vi.useFakeTimers();
 const voices=[{lang:'en-US',localService:false}];
 const synth=speechFixture(voices);
 synth.speak.mockImplementation(u=>{if(u.voice===voices[1])u.onend?.();else u.onerror?.({error:'network'});});
 const result=speakInBrowser('Petunia','en').catch(e=>e);
 await vi.advanceTimersByTimeAsync(100);
 voices.push({lang:'en-US',localService:true});
 synth.dispatchEvent(new Event('voiceschanged'));
 await vi.advanceTimersByTimeAsync(30);
 expect(await result).toBeUndefined();
 expect(synth.speak.mock.calls.map(([u])=>u.voice)).toEqual(voices);
});

it('a broken cancel method cannot prevent startup timeouts from settling cleanly',async()=>{
 vi.useFakeTimers();
 const synth=speechFixture([{lang:'en-US'}]);
 synth.cancel.mockImplementation(()=>{throw new Error('engine disconnected');});
 const result=expect(speakInBrowser('Petunia','en')).rejects.toThrow('朗读未能启动');
 await vi.advanceTimersByTimeAsync(3500);
 await result;
});

it('recovers if the engine cancels a new utterance before it starts without a caller abort',async()=>{
 vi.useFakeTimers();
 const synth=speechFixture([{lang:'en-US'}]);
 synth.speak.mockImplementationOnce(u=>u.onerror?.({error:'canceled'})).mockImplementation(u=>u.onend?.());
 const result=speakInBrowser('Petunia','en').catch(e=>e);
 await vi.advanceTimersByTimeAsync(1200);
 expect(await result).toBeUndefined();
 expect(synth.speak).toHaveBeenCalledTimes(2);
});
