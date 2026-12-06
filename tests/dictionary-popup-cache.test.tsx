// @vitest-environment jsdom
import {Profiler} from 'react';
import {act,cleanup,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {DictionaryLookupCache,identifyDictionaryLookup} from '@/components/reader/dictionary-lookup-cache';
import WordLookupContent from '@/components/reader/word-lookup-content';
import {useReaderStore} from '@/hooks/use-reader-store';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const props={documentId:'book',entries:[],pronunciation:{notice:'',play:()=>{}},onSave:async()=>{}};
const popup=(word:string,userId='reader',workspaceId='workspace',dictionaryCache?:DictionaryLookupCache)=><WordLookupContent {...props} dictionaryCache={dictionaryCache}
 userId={userId} workspaceId={workspaceId} selection={{text:word,contextText:'A sentence.',location:'p1'}}/>;
const lexical=(word:string,sourceLanguage:'en'|'es',definitionLanguage:'en'|'zh',id:string)=>({
 word,sourceLanguage,definitionLanguage,phonetic:'/'+id+'/',meanings:[{partOfSpeech:'noun',definitions:[{definition:id}]}],
});
const waiting=()=>new Promise<Response>(()=>{});

it('opens an exact dictionary revisit with its IPA and definition in the first commit and no extra request',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:false});
 const requested:string[]=[];
 vi.stubGlobal('fetch',async(url:string)=>{
  if(!url.startsWith('/api/dictionary?'))return waiting();
  const word=new URL(url,'http://localhost').searchParams.get('word')!;
  requested.push(word);
  return Response.json(lexical(word,'es','en',word+' meaning'));
 });
 const commits:string[]=[];
 const target=(word:string)=><Profiler id="popup" onRender={()=>commits.push(document.body.textContent??'')}>{popup(word)}</Profiler>;
 const page=render(target('niño'));
 await screen.findByText('niño meaning');
 page.rerender(target('niña'));
 await screen.findByText('niña meaning');
 commits.length=0;
 page.rerender(target('NiN\u0303o'));
 expect(commits[0]).toContain('niño meaning');expect(commits[0]).toContain('/niño meaning/');
 expect(commits[0]).not.toContain('niña meaning');expect(commits[0]).not.toContain('正在查词');
 expect(requested).toEqual(['niño','niña']);
});

it('makes one cold request and zero dictionary requests over ten reopenings within the same reader',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const cache=new DictionaryLookupCache();
 let requests=0;
 vi.stubGlobal('fetch',async(url:string)=>{
  if(!url.startsWith('/api/dictionary?'))return waiting();
  requests++;
  return Response.json({...lexical('tenemos','es','zh','拥有'),phonetic:'/teˈnemos/',definitionLemma:'tener'});
 });
 const commits:string[]=[];
 const open=()=>render(<Profiler id="popup" onRender={()=>commits.push(document.body.textContent??'')}>
  {popup('Tenemos','reader','workspace',cache)}</Profiler>);
 const page=open();await screen.findByText('拥有');expect(requests).toBe(1);page.unmount();
 for(let i=0;i<10;i++){
  commits.length=0;
  const warm=open();
  expect(commits[0]).toContain('/teˈnemos/');expect(commits[0]).toContain('拥有');expect(commits[0]).toContain('tener');
  expect(screen.getByRole('heading',{name:'Tenemos'})).toBeTruthy();
  expect(commits[0]).not.toContain('正在查词');warm.unmount();
 }
 expect(requests).toBe(1);
});

it('never reuses a transient error, miss, guide-only response, incomplete identity or wrong entry after reopening',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const cache=new DictionaryLookupCache();
 const entry=lexical('banco','es','zh','座椅');
 const responses=[
  Response.json({error:'Temporarily unavailable'},{status:503}),
  Response.json({error:'Not found'},{status:404}),
  Response.json({...entry,meanings:[],definitionMissing:true}),
  Response.json({...entry,definitionLanguage:undefined}),
  Response.json({...entry,sourceLanguage:'en'}),
  Response.json({...entry,word:'bancos'}),
  Response.json(entry),
 ];
 let requests=0;
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')?responses[requests++]:waiting());
 const open=()=>render(popup('banco','reader','workspace',cache));
 for(const expected of ['本站词库暂不可用，请重试。','词库未找到这个词或其原形的释义。','本站词库暂未收录该词的中文释义。',
  '座椅','本站词库返回的词条不匹配，请重试。','本站词库返回的词条不匹配，请重试。','座椅']){
  const page=open();expect(screen.queryByText('座椅')).toBeNull();
  await screen.findByText(expected);page.unmount();
 }
 expect(requests).toBe(7);
 open();expect(screen.getByText('座椅')).toBeTruthy();expect(requests).toBe(7);
});

it('never admits an aborted response to the shared reader cache',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const cache=new DictionaryLookupCache();
 let finish!:(response:Response)=>void;
 const stalled=new Promise<Response>(resolve=>{finish=resolve;});
 let requests=0;
 vi.stubGlobal('fetch',async(url:string)=>!url.startsWith('/api/dictionary?')?waiting():++requests===1?stalled:
  Response.json(lexical('sal','es','zh','新释义')));
 const open=()=>render(popup('sal','reader','workspace',cache));
 const page=open();page.unmount();
 await act(async()=>{finish(Response.json(lexical('sal','es','zh','过期释义')));await stalled;});
 open();expect(screen.queryByText('过期释义')).toBeNull();await screen.findByText('新释义');
 expect(requests).toBe(2);
});

it('isolates spelling, accents, source and definition language, user and workspace; bounds and expires successes',()=>{
 const cache=new DictionaryLookupCache(2,100);
 const dictionary=lexical('té','es','en','tea');
 const scope={word:'té',sourceLanguage:'es',definitionLanguage:'en',userId:'u1',workspaceId:'w1'} as const;
 const lookup=(change:Partial<Parameters<typeof identifyDictionaryLookup>[0]>={})=>identifyDictionaryLookup({...scope,...change});
 vi.useFakeTimers();
 try{
  const key=lookup();
  expect(cache.acceptResponse(key,dictionary)).toBe(true);
  expect(cache.peek(lookup({word:'TE\u0301'}))).toEqual(dictionary);
  for(const changed of [{word:'te'},{word:'tés'},{sourceLanguage:'en'},{definitionLanguage:'zh'},{userId:'u2'},{workspaceId:'w2'}] as const){
   expect(cache.peek(lookup(changed))).toBeUndefined();
  }
  for(const word of ['sal','casa'])cache.acceptResponse(lookup({word}),lexical(word,'es','en',word));
  expect(cache.peek(key)).toBeUndefined();
  vi.advanceTimersByTime(99);expect(cache.peek(lookup({word:'sal'}))?.word).toBe('sal');
  vi.advanceTimersByTime(1);expect(cache.peek(lookup({word:'sal'}))).toBeUndefined();
 }finally{vi.useRealTimers();}
});
