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

it('shows concise English word parts outside the dictionary, after the pronunciation, without another request',async()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:true});
 const fetcher=vi.fn(async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json({word:'bonuses',phonetic:'/ˈboʊnəsɪz/',meanings:[{partOfSpeech:'noun',definitions:[{definition:'奖金'}]}]})
  :failed(503));
 vi.stubGlobal('fetch',fetcher);
 render(view('Bonuses','Bonuses were paid.'));
 const ipa=await screen.findByLabelText(/^音标 /);
 await screen.findByRole('alert');
 const summary=screen.getByText(/^词典释义 · 中文/);
 fireEvent.click(summary);
 const hint=screen.getByText(/bonus.*复数|复数.*bonus/i).closest('p')!;
 expect(hint.lang).toBe('zh');
 expect(hint.closest('details')).toBeNull();
 expect(ipa.compareDocumentPosition(hint)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(hint.compareDocumentPosition(summary)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.getByRole('heading',{name:'Bonuses'}).lang).toBe('en');
 expect(screen.getByRole('button',{name:'朗读单词'})).toBeTruthy();
 expect(screen.getByRole('button',{name:'收藏单词'})).toBeTruthy();
 expect(fetcher).toHaveBeenCalledTimes(2); // Only the existing contextual and dictionary lookups.
 fireEvent.click(summary); // Restore the account's disclosure preference.
});

it('updates the inline note immediately for study mode, selected word and source language',()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false});
 // Unresolved lookups: local notes must not depend on either server response.
 vi.stubGlobal('fetch',()=>new Promise<Response>(()=>{}));
 const page=render(view('bonuses','Annual bonuses.'));
 const note=screen.getByText(/bonus.*plural|plural.*bonus/i).closest('p')!;
 expect(note.lang).toBe('en');
 act(()=>useReaderStore.setState({bilingualMode:true}));
 expect(screen.getByText(/bonus.*复数|复数.*bonus/i).closest('p')?.lang).toBe('zh');
 page.rerender(view('qzxv','qzxv'));
 const disclosure=screen.getByText(/^词典释义 · 中文/).closest('details')!;
 expect(disclosure.previousElementSibling?.contains(screen.getByRole('heading',{name:'qzxv'}))).toBe(true);
 expect(screen.queryByText(/复数/)).toBeNull();
 page.rerender(view('bonuses','Annual bonuses.'));
 expect(screen.getByText(/bonus.*复数|复数.*bonus/i)).toBeTruthy();
 act(()=>useReaderStore.setState({sourceLanguage:'es'}));
 expect(disclosure.previousElementSibling?.contains(screen.getByRole('heading',{name:'bonuses'}))).toBe(true);
 expect(screen.queryByText(/复数/)).toBeNull();
});

it('reads a supplemental word-part note from the existing dictionary response without reusing it on the next lookup',async()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:true});
 const entry={word:'crayonless',meanings:[{partOfSpeech:'adjective',definitions:[{definition:'没有蜡笔的'}]}],
  formation:{word:'crayonless',kind:'derivation',base:'crayon',type:'suffix',affix:'less'}};
 // The next word deliberately receives a mismatched dictionary record.
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')?Response.json(entry):failed(503));
 const page=render(view('Crayonless','A crayonless classroom.'));
 expect(await screen.findByText(/crayon.*-less/i)).toBeTruthy();
 page.rerender(view('qzxv','qzxv'));
 await screen.findByText('没有蜡笔的');
 expect(screen.queryByText(/crayon.*-less/i)).toBeNull();
});
