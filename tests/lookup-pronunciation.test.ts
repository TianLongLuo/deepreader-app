// @vitest-environment jsdom
import {createElement} from 'react';
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import WordLookupContent from '@/components/reader/word-lookup-content';
const silentPronunciation={automatic:false,notice:'',play:()=>{},setAutomatic:()=>{}};
import {useReaderStore} from '@/hooks/use-reader-store';

const inertAnswer=vi.hoisted(()=>({answer:null,draft:'',busy:false,error:'',start:vi.fn(),stop:vi.fn(),reset:vi.fn()}));
vi.mock('@/hooks/use-reading-answer-stream',()=>({useReadingAnswerStream:()=>inertAnswer}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('displays the IPA next to the headword and leaves repeat and automatic controls independent',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true,explanationLanguage:'Chinese'});
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({word:'casa',phonetic:'/ˈkasa/',meanings:[]})));
 const play=vi.fn(),setAutomatic=vi.fn();
 const props={userId:'ipa-test',documentId:'book',selection:{text:'casa',location:'loc'},entries:[],onSave:async()=>{},pronunciation:{play,setAutomatic,automatic:false,notice:''}};
 const view=render(createElement(WordLookupContent,props));
 expect(await screen.findByText('/ˈkasa/')).toBeTruthy();
 const automatic=screen.getByRole('switch',{name:'自动发音'});
 expect(automatic.getAttribute('aria-checked')).toBe('false');
 fireEvent.click(automatic);expect(setAutomatic).toHaveBeenCalledWith(true);expect(play).not.toHaveBeenCalled();
 view.rerender(createElement(WordLookupContent,{...props,pronunciation:{...props.pronunciation,automatic:true}}));
 expect(automatic.getAttribute('aria-checked')).toBe('true');
 fireEvent.click(screen.getByRole('button',{name:'朗读单词'}));expect(play).toHaveBeenCalledWith('casa','es',undefined);
});

it('does not show an earlier word’s IPA when another lookup response arrives late',async()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false,explanationLanguage:'English'});
 const replies=new Map<string,(res:Response)=>void>();
 vi.stubGlobal('fetch',vi.fn((url:string)=>new Promise<Response>(resolve=>{replies.set(new URL(url,'http://local.test').searchParams.get('word')!,resolve);} )));
 const props={pronunciation:silentPronunciation,userId:'race-ipa',documentId:'book',selection:{text:'hello',location:'one'},entries:[],onSave:async()=>{}};
 const view=render(createElement(WordLookupContent,props));
 view.rerender(createElement(WordLookupContent,{...props,selection:{text:'world',location:'two'}}));
 await act(async()=>replies.get('world')!(Response.json({word:'world',phonetic:'/wɜːld/',meanings:[]})));
 await act(async()=>replies.get('hello')!(Response.json({word:'hello',phonetic:'/həˈləʊ/',meanings:[]})));
 expect(screen.getByText('/wɜːld/')).toBeTruthy();expect(screen.queryByText('/həˈləʊ/')).toBeNull();
});

it('starts auto speech within the lookup handler and cancels it when a new word replaces it',async()=>{
 const {renderHook}=await import('@testing-library/react');
 const {useLookupPronunciation}=await import('@/components/reader/use-lookup-pronunciation');
 const spoken:Array<{text:string;lang:string;onend?:()=>void;onerror?:()=>void}>=[];
 class Utterance {lang='';constructor(public text:string){}}
 const cancel=vi.fn();
 vi.stubGlobal('SpeechSynthesisUtterance',Utterance);
 vi.stubGlobal('speechSynthesis',{getVoices:()=>[],cancel,speak:(word:typeof spoken[number])=>spoken.push(word)});
 const h=renderHook(({enabled})=>useLookupPronunciation(enabled),{initialProps:{enabled:false}});
 act(()=>h.result.current.onLookup('hello','en'));expect(spoken).toHaveLength(0);
 h.rerender({enabled:true});
 act(()=>{h.result.current.onLookup('casa','es');expect(spoken[0]).toMatchObject({text:'casa',lang:'es-ES'});});
 const done=spoken[0].onend;
 act(()=>{h.result.current.onLookup('hello','en');expect(spoken[1]).toMatchObject({text:'hello',lang:'en-US'});});
 expect(spoken[0].onend).toBeNull();
 await act(async()=>done?.());expect(h.result.current.notice).toBe('');
 cancel.mockClear();h.rerender({enabled:false});expect(cancel).toHaveBeenCalledTimes(1);
 act(()=>{void h.result.current.play('hello','en');});
 cancel.mockClear();h.unmount();expect(cancel).toHaveBeenCalledTimes(1);
});
