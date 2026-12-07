'use client';
import {useEffect,useMemo,useState,type MouseEvent} from 'react';
import {isBilingualChineseWordLookup,prepareReaderWordRequest} from '@/lib/compact-lookup-request';
import {wordSpans} from '@/components/study/word-display';
import {resolveWordParts} from '@/lib/word-parts/resolve';
import {hasSemanticCue} from '@/lib/word-parts/display';
import type {WordPartsGuide} from '@/lib/word-parts/types';
import WordPartsNote from './word-parts-note';
import ContextualWordExplanation from './contextual-word-explanation';
import DictionaryDisclosure from './dictionary-disclosure';
import DictionaryFormNote from './dictionary-form-note';
import DictionaryMeanings from './dictionary-meanings';
import {Star,Volume2} from 'lucide-react';
import {useReaderStore} from '@/hooks/use-reader-store';
import {usePopupDictionary} from './use-popup-dictionary';
import type {DictionaryLookupCache} from './dictionary-lookup-cache';
import {savedLookupPayload} from './lookup-session';
import {useReadingAnswerStream} from '@/hooks/use-reading-answer-stream';
import type {ReadingRequest} from '@/server/reading-assistant/service';
import type {LookupPronunciation} from './use-lookup-pronunciation';
import {FormattedText} from '@/components/ui/formatted-text';
import type {ReadingSelection,ReadingEntry} from '@/types/reading-tools';

function PartsSource({source,word,lang}:{source:WordPartsGuide['source'];word:string;lang:'en'|'es'}){
 const url=source==='wiktionary'?'https://en.wiktionary.org/wiki/'+encodeURIComponent(word)+(lang==='es'?'#Spanish':'#English')
  :source==='zhwiktionary'?'https://zh.wiktionary.org/wiki/'+encodeURIComponent(word)+'#西班牙語'
  :source==='ecdict'?'https://github.com/skywind3000/ECDICT':null;
 return url?<a className="underline" href={url} target="_blank" rel="noreferrer">{source==='ecdict'?'ECDICT':source==='zhwiktionary'?'中文 Wiktionary · 词形记录':'Wiktionary · 词形记录'}</a>
  :source==='morphynet'?'MorphyNet':'本站编写';
}

export default function WordLookupContent({dictionaryCache,userId,workspaceId,documentId,aiEpoch,selection,entries,onSave,pronunciation}:{dictionaryCache?:DictionaryLookupCache;userId:string;workspaceId?:string|null;documentId:string;aiEpoch?:string;selection:ReadingSelection|null;entries:ReadingEntry[];pronunciation:Pick<LookupPronunciation,'notice'|'play'>;onSave:(kind:string,text:string,note?:string,location?:string)=>Promise<void>}){
 const {sourceLanguage,explanationLanguage,bilingualMode,readingLevel}=useReaderStore();
 const [contextRetry,setContextRetry]=useState(0);
 const word=selection?.text.trim()||'',context=selection?.contextText||word;
 const definitionLanguage=bilingualMode?'zh':'en';
 const {dictionary,headword,lookupKey,pending:dictionaryPending,failure,retryDictionary}=usePopupDictionary(
  {workspaceId,userId,word,sourceLanguage,definitionLanguage},dictionaryCache);
 const verifiedParts=dictionary?.sourceLanguage===sourceLanguage?dictionary.wordParts:undefined;
 const guide=useMemo(()=>verifiedParts??resolveWordParts(word,sourceLanguage),[verifiedParts,word,sourceLanguage]);
 const formOnly=guide&&!hasSemanticCue(guide,sourceLanguage)?guide.formOf:undefined;
 const redundantForm=formOnly&&(dictionary?.definitionLemma===formOnly.lemma||dictionary?.formNote?.includes(formOnly.lemma));
 const wordStory=guide?.story?.[definitionLanguage==='zh'?0:1];
 const excerpt=useMemo(()=>wordSpans(context,word).map((part,i)=>part.highlight
  ?<mark key={i} className="rounded bg-primary/15 text-inherit">{part.text}</mark>:part.text),[context,word]);
 const saved=entries.some(e=>e.kind==='word'&&e.text===word&&e.location===selection?.location);
 const location=selection?.location,previousText=selection?.previousText,nextText=selection?.nextText,targetOffset=selection?.contextTargetOffset;
 const contextRequest=useMemo<ReadingRequest>(()=>prepareReaderWordRequest({documentId,mode:'word',targetWord:word,
  text:context,previousText,nextText,targetOffset,level:readingLevel,language:explanationLanguage,
  definitionMode:bilingualMode?'bilingual':'monolingual',sourceLanguage}),
  [documentId,word,context,previousText,nextText,targetOffset,readingLevel,explanationLanguage,bilingualMode,sourceLanguage]);
 // An anchor is a UI/save location, not model input. Moving it alone leaves a live stream intact.
 const streamOwner=useMemo(()=>({workspaceId,userId,aiEpoch,contextRequest}),[workspaceId,userId,aiEpoch,contextRequest]);
 const contextual=useReadingAnswerStream(streamOwner),additional=useReadingAnswerStream(streamOwner);
 const {answer,draft,busy:contextBusy,error:contextError,start:startContext}=contextual;
 const {answer:extraAnswer,draft:extraDraft,busy:extraBusy,error:extraError,start:startExtra}=additional;
 const saveOwner=useMemo(()=>({streamOwner,location,context}),[streamOwner,location,context]);
 const [saveStatus,setSaveStatus]=useState<{owner:object;saving:boolean;notice:string}|null>(null);
 const saving=saveStatus?.owner===saveOwner&&saveStatus.saving,notice=saveStatus?.owner===saveOwner?saveStatus.notice:'';
 useEffect(()=>{
  if(word)void startContext(contextRequest);
 },[contextRequest,word,contextRetry,startContext]);
 async function expand(topic:string){
  await startExtra({documentId,mode:'ask',targetWord:word,text:context.slice(0,24000),question:topic+': '+word,sourceLanguage,language:explanationLanguage,definitionMode:bilingualMode?'bilingual':'monolingual',level:readingLevel});
 }
 async function save(){
  const pending={owner:saveOwner,saving:true,notice:''};
  setSaveStatus(pending);
  let message='已加入生词';
  try{await onSave('word',word,JSON.stringify(savedLookupPayload({word,context,sourceLanguage},contextual,dictionary??undefined)),location);}
  catch{message='收藏失败，请重试。';}
  setSaveStatus(current=>current===pending?{...pending,saving:false,notice:message}:current);
 }
 const explanation=answer?.answer||draft,compactChinese=isBilingualChineseWordLookup(contextRequest);
 if(!word)return <p className="p-5 text-sm text-muted-foreground">点击正文中的单词，查看语境释义。</p>;
 function playWord(event:MouseEvent<HTMLButtonElement>){
  event.stopPropagation();
  pronunciation.play(word,sourceLanguage,dictionary?.audioUrl);
 }
 return <div role="region" aria-label="查词内容" tabIndex={0} className="word-lookup-scroll h-full overflow-y-auto overscroll-contain p-4 pb-8 focus-visible:-outline-offset-2">
  <div className="flex items-start justify-between gap-2">
   <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1">
    <h2 lang={sourceLanguage} className="max-w-full text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]"><button type="button" title="朗读单词" onClick={playWord} className="max-w-full rounded-sm text-start">{word}</button></h2>
    {dictionary?.phonetic&&<button type="button" title="朗读单词" aria-label={`音标 ${dictionary.phonetic}，朗读单词`} onClick={playWord} className="max-w-full rounded-sm text-start text-sm text-muted-foreground [overflow-wrap:anywhere]">{dictionary.phonetic}</button>}
   </div>
   <div className="flex shrink-0">
    <button type="button" aria-label="朗读单词" title="朗读单词" onClick={playWord} className="grid size-11 place-items-center rounded-lg text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><Volume2 aria-hidden="true" size={18}/></button>
    <button type="button" aria-label={saved?'已收藏':'收藏单词'} aria-pressed={saved} disabled={saved||saving} onClick={()=>void save()} className="grid size-11 place-items-center rounded-lg text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><Star aria-hidden="true" size={19} fill={saved?'currentColor':'none'}/></button>
   </div>
  </div>
  {guide&&!redundantForm&&<WordPartsNote sourceLanguage={sourceLanguage} key={lookupKey} guide={guide} word={headword} language={definitionLanguage}/>}
  {pronunciation.notice&&<p role="status" className="mb-2 text-xs text-muted-foreground">{pronunciation.notice}</p>}
  {notice&&<p role="status" className="mb-3 text-xs text-muted-foreground">{notice}</p>}
  <DictionaryDisclosure key={userId} userId={userId} summary={<>词典释义 · {bilingualMode?'中文':'英文'}{dictionary?.meanings.length===1&&dictionary.meanings[0].partOfSpeech?` · ${dictionary.meanings[0].partOfSpeech}`:''}</>}>
   <section aria-label="词典释义" className="py-2">
    {dictionaryPending?<p role="status">正在查词…</p>
     :failure?<p className="text-muted-foreground">{failure.message}{failure.retryable&&<button className="ml-2 text-primary" onClick={retryDictionary}>重试</button>}</p>
     :dictionary?.definitionMissing?<p className="text-muted-foreground">本站词库暂未收录该词的{bilingualMode?'中文':'英文'}释义。</p>
     :dictionary&&<>
      <DictionaryMeanings entry={dictionary} language={sourceLanguage} context={context}/>
      <DictionaryFormNote entry={dictionary} language={sourceLanguage}/>
     </>}
   </section>
  </DictionaryDisclosure>
  <section aria-label="语境解析" className={compactChinese?'mt-2 border-t border-border pt-2 text-[13px]/[1.6]':'mt-3 border-t border-border py-3'}>
   <h3 className={compactChinese?'text-muted-foreground':'mb-2 text-xs font-medium text-muted-foreground'}>在这句话中</h3>
   {explanation&&(compactChinese?<ContextualWordExplanation text={explanation}/>:<FormattedText text={explanation}/>)}
   {contextBusy&&(!compactChinese||!explanation)&&<p role="status" className={compactChinese?'text-muted-foreground':'text-xs text-muted-foreground'}>正在结合上下文理解…</p>}
   {contextError&&<div role="alert" className={compactChinese?'mt-1':'mt-2 text-sm'}>{contextError}<a className="ml-1 text-primary" href="/settings/ai">查看设置</a><button className="ml-2 text-primary" onClick={()=>setContextRetry(n=>n+1)}>重试</button></div>}
  </section>
  <details className="mt-3 text-sm"><summary className="cursor-pointer text-muted-foreground">查看原文</summary><blockquote className="mt-2 border-l-2 border-primary/30 pl-3 leading-6 text-muted-foreground [overflow-wrap:anywhere]">{excerpt}</blockquote></details>
  <details className="mt-4 border-t border-border pt-3"><summary className="cursor-pointer text-xs text-muted-foreground">进一步理解</summary><div className="my-3 flex flex-wrap gap-2">{['例句','常见搭配','词根与词源','近义词辨析'].map(topic=><button key={topic} className="native-action" disabled={extraBusy} onClick={()=>void expand(topic)}>{topic==='词根与词源'?'向 AI 问词源':topic}</button>)}</div>{(extraAnswer?.answer||extraDraft)&&<FormattedText text={extraAnswer?.answer||extraDraft}/>} {extraBusy&&<p role="status" className="text-xs text-muted-foreground">正在解析…</p>}{extraError&&<p role="alert" className="text-xs text-muted-foreground">{extraError}</p>}</details>
  {dictionary?.sourceUrl&&<p className="mt-4 text-xs text-muted-foreground"><a href={dictionary.sourceUrl} target="_blank" rel="noreferrer" className="hover:underline">{dictionary.source||'词典来源'}</a>{dictionary.licenseUrl&&<> · <a href={dictionary.licenseUrl} target="_blank" rel="noreferrer" className="hover:underline">许可</a></>}</p>}
  <footer className="word-lookup-footer mt-3 flex flex-wrap items-start gap-x-4 text-xs text-muted-foreground">
  <details><summary className="cursor-pointer">来源与模型</summary><p className="mt-2">{dictionary?.attribution||dictionary?.source||'词典服务'} · {answer?.provider} {answer?.model}</p>{guide&&<p className="mt-1">{formOnly?'词形来源：':'构词来源：'}<PartsSource source={guide.source} lang={sourceLanguage} word={formOnly?headword:guide.lemma}/>{!formOnly&&guide.formOf?.source&&<> · 词形：<PartsSource source={guide.formOf.source} lang={sourceLanguage} word={headword}/></>} · <a className="underline" href="/dictionaries/word-parts-NOTICE.txt" target="_blank" rel="noreferrer">数据与许可</a></p>}{dictionary?.phoneticSource&&<p className="mt-1">音标：<a href={dictionary.phoneticSource.sourceUrl} target="_blank" rel="noreferrer" className="underline">{dictionary.phoneticSource.source}</a> · <a href={dictionary.phoneticSource.licenseUrl} target="_blank" rel="noreferrer" className="underline">许可</a></p>}</details>
  {wordStory&&<details key={lookupKey} lang={definitionLanguage}>
   <summary>{definitionLanguage==='zh'?'词源趣闻':'Word story'}</summary>
   <p className="mt-1 leading-relaxed [overflow-wrap:anywhere]">{wordStory}</p>
  </details>}
  </footer>
 </div>;
}
