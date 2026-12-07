// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import ReadingTools from '@/components/reader/reading-tools';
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

it('puts the optional bonuses story at the very bottom without reserving headword space, independently of dictionary and AI',async()=>{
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
 expect(screen.queryByRole('group',{name:'构词'})).toBeNull(); // a story alone needs no headword row
 const story=screen.getByText('词源趣闻').closest('details')!;
 expect(story.lang).toBe('zh');expect(story.open).toBe(false);
 expect(ipa.compareDocumentPosition(summary)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.getByText('来源与模型').compareDocumentPosition(story)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(screen.getByText('词源趣闻'));expect(story.open).toBe(true);expect(story.textContent).toMatch(/奖金/);
 expect(screen.getByRole('heading',{name:'Bonuses'}).lang).toBe('en');
 expect(screen.getByRole('button',{name:'朗读单词'})).toBeTruthy();
 expect(screen.getByRole('button',{name:'收藏单词'})).toBeTruthy();
 expect(fetcher).toHaveBeenCalledTimes(2);
 fireEvent.click(summary);
});

it.each([['constructing','struct'],['spectacular','spect'],['incredible','cred']])(
 'lets the reader expand and close the %s root family immediately, with no other requests', (word,root)=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false});
 const fetcher=vi.fn(()=>new Promise<Response>(()=>{}));vi.stubGlobal('fetch',fetcher);
 render(view(word,'An example.'));
 const note=screen.getByRole('group',{name:'Word parts'});
 const chip=within(note).getByRole('button',{name:new RegExp(root,'i')});
 expect(chip.getAttribute('aria-expanded')).toBe('false');
 expect(within(note).queryByRole('list')).toBeNull();
 fireEvent.click(chip);
 const list=within(note).getByRole('list');
 expect(chip.getAttribute('aria-expanded')).toBe('true');
 expect(document.getElementById(chip.getAttribute('aria-controls')!)?.contains(list)).toBe(true);
 const words=within(list).getAllByRole('listitem');
 expect(words.length).toBeGreaterThanOrEqual(3);expect(words.length).toBeLessThanOrEqual(5);
 expect(words.every(item=>/\S+\s+\S+/.test(item.textContent!))).toBe(true);
 fireEvent.click(chip);
 expect(within(note).queryByRole('list')).toBeNull();
 expect(fetcher).toHaveBeenCalledTimes(2);
});

it('resets open roots on a new word or definition language, and stays silent outside English',()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false});
 vi.stubGlobal('fetch',()=>new Promise<Response>(()=>{}));
 const page=render(view('constructing','Constructing a house.'));
 const chip=(root:string)=>within(screen.getByRole('group',{name:/^(Word parts|构词)$/})).getByRole('button',{name:new RegExp(root,'i')});
 fireEvent.click(chip('struct'));
 page.rerender(view('spectacular','A spectacular sight.'));
 expect(chip('spect').getAttribute('aria-expanded')).toBe('false');
 fireEvent.click(chip('spect'));
 act(()=>useReaderStore.setState({bilingualMode:true}));
 expect(chip('spect').getAttribute('aria-expanded')).toBe('false');
 expect(screen.getByRole('group',{name:'构词'}).lang).toBe('zh');
 page.rerender(view('qzxv','qzxv'));
 expect(screen.queryByRole('group',{name:'构词'})).toBeNull();
 page.rerender(view('incredible','Incredible.'));
 expect(chip('cred')).toBeTruthy();
 act(()=>useReaderStore.setState({sourceLanguage:'es'}));
 expect(screen.queryByRole('group',{name:'构词'})).toBeNull();
});

const crayonEntry={word:'crayonless',sourceLanguage:'en',meanings:[{partOfSpeech:'adjective',definitions:[{definition:'没有蜡笔的'}]}],
 wordParts:{lemma:'crayonless',source:'morphynet',parts:[{kind:'base',text:'crayon'},{kind:'suffix',text:'-less',gloss:['没有','without']}]}};

it('shows free bases without making affixes clickable and ignores a mismatched or non-English dictionary guide',async()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:true});
 let otherLanguage=false;
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json({...crayonEntry,sourceLanguage:otherLanguage?'es':'en'}):failed(503));
 const page=render(view('Crayonless','A crayonless classroom.'));
 const note=await screen.findByRole('group',{name:'构词'});
 expect(note.textContent).toMatch(/crayon.*-less/);expect(note.textContent).toMatch(/没有/);
 expect(within(note).queryByRole('button')).toBeNull();
 page.rerender(view('qzxv','qzxv'));
 await screen.findByRole('alert');
 expect(screen.queryByRole('group',{name:'构词'})).toBeNull();
 otherLanguage=true;
 page.rerender(view('Crayonless','A crayonless classroom.'));
 await screen.findByRole('alert');
 expect(screen.queryByText('没有蜡笔的')).toBeNull();
 expect(screen.queryByRole('group',{name:'构词'})).toBeNull();
});

it('keeps a stand-alone word story closed and clears it when the selected word changes',async()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false});
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json({word:'inkwell',sourceLanguage:'en',meanings:[],wordParts:{lemma:'inkwell',source:'editorial',parts:[],story:['墨水趣闻','A little ink story.']}})
  :failed(503));
 const page=render(view('inkwell','An inkwell.'));
 const summary=await screen.findByText('Word story');
 expect(screen.queryByRole('group',{name:'Word parts'})).toBeNull();
 const detail=summary.closest('details')!;
 expect(detail.open).toBe(false);fireEvent.click(summary);expect(detail.open).toBe(true);
 expect(detail.textContent).toContain('A little ink story.');
 page.rerender(view('qzxv','qzxv'));
 expect(screen.queryByText('A little ink story.')).toBeNull();
 page.rerender(view('inkwell','An inkwell.'));
 expect((await screen.findByText('Word story')).closest('details')?.open).toBe(false);
});

it('keeps the etymology footer independent of the top root family and resets it when the selected language changes',()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:true});
 const fetcher=vi.fn(()=>new Promise<Response>(()=>{}));vi.stubGlobal('fetch',fetcher);
 render(view('devastation','A town saw devastation.'));
 const top=screen.getByRole('group',{name:'构词'}), story=screen.getByText('词源趣闻').closest('details')!;
 expect(top.contains(story)).toBe(false);
 expect(story.compareDocumentPosition(top)&Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
 expect(story.parentElement?.lastElementChild).toBe(story);expect(story.open).toBe(false);
 fireEvent.click(within(top).getByRole('button'));expect(story.open).toBe(false);
 expect(top.textContent).not.toMatch(/拉丁语 vastus/);
 fireEvent.click(screen.getByText('词源趣闻'));expect(story.open).toBe(true);
 expect(fetcher).toHaveBeenCalledTimes(2);
 act(()=>useReaderStore.setState({bilingualMode:false}));
 expect(screen.getByText('Word story').closest('details')?.open).toBe(false);
 expect(screen.queryByText('词源趣闻')).toBeNull();
});

it.each(['-s','-ed','-ing','-ly'])('omits a dictionary guide that only labels routine grammar (%s)',async(suffix)=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:true});
 const word='qzxv'+suffix.slice(1);
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json({word,sourceLanguage:'en',meanings:[],wordParts:{lemma:'qzxv',source:'wiktionary',parts:[
    {kind:'base',text:'qzxv'},{kind:'suffix',text:suffix,gloss:['语法','grammar']}]}})
  :failed(503));
 render(view(word,word));await screen.findByRole('alert');
 expect(screen.queryByRole('group',{name:'构词'})).toBeNull();
});

it('honors the matched server’s family order and shows up to five examples without extra calls',async()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false});
 let release!:()=>void;
 const wait=new Promise<void>(resolve=>{release=resolve;});
 const family=['instruct','structure','destruction','constructive','obstruct','instructor'].map(word=>({word,gloss:['短释义','short gloss']}));
 const fetcher=vi.fn(async(url:string)=>{
  if(!url.startsWith('/api/dictionary?'))return failed(503);
  await wait;return Response.json({word:'Constructing',sourceLanguage:'en',meanings:[],wordParts:{lemma:'construct',source:'editorial',
   parts:[{kind:'prefix',text:'con-'},{kind:'root',text:'struct',gloss:['建造','build'],family}]}});
 });
 vi.stubGlobal('fetch',fetcher);render(view('Constructing','Constructing a house.'));
 await act(async()=>{release();await wait;});
 const note=screen.getByRole('group',{name:'Word parts'});
 expect(within(note).queryByText('construct',{exact:true})).toBeNull(); // keep the lemma in details, not the compact line
 fireEvent.click(within(note).getByRole('button',{name:/struct/}));
 expect(within(note).getByText('construct',{exact:true})).toBeTruthy();
 expect(within(note).getAllByRole('listitem').map(item=>item.textContent?.split(' ')[0])).toEqual(family.slice(0,5).map(item=>item.word));
 expect(fetcher).toHaveBeenCalledTimes(2);
});

it.each([true,false])('asks for and renders a guide even without a definition (bilingual=%s)',async bilingual=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:bilingual});
 const fetcher=vi.fn(async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json({...crayonEntry,meanings:[],definitionMissing:true}):failed(503));
 const save=vi.fn().mockResolvedValue(undefined);
 vi.stubGlobal('fetch',fetcher);render(view('crayonless','A crayonless classroom.',save));
 expect((await screen.findByRole('group',{name:bilingual?'构词':'Word parts'})).textContent).toMatch(/crayon.*-less/);
 expect(within(screen.getByRole('region',{name:'词典释义'})).getByText(bilingual?'本站词库暂未收录该词的中文释义。':'本站词库暂未收录该词的英文释义。')).toBeTruthy();
 const dictionaryCalls=fetcher.mock.calls.filter(([url])=>url.startsWith('/api/dictionary?'));
 expect(dictionaryCalls).toHaveLength(1);
 expect(new URL(dictionaryCalls[0][0],'http://localhost').searchParams.get('includeWordPartsOnMiss')).toBe('1');
 expect(fetcher).toHaveBeenCalledTimes(2);
 fireEvent.click(screen.getByRole('button',{name:'收藏单词'}));
 await screen.findByText('已加入生词');
 const payload=JSON.parse(save.mock.calls[0][2]);
 expect(payload.dictionaryAvailable).toBe(false);expect(payload.meanings).toEqual([]);expect(payload.wordParts.lemma).toBe('crayonless');
});

it.each([['B','work-a'],['A','work-b']])('isolates family, in-flight save and context when ownership changes to %s/%s at the same headword',async(userId,workspaceId)=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false});
 const family=['instruct','structure','constructive'].map(word=>({word,gloss:['释义','meaning']}));
 const word='constructing',context='Constructing a bridge.';
 const deferred=()=>{let release!:()=>void;return {wait:new Promise<void>(resolve=>{release=resolve;}),release:()=>release()};};
 const firstSave=deferred(),secondLookup=deferred();let dictionaryCalls=0,contextCalls=0;
 vi.stubGlobal('fetch',async(url:string)=>{
  if(!url.startsWith('/api/dictionary?'))return answer(++contextCalls===1?'First account answer':'Second account answer');
  const second=++dictionaryCalls!==1;if(second)await secondLookup.wait;
  return Response.json({word,sourceLanguage:'en',meanings:[],wordParts:{lemma:'construct',source:'editorial',
   parts:[{kind:'root',text:'struct',gloss:['建造','build'],family:second?[...family].reverse():family}]}});
 });
 const owner=(user:string,workspace:string)=><WordLookupContent userId={user} workspaceId={workspace} documentId="book" entries={[]}
  selection={{text:word,contextText:context,location:'p1'}} pronunciation={pronunciation} onSave={()=>firstSave.wait}/>;
 const page=render(owner('A','work-a'));
 await screen.findByText('First account answer');
 const chip=()=>within(screen.getByRole('group',{name:'Word parts'})).getByRole('button',{name:/struct/i});
 fireEvent.click(chip());
 const first=()=>screen.getAllByRole('listitem')[0].textContent;
 expect(first()).toMatch(/^instruct /);
 fireEvent.click(screen.getByRole('button',{name:'收藏单词'}));
 page.rerender(owner(userId,workspaceId));
 expect(chip().getAttribute('aria-expanded')).toBe('false');expect(screen.queryByRole('list')).toBeNull();
 expect(screen.queryByText('First account answer')).toBeNull();
 // While the second request is pending, only the unpersonalized local guide is eligible.
 fireEvent.click(chip());expect(first()).not.toMatch(/^instruct /);fireEvent.click(chip());
 expect((screen.getByRole('button',{name:'收藏单词'}) as HTMLButtonElement).disabled).toBe(false);
 await act(async()=>{firstSave.release();await firstSave.wait;});
 expect(screen.queryByText('已加入生词')).toBeNull();
 await act(async()=>{secondLookup.release();await secondLookup.wait;});
 await screen.findByText('Second account answer');fireEvent.click(chip());
 expect(first()).toMatch(/^constructive /);
 expect(dictionaryCalls).toBe(2);expect(contextCalls).toBe(2);
});

it('labels the lemma only for definitions; speech, context and saving stay with the clicked word',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const play=vi.fn(),save=vi.fn().mockResolvedValue(undefined);
 const requests:{word:string|null;source:string}[]=[];
 const context='Lo tenemos.';
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(url.startsWith('/api/dictionary?')){
   const word=new URL(url,'http://localhost').searchParams.get('word');
   requests.push({source:'dictionary',word});
   return Response.json({word,definitionLemma:word==='tenemos'?'tener':undefined,sourceLanguage:'es',definitionLanguage:'zh',
    meanings:[{partOfSpeech:'verb',definitions:[{definition:'有；拥有'}]}]});
  }
  requests.push({source:'context',word:JSON.parse(String(init?.body)).targetWord});
  return answer('在这里是“我们有”的意思。');
 });
 const show=(word:string)=><WordLookupContent userId="fixture" documentId="book" selection={{text:word,location:'p1',contextText:context}}
  entries={[]} onSave={save} pronunciation={{notice:'',play}}/>;
 const page=render(show('tenemos'));
 await screen.findByText('有；拥有');await screen.findByText('在这里是“我们有”的意思。');
 const dictionary=screen.getByRole('region',{name:'词典释义'});
 expect(dictionary.firstElementChild?.textContent).toBe('有；拥有');
 expect(dictionary.lastElementChild?.textContent).toBe('原形：tener');
 expect(within(dictionary).getByText('tener').lang).toBe('es');
 expect(screen.getByRole('heading',{name:'tenemos'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'朗读单词'}));
 expect(play).toHaveBeenCalledWith('tenemos','es',undefined);
 fireEvent.click(screen.getByRole('button',{name:'收藏单词'}));await screen.findByText('已加入生词');
 expect(save.mock.calls[0][1]).toBe('tenemos');
 expect(JSON.parse(save.mock.calls[0][2])).toMatchObject({word:'tenemos',definitionLemma:'tener',context,dictionaryAvailable:true});
 expect(requests).toHaveLength(2);expect(requests.every(r=>r.word==='tenemos')).toBe(true);
 page.rerender(show('tener'));
 await screen.findByText('有；拥有');
 expect(dictionary.textContent).not.toContain('原形：');
});

it('shows what cualquier means before its form note, even when the contextual AI is offline',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const save=vi.fn().mockResolvedValue(undefined);
 const entry={word:'cualquier',definitionLemma:'cualquiera',sourceLanguage:'es',definitionLanguage:'zh',formNote:'cualquiera 的短尾形式',
  meanings:[{partOfSpeech:'pronoun',definitions:[{definition:'任何一个'}]}]};
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')?Response.json(entry):failed(503));
 render(view('cualquier','Puedes venir a cualquier hora.',save));
 await screen.findByText('任何一个');await screen.findByRole('alert');
 const block=screen.getByRole('region',{name:'词典释义'});
 expect(block.firstElementChild?.textContent).toBe('任何一个');
 expect(block.lastElementChild?.textContent).toBe('词形：cualquiera 的短尾形式');
 expect(within(block).getByText('cualquiera').lang).toBe('es');
 const disclosure=block.closest('details')!;
 expect(disclosure.textContent?.match(/pronoun/g)).toHaveLength(1);
 fireEvent.click(screen.getByRole('button',{name:'收藏单词'}));await screen.findByText('已加入生词');
 expect(JSON.parse(save.mock.calls[0][2])).toMatchObject(entry);
});

it('keeps the source of a form note distinct from the meaning in the reading tools',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const noteUrl='https://zh.wiktionary.org/wiki/cualquier#西班牙語';
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')?Response.json({
  word:'cualquier',definitionLemma:'cualquiera',formNote:'cualquiera 的短尾形式',sourceLanguage:'es',definitionLanguage:'zh',
  sourceUrl:'https://zh.wiktionary.org/wiki/cualquiera#西班牙語',formNoteSource:{sourceUrl:noteUrl,source:'词典'},
  meanings:[{partOfSpeech:'pronoun',definitions:[{definition:'任何一个'}]}]
 }):failed(503));
 const noop=()=>{};
 render(<ReadingTools documentId="test" initialTab="dictionary" selection={{text:'cualquier',location:'p1'}} open embedded entries={[]}
  onSave={async()=>{}} onDelete={async()=>{}} onRestoreSelection={noop} onJump={noop} onOpen={noop} onClose={noop} onQuote={noop}/>);
 fireEvent.click(screen.getByRole('button',{name:/^查词$/}));
 const summary=await screen.findByText('原始词典参考（中文）');
 fireEvent.click(summary);
 const meaning=screen.getByText('任何一个'),ref=screen.getByRole('link',{name:'词形来源'});
 expect(ref.getAttribute('href')).toBe(noteUrl);
 expect(meaning.compareDocumentPosition(ref)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('explains a definitive dictionary miss after checking the lemma; retry is for transient failures',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')?failed(404):answer('Context still works.'));
 render(view('qzxv','qzxv'));
 const block=screen.getByRole('region',{name:'词典释义'});
 await screen.findByText('Context still works.');
 expect(block.textContent).toContain('词库未找到这个词或其原形的释义。');
 expect(within(block).queryByRole('button',{name:'重试'})).toBeNull();
});
it('uses a Spanish guide without duplicating a lemma already printed with its definition',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const fetcher=vi.fn(async(url:string)=>url.startsWith('/api/dictionary?')?Response.json({
  word:'tenemos',sourceLanguage:'es',definitionLanguage:'zh',definitionLemma:'tener',
  meanings:[{partOfSpeech:'verb',definitions:[{definition:'有；拥有'}]}],
  wordParts:{source:'wiktionary',lemma:'tener',parts:[],formOf:{lemma:'tener',label:['原形','Base form']}},
 }):failed(503));
 vi.stubGlobal('fetch',fetcher);render(view('tenemos','Lo tenemos.'));
 await screen.findByText('有；拥有');expect(screen.getAllByText('tener')).toHaveLength(1);
 expect(screen.queryByRole('group',{name:'构词'})).toBeNull();
 expect(fetcher.mock.calls.some(([url])=>url.includes('language=es')&&url.includes('includeWordPartsOnMiss=1'))).toBe(true);
 expect(screen.getByText(/Wiktionary · 词形记录/).getAttribute('href')).toContain('#Spanish');
});

it('shows the relevant local meaning first and folds competing Spanish forms without waiting for AI',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const {lookupReaderDictionary}=await import('@/server/reading-assistant/dictionary');
 const pending=new Promise<Response>(()=>{});
 let dictionaryCalls=0,contextCalls=0;
 vi.stubGlobal('fetch',async(url:string)=>{
  if(!url.startsWith('/api/dictionary?')){contextCalls++;return pending;}
  dictionaryCalls++;
  expect(new URL(url,'http://localhost').searchParams.get('context')).toBeNull();
  return Response.json(await lookupReaderDictionary('meses',undefined,'es','zh'));
 });
 const page=render(view('meses','Llegó hace unos seis meses.'));
 const section=screen.getByRole('region',{name:'词典释义'});
 await within(section).findByText(/月，月份/);
 const other=within(section).getByText('其他可能原形（1）').closest('details')!;
 expect(other.open).toBe(false);
 expect(within(section).getByText('复数').closest('p')?.textContent).toContain('mes');
 expect(within(section).getByText(/月，月份/).closest('details')).not.toBe(other);
 fireEvent.click(within(section).getByText('其他可能原形（1）'));
 expect(other.open).toBe(true);
 expect(within(section).getByText(/拔，揪/)).toBeTruthy();

 // Same dictionary headword, new local context: re-rank cached candidates,
 // not a response cached for the old sentence.
 page.rerender(view('meses','No te meses la barba.'));
 const changed=within(section).getByText('其他可能原形（1）').closest('details')!;
 expect(changed.open).toBe(false);
 expect(within(section).getByText(/拔，揪/).closest('details')).not.toBe(changed);
 expect(within(section).getByText(/月，月份/).closest('details')).toBe(changed);
 expect(dictionaryCalls).toBe(1);expect(contextCalls).toBe(2);
});

it('shows all verified alternatives without implying a context choice when evidence is insufficient',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:false});
 const {lookupReaderDictionary}=await import('@/server/reading-assistant/dictionary');
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json(await lookupReaderDictionary('fui',undefined,'es','en')):failed(503));
 render(view('fui','Fui.'));
 const section=screen.getByRole('region',{name:'词典释义'});
 await within(section).findByText(/to go \(away/);
 expect(within(section).getByText(/to be \(essentially/)).toBeTruthy();
 expect(within(section).queryByText(/其他可能原形/)).toBeNull();
});

it('streams a compact Chinese gloss and context without exposing labels or the legacy tip',async()=>{
 useReaderStore.setState({sourceLanguage:'es',bilingualMode:true});
 const encoder=new TextEncoder();
 let controller!:ReadableStreamDefaultController<Uint8Array>;
 const wire=new ReadableStream<Uint8Array>({start(c){controller=c;}});
 const event=(payload:object)=>controller.enqueue(encoder.encode(JSON.stringify({requestId:'fixture',...payload})+'\n'));
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json({word:'meses',meanings:[]})
  :new Response(wire,{headers:{'Content-Type':'application/x-ndjson'}}));
 render(view('meses','Llegó hace unos meses.'));
 const section=screen.getByRole('region',{name:'语境解析'});
 const gloss='词义：月，月份（mes 的复数）';
 await act(async()=>{event({type:'start',cached:false});event({type:'delta',text:gloss+'\n语'});});
 const first=await within(section).findByText('月，月份',{exact:true});
 expect(first.tagName).toBe('STRONG');
 expect(first.classList.contains('font-semibold')).toBe(true);
 expect(first.parentElement?.textContent).toBe('月，月份（mes 的复数）');
 expect(first.textContent).not.toContain('mes');
 expect(section.textContent).not.toContain('词义：');
 expect(within(section).queryByText('语',{exact:true})).toBeNull();
 const rest='境：说明过去了几个月。\n点拨：hace dos meses 表示两个月前。';
 await act(async()=>{event({type:'delta',text:rest});event({type:'complete',value:{answer:gloss+'\n语'+rest}});controller.close();});
 const context=await within(section).findByText('说明过去了几个月。',{exact:true});
 expect(within(section).queryByText('hace dos meses 表示两个月前。',{exact:true})).toBeNull();
 expect(section.textContent).not.toMatch(/语境：|点拨：/);
 expect(section.classList.contains('text-[13px]/[1.6]')).toBe(true);
 expect(section.classList.contains('py-3')).toBe(false);
 expect(within(section).getByRole('heading').classList.contains('mb-2')).toBe(false);
 expect(first.closest('p')?.classList.contains('text-lg')).toBe(false);
 expect(context.closest('strong')).toBeNull();
 expect(context.parentElement?.className).toContain('[overflow-wrap:anywhere]');
});

it.each(['en','es'] as const)('keeps unlabeled bilingual %s responses readable without extra spacing',async sourceLanguage=>{
 useReaderStore.setState({sourceLanguage,bilingualMode:true});
 const context='旧版短释义。',reason='因为这里指经过的时间。';
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json({word:'qzxv',meanings:[]})
  :answer(`${context}\n\n${reason}`));
 render(view('qzxv','qzxv'));
 const section=screen.getByRole('region',{name:'语境解析'});
 await within(section).findByText(context,{exact:true});
 expect(within(section).getByText(reason,{exact:true})).toBeTruthy();
 expect(section.classList.contains('text-[13px]/[1.6]')).toBe(true);
 expect(section.querySelector('.space-y-2')).toBeNull();
});

it('preserves the formatted contextual layout for a monolingual lookup',async()=>{
 useReaderStore.setState({sourceLanguage:'en',bilingualMode:false,explanationLanguage:'English'});
 vi.stubGlobal('fetch',async(url:string)=>url.startsWith('/api/dictionary?')
  ?Response.json({word:'qzxv',meanings:[]})
  :answer('A **particular** meaning.'));
 render(view('qzxv','qzxv'));
 const section=screen.getByRole('region',{name:'语境解析'});
 expect((await within(section).findByText('particular')).tagName).toBe('STRONG');
 expect(section.classList.contains('py-3')).toBe(true);
 expect(within(section).getByRole('heading').classList.contains('mb-2')).toBe(true);
});
