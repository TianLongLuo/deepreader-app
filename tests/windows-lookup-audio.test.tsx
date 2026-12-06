// @vitest-environment jsdom
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {useLookupPronunciation} from '@/components/reader/use-lookup-pronunciation';
const speak=vi.hoisted(()=>vi.fn());
vi.mock('@/components/reader/language-tools',()=>({speakInBrowser:speak}));
class Media extends EventTarget{
 static items:Media[]=[];static denied=false;
 pause=vi.fn(); play=vi.fn(async()=>{if(Media.denied)throw new DOMException('requires click','NotAllowedError');});
 constructor(public src:string){super();Media.items.push(this);}
}
const cacheUrl=vi.fn(()=> 'blob:site/audio'),revoke=vi.fn();
const wav=()=>new Response(new Uint8Array(104),{headers:{'Content-Type':'audio/wav'}});
beforeEach(()=>{
 speak.mockReset().mockRejectedValue(new Error('No Windows voice'));
 vi.stubGlobal('Audio',Media);Media.items=[];Media.denied=false;
 Object.defineProperty(URL,'createObjectURL',{configurable:true,value:cacheUrl});Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:revoke});
});
afterEach(()=>{cleanup();vi.clearAllMocks();vi.unstubAllGlobals();});
it('recovers Petunia without a Windows voice, sending only the selected word to our own endpoint',async()=>{
 const fetcher=vi.fn<typeof fetch>().mockImplementation(async()=>wav());vi.stubGlobal('fetch',fetcher);const h=renderHook(()=>useLookupPronunciation(false));
 act(()=>{void h.result.current.play('Petunia','en');});await waitFor(()=>expect(Media.items).toHaveLength(1));
 expect(fetcher.mock.calls[0][0]).toBe('/api/pronunciation');expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({word:'Petunia',sourceLanguage:'en'});expect(Media.items[0].play).toHaveBeenCalledOnce();
 await act(async()=>Media.items[0].dispatchEvent(new Event('ended')));expect(h.result.current.notice).toBe('');expect(revoke).toHaveBeenCalledWith('blob:site/audio');
});
it('reuses prepared Spanish audio inside the next click when browser autoplay was denied',async()=>{
 const fetcher=vi.fn(async()=>wav());vi.stubGlobal('fetch',fetcher);const h=renderHook(()=>useLookupPronunciation(true));
 Media.denied=true;act(()=>{h.result.current.onLookup('corazón','es');});await waitFor(()=>expect(h.result.current.notice).toContain('点喇叭'));
 Media.denied=false;act(()=>{void h.result.current.play('corazón','es');expect(Media.items.at(-1)?.play).toHaveBeenCalledOnce();});
 expect(fetcher).toHaveBeenCalledTimes(1);expect(speak).toHaveBeenCalledTimes(1);
 await act(async()=>Media.items.at(-1)?.dispatchEvent(new Event('ended')));expect(h.result.current.notice).toBe('');
});
it('does not play a late response for the old word after a newer lookup or close',async()=>{
 let resolve!:(r:Response)=>void;const fetcher=vi.fn().mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValue(wav());vi.stubGlobal('fetch',fetcher);
 const h=renderHook(()=>useLookupPronunciation(true));act(()=>h.result.current.onLookup('Petunia','en'));await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));
 act(()=>h.result.current.onLookup('casa','es'));await waitFor(()=>expect(Media.items).toHaveLength(1));
 expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);await act(async()=>resolve(wav()));expect(Media.items).toHaveLength(1);
 act(()=>h.result.current.stop());expect(Media.items[0].pause).toHaveBeenCalled();expect(revoke).toHaveBeenCalledOnce();
});
it('uses site audio when dictionary playback starts but later fails to decode, without double reading',async()=>{
 const fetcher=vi.fn(async()=>wav());vi.stubGlobal('fetch',fetcher);const h=renderHook(()=>useLookupPronunciation(false));
 act(()=>{void h.result.current.play('Petunia','en','/recording.mp3');});expect(Media.items[0].src).toBe('/recording.mp3');
 await act(async()=>Media.items[0].dispatchEvent(new Event('error')));await waitFor(()=>expect(Media.items.length).toBe(2));
 expect(fetcher).toHaveBeenCalledTimes(1);
});
it('does not call the server when native speech works, or on lookup with the preference off',async()=>{
 const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);speak.mockResolvedValue(undefined);
 const h=renderHook(()=>useLookupPronunciation(false));act(()=>h.result.current.onLookup('notread','en'));expect(speak).not.toHaveBeenCalled();
 await act(async()=>{await h.result.current.play('Petunia','en');});expect(fetcher).not.toHaveBeenCalled();
});
