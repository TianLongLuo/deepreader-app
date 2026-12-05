// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import WordLookupContent from '@/components/reader/word-lookup-content';
import {useReaderStore} from '@/hooks/use-reader-store';
import {lookupDictionary} from '@/server/reading-assistant/dictionary';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const pronunciation={notice:'',play:()=>{}};
const view=(word:string,context:string,onSave=vi.fn().mockResolvedValue(undefined))=>
 <WordLookupContent userId="fixture" documentId="book" selection={{text:word,location:'p1',contextText:context}} entries={[]} pronunciation={pronunciation} onSave={onSave}/>;
const failed=(status:number)=>Response.json({error:'Fixture unavailable'},{status});
const answer=(text:string)=>new Response(
 [{type:'start',requestId:'fixture',cached:false},{type:'complete',requestId:'fixture',value:{answer:text}}].map(x=>JSON.stringify(x)+'\n').join(''),
 {headers:{'Content-Type':'application/x-ndjson'}});
const local=async(url:string)=>{
 const args=new URL(url,'http://localhost').searchParams;
 return Response.json(await lookupDictionary(args.get('word')!,undefined,args.get('language') as 'en'|'es',args.get('definitionLanguage') as 'zh'|'en'));
};

it.each([['en','occasion','An occasion.',false],['en','occasion','An occasion.',true],['es','niño','El niño lee.',false],['es','niño','El niño lee.',true]] as const)(
 '%s lookup of %s (%s): dictionary and save work with AI offline when bilingual=%s',
 async(lang,word,context,bilingual)=>{
  useReaderStore.setState({sourceLanguage:lang,bilingualMode:bilingual});
  vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')?local(url):failed(503));
  const save=vi.fn().mockResolvedValue(undefined);render(view(word,context,save));
  const dictionary=screen.getByRole('region',{name:'词典释义'});
  const ipa=await screen.findByLabelText(/^音标 /);expect(ipa.textContent?.trim()).toBeTruthy();
  expect(dictionary.textContent).toMatch(bilingual?/[\u3400-\u9fff]/:/[A-Za-z]{3,}/);
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'收藏单词'}));
  await screen.findByText('已加入生词');
  const saved=JSON.parse(save.mock.calls[0][2]);
  expect(saved).toMatchObject({word,sourceLanguage:lang,definitionLanguage:bilingual?'zh':'en',context,dictionaryAvailable:true});
  expect(saved.meanings[0].definitions[0].definition).toBeTruthy();expect(saved.aiExplanation).toBeUndefined();
 });

it('retrying a missing dictionary entry keeps the successful contextual meaning, even if AI goes offline',async()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false});
 let dictionaryCalls=0,aiCalls=0;
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?++dictionaryCalls===1?failed(503):local(url)
  :++aiCalls===1?answer('A particular event.'):failed(503));
 render(view('occasion','An occasion.'));
 await screen.findByText('A particular event.');
 fireEvent.click(within(screen.getByRole('region',{name:'词典释义'})).getByRole('button',{name:'重试'}));
 await screen.findByLabelText(/^音标 /);
 expect(screen.queryByText('A particular event.')).toBeTruthy();
 expect(aiCalls).toBe(1);
});

it('retrying the AI result keeps a usable dictionary even if the dictionary goes offline',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 let dictionaryCalls=0,aiCalls=0;
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?++dictionaryCalls===1?local(url):failed(503)
  :++aiCalls===1?failed(503):answer('A child.'));
 render(view('niño','El niño lee.'));
 await screen.findByLabelText(/^音标 /);
 fireEvent.click(within(await screen.findByRole('alert')).getByRole('button',{name:'重试'}));
 await screen.findByText('A child.');
 expect(screen.queryByLabelText(/^音标 /)).toBeTruthy();
 expect(dictionaryCalls).toBe(1);
});

it('does not publish old definitions or explanations when either response arrives after a new word',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:false});
 let release!:()=>void;
 const wait=new Promise<void>(resolve=>{release=resolve;});
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  const dictionary=url.startsWith('/api/dictionary?');
  const word=dictionary?new URL(url,'http://localhost').searchParams.get('word'):JSON.parse(String(init?.body)).targetWord;
  if(word==='casa')await wait;
  return dictionary?Response.json({word,meanings:[{partOfSpeech:'noun',definitions:[{definition:'Dictionary '+word}]}]}):answer('Context '+word);
 });
 const page=render(view('casa','Mi casa.'));
 page.rerender(view('niño','El niño.'));
 await screen.findByText('Dictionary niño');await screen.findByText('Context niño');
 await act(async()=>{release();await wait;});
 expect(screen.queryByText('Dictionary casa')).toBeNull();expect(screen.queryByText('Context casa')).toBeNull();
 expect(screen.getByText('Dictionary niño')).toBeTruthy();expect(screen.getByText('Context niño')).toBeTruthy();
});

it.each([
 ['he','The letter said he agreed.','The letter said ','he'],
 ['niña','Las niñas saludan a la nin\u0303a.','Las niñas saludan a la ','nin\u0303a'],
])('highlights whole %s in the original excerpt, not part of an earlier word',async(word,context,before,original)=>{
 useReaderStore.setState({sourceLanguage:word==='he'?'en':'es',bilingualMode:false});
 vi.stubGlobal('fetch',async()=>failed(503));
 const {container}=render(view(word,context));
 await screen.findByRole('alert');
 const highlight=container.querySelector('blockquote mark');
 expect(highlight?.previousSibling?.textContent).toBe(before);
 expect(highlight?.textContent).toBe(original);
 expect(highlight?.parentElement?.textContent).toBe(context);
});
