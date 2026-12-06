'use client';
import {useEffect,useMemo,useState,useRef} from 'react';
import {wordSpans} from '@/components/study/word-display';
import {resolveWordParts} from '@/lib/word-parts/resolve';
import WordPartsNote from './word-parts-note';
import DictionaryDisclosure from './dictionary-disclosure';
import {Star,Volume2} from 'lucide-react';
import {useReaderStore} from '@/hooks/use-reader-store';
import {readingRequest} from './reading-tools';
import {dictionaryLookupFailure,savedLookupPayload,type DictionaryFailure} from './lookup-session';
import {useReadingAnswerStream} from '@/hooks/use-reading-answer-stream';
import type {LookupPronunciation} from './use-lookup-pronunciation';
import {FormattedText} from '@/components/ui/formatted-text';
import type {ReadingSelection,ReadingEntry,Dictionary} from '@/types/reading-tools';
const normalizeHeadword=(word:string)=>word.normalize('NFC').toLowerCase().replaceAll('’',"'");

export default function WordLookupContent({userId,workspaceId,documentId,selection,entries,onSave,pronunciation}:{userId:string;workspaceId?:string|null;documentId:string;selection:ReadingSelection|null;entries:ReadingEntry[];pronunciation:Pick<LookupPronunciation,'notice'|'play'>;onSave:(kind:string,text:string,note?:string,location?:string)=>Promise<void>}){
 const {sourceLanguage,explanationLanguage,bilingualMode,readingLevel}=useReaderStore();
 const [response,setResponse]=useState<{key:string;value:Dictionary}|null>(null);
 const contextual=useReadingAnswerStream(),additional=useReadingAnswerStream();
 const {answer,draft,busy:contextBusy,error:contextError,start:startContext,stop:stopContext}=contextual;
 const {answer:extraAnswer,draft:extraDraft,busy:extraBusy,error:extraError,start:startExtra,stop:stopExtra,reset:resetExtra}=additional;
 const [failure,setFailure]=useState<DictionaryFailure|null>(null),[pending,setPending]=useState({dictionary:true});
 const generation=useRef(0);

 const [contextRetry,setContextRetry]=useState(0),[dictionaryRetry,setDictionaryRetry]=useState(0);
 const [saving,setSaving]=useState(false),[notice,setNotice]=useState('');
 const word=selection?.text.trim()||'',context=selection?.contextText||word;
 const definitionLanguage=bilingualMode?'zh':'en';
 const headword=normalizeHeadword(word);
 const lookupKey=JSON.stringify([workspaceId,userId,headword,sourceLanguage,definitionLanguage]);
 // Effects reset after render: scope the response now, before it can supply
 // pronunciation, a guide or a save payload for a different selection.
 const dictionary=response?.key===lookupKey?response.value:null;
 const guide=sourceLanguage==='en'&&dictionary?.sourceLanguage==='en'&&dictionary.wordParts
  ?dictionary.wordParts:resolveWordParts(word,sourceLanguage);
 const excerpt=useMemo(()=>wordSpans(context,word).map((part,i)=>part.highlight
  ?<mark key={i} className="rounded bg-primary/15 text-inherit">{part.text}</mark>:part.text),[context,word]);
 const saved=entries.some(e=>e.kind==='word'&&e.text===word&&e.location===selection?.location);
 const location=selection?.location,previousText=selection?.previousText,nextText=selection?.nextText;
 useEffect(()=>{
  generation.current++;setSaving(false);setNotice('');resetExtra();
  return stopExtra;
 },[workspaceId,userId,word,context,location,sourceLanguage,explanationLanguage,bilingualMode,readingLevel,documentId,resetExtra,stopExtra]);
 useEffect(()=>{
  if(word)void startContext({documentId,mode:'word',targetWord:word,text:context.slice(0,24000),previousText:previousText?.slice(0,6000),nextText:nextText?.slice(0,6000),level:readingLevel,language:explanationLanguage,definitionMode:bilingualMode?'bilingual':'monolingual',sourceLanguage});
  return stopContext;
 },[workspaceId,userId,word,context,previousText,nextText,location,sourceLanguage,explanationLanguage,bilingualMode,readingLevel,documentId,contextRetry,startContext,stopContext]);
 useEffect(()=>{
  const c=new AbortController();setResponse(null);setFailure(null);setPending({dictionary:Boolean(word)});
  if(word)void readingRequest('/api/dictionary?word='+encodeURIComponent(word.normalize('NFC'))+'&language='+sourceLanguage+'&definitionLanguage='+definitionLanguage+(sourceLanguage==='en'?'&includeWordPartsOnMiss=1':''),{signal:c.signal})
   .then((data:Dictionary)=>{
    if(c.signal.aborted)return;
    if(typeof data.word!=='string'||normalizeHeadword(data.word)!==headword||(data.sourceLanguage&&data.sourceLanguage!==sourceLanguage)||
     (data.definitionLanguage&&data.definitionLanguage!==definitionLanguage)){
     setFailure({message:'本站词库返回的词条不匹配，请重试。',retryable:true});return;
    }
    setResponse({key:lookupKey,value:data});
   })
   .catch(error=>{if(!c.signal.aborted)setFailure(dictionaryLookupFailure(error));})
   .finally(()=>{if(!c.signal.aborted)setPending({dictionary:false});});
  return()=>c.abort();
 },[word,sourceLanguage,bilingualMode,dictionaryRetry,lookupKey,headword,definitionLanguage]);
 async function expand(topic:string){
  await startExtra({documentId,mode:'ask',targetWord:word,text:context.slice(0,24000),question:topic+': '+word,sourceLanguage,language:explanationLanguage,definitionMode:bilingualMode?'bilingual':'monolingual',level:readingLevel});
 }
 async function save(){const id=generation.current;setSaving(true);try{await onSave('word',word,JSON.stringify(savedLookupPayload({word,context,sourceLanguage},contextual,dictionary??undefined)),selection?.location);if(id===generation.current)setNotice('已加入生词');}catch{if(id===generation.current)setNotice('收藏失败，请重试。');}finally{if(id===generation.current)setSaving(false);}}
 if(!word)return <p className="p-5 text-sm text-muted-foreground">点击正文中的单词，查看语境释义。</p>;
 return <div className="h-full overflow-y-auto overscroll-contain p-4 pb-8">
  <div className="flex items-start justify-between gap-2">
   <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1">
    <h2 lang={sourceLanguage} className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{word}</h2>
    {dictionary?.phonetic&&<span aria-label={`音标 ${dictionary.phonetic}`} className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{dictionary.phonetic}</span>}
   </div>
   <div className="flex shrink-0">
    <button type="button" aria-label="朗读单词" title="朗读单词" onClick={()=>pronunciation.play(word,sourceLanguage,dictionary?.audioUrl)} className="grid size-11 place-items-center rounded-lg text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><Volume2 aria-hidden="true" size={18}/></button>
    <button type="button" aria-label={saved?'已收藏':'收藏单词'} aria-pressed={saved} disabled={saved||saving} onClick={()=>void save()} className="grid size-11 place-items-center rounded-lg text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><Star aria-hidden="true" size={19} fill={saved?'currentColor':'none'}/></button>
   </div>
  </div>
  {guide&&<WordPartsNote key={lookupKey} guide={guide} word={headword} language={definitionLanguage}/>}
  {pronunciation.notice&&<p role="status" className="mb-2 text-xs text-muted-foreground">{pronunciation.notice}</p>}
  {notice&&<p role="status" className="mb-3 text-xs text-muted-foreground">{notice}</p>}
  <DictionaryDisclosure key={userId} userId={userId} summary={<>词典释义 · {bilingualMode?'中文':'英文'}{dictionary?.meanings[0]?.partOfSpeech?` · ${dictionary.meanings[0].partOfSpeech}`:''}</>}>
   <section aria-label="词典释义" className="py-2">
    {pending.dictionary?<p role="status">正在查词…</p>
     :failure?<p className="text-muted-foreground">{failure.message}{failure.retryable&&<button className="ml-2 text-primary" onClick={()=>setDictionaryRetry(n=>n+1)}>重试</button>}</p>
     :dictionary?.definitionMissing?<p className="text-muted-foreground">本站词库暂未收录该词的{bilingualMode?'中文':'英文'}释义。</p>
     :dictionary&&<>
      {dictionary.definitionLemma&&<p className="mb-1 text-sm text-muted-foreground">原形：<span lang={sourceLanguage} className="font-medium text-foreground [overflow-wrap:anywhere]">{dictionary.definitionLemma}</span></p>}
      {dictionary.meanings.map((m,i)=><div key={i} className="mb-3"><span className="italic text-muted-foreground">{m.partOfSpeech}</span>{m.definitions.map((d,j)=><p key={j} className="mt-1 leading-6">{d.definition}</p>)}</div>)}
     </>}
   </section>
  </DictionaryDisclosure>
  <section aria-label="语境解析" className="mt-3 border-t border-border py-3"><h3 className="mb-2 text-xs font-medium text-muted-foreground">在这句话中</h3>{(answer?.answer||draft)&&<FormattedText text={answer?.answer||draft}/>} {contextBusy&&<p role="status" className="text-xs text-muted-foreground">正在结合上下文理解…</p>}{contextError&&<div role="alert" className="mt-2 text-sm">{contextError}<a className="ml-1 text-primary" href="/settings/ai">查看设置</a><button className="ml-2 text-primary" onClick={()=>setContextRetry(n=>n+1)}>重试</button></div>}</section>
  <details className="mt-3 text-sm"><summary className="cursor-pointer text-muted-foreground">查看原文</summary><blockquote className="mt-2 border-l-2 border-primary/30 pl-3 leading-6 text-muted-foreground [overflow-wrap:anywhere]">{excerpt}</blockquote></details>
  <details className="mt-4 border-t border-border pt-3"><summary className="cursor-pointer text-xs text-muted-foreground">进一步理解</summary><div className="my-3 flex flex-wrap gap-2">{['例句','常见搭配','词根与词源','近义词辨析'].map(topic=><button key={topic} className="native-action" disabled={extraBusy} onClick={()=>void expand(topic)}>{sourceLanguage==='en'&&topic==='词根与词源'?'向 AI 问词源':topic}</button>)}</div>{(extraAnswer?.answer||extraDraft)&&<FormattedText text={extraAnswer?.answer||extraDraft}/>} {extraBusy&&<p role="status" className="text-xs text-muted-foreground">正在解析…</p>}{extraError&&<p role="alert" className="text-xs text-muted-foreground">{extraError}</p>}</details>
  {dictionary?.sourceUrl&&<p className="mt-4 text-xs text-muted-foreground"><a href={dictionary.sourceUrl} target="_blank" rel="noreferrer" className="hover:underline">{dictionary.source||'词典来源'}</a>{dictionary.licenseUrl&&<> · <a href={dictionary.licenseUrl} target="_blank" rel="noreferrer" className="hover:underline">许可</a></>}</p>}
  <details className="mt-4 text-xs text-muted-foreground"><summary className="cursor-pointer">来源与模型</summary><p className="mt-2">{dictionary?.attribution||dictionary?.source||'词典服务'} · {answer?.provider} {answer?.model}</p>{guide&&<p className="mt-1">构词来源：{guide.source==='wiktionary'?<a className="underline" href={'https://en.wiktionary.org/wiki/'+encodeURIComponent(headword)+'#English'} target="_blank" rel="noreferrer">Wiktionary · 词形记录</a>:guide.source==='morphynet'?'MorphyNet':'本站编写'} · <a className="underline" href="/dictionaries/word-parts-NOTICE.txt" target="_blank" rel="noreferrer">数据与许可</a></p>}{dictionary?.phoneticSource&&<p className="mt-1">音标：<a href={dictionary.phoneticSource.sourceUrl} target="_blank" rel="noreferrer" className="underline">{dictionary.phoneticSource.source}</a> · <a href={dictionary.phoneticSource.licenseUrl} target="_blank" rel="noreferrer" className="underline">许可</a></p>}</details>
 </div>;
}
