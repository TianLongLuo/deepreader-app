interface WordLookupContextInput {
 targetWord?:string;
 sourceLanguage?:'en'|'es';
 text:string;
 previousText?:string;
 nextText?:string;
 /** Start of the clicked occurrence in text, in UTF-16 units. */
 targetOffset?:number;
}
type WordLookupContext={text:string;previousText?:string;nextText?:string;targetOffset?:number};
type Span={start:number;end:number};
export const WORD_LOOKUP_CONTEXT_LIMITS={text:720,adjacent:320} as const;

const wordTokens=/[\p{L}\p{M}\p{N}_]+(?:['’-][\p{L}\p{M}\p{N}_]+)*/gu;
const normalize=(word:string)=>word.normalize('NFC').replaceAll('’',"'").toLowerCase();
const titles:Record<'en'|'es',RegExp>={
 en:/(?:^|\s)(?:Mr|Mrs|Ms|Mx|Dr|Prof|Rev|Capt)\.$/i,
 es:/(?:^|\s)(?:Sr|Sra|Srta|Dr|Dra|Don|Profa|Prof|Lic|Ing)\.$/i,
};
const segmenters=new Map<string,Intl.Segmenter>();
function getSegmenter(locale:'en'|'es',granularity:'sentence'|'grapheme'){
 if(typeof Intl.Segmenter!=='function')return undefined;
 const key=locale+granularity;
 let item=segmenters.get(key);
 if(!item){item=new Intl.Segmenter(locale,{granularity});segmenters.set(key,item);}
 return item;
}

function matchTargets(text:string,target:string):Span[]{
 const phrase=normalize(target).split(/\s+/),first=phrase[0];
 if(!first)return [];
 const words=Array.from(text.matchAll(wordTokens),m=>({start:m.index,end:m.index+m[0].length,word:normalize(m[0])}));
 const matches:Span[]=[];
 for(let i=0;i<words.length;i++){
  if(words[i].word!==first||i+phrase.length>words.length)continue;
  if(!phrase.every((word,j)=>words[i+j].word===word&&(!j||/^\s+$/u.test(text.slice(words[i+j-1].end,words[i+j].start)))))continue;
  matches.push({start:words[i].start,end:words[i+phrase.length-1].end});
 }
 return matches;
}

/** An ordinal is easier for the model to follow than a UTF-16 offset and
 * doesn't require inserting any markers into the quoted source. */
export function selectedLookupOccurrence(source:WordLookupContextInput):number|undefined{
 if(!source.targetWord?.trim()||!Number.isSafeInteger(source.targetOffset))return;
 const matches=matchTargets(source.text,source.targetWord.trim());
 if(matches.length<2)return;
 const index=matches.findIndex(m=>m.start===source.targetOffset);
 if(index>=0)return index+1;
}

/** For the provider only. Keep stored and displayed excerpts unmodified. */
export function markedLookupSentence(source:WordLookupContextInput):string|undefined{
 const matches=source.targetWord?matchTargets(source.text,source.targetWord.trim()):[];
 const focus=matches.find(match=>match.start===source.targetOffset)??(matches.length===1?matches[0]:undefined);
 if(!focus)return;
 return oneLookupLine(source.text.slice(0,focus.start))+'<<'+
  oneLookupLine(source.text.slice(focus.start,focus.end))+'>>'+oneLookupLine(source.text.slice(focus.end));
}

export function oneLookupLine(text:string):string{
 return text.replace(/<<|>>/g,match=>match==='<<'?'«':'»').replace(/\s+/gu,' ');
}

function sentenceSpans(text:string,locale:'en'|'es'):Span[]{
 const s=getSegmenter(locale,'sentence');
 const segments=s?s.segment(text):
  Array.from(text.matchAll(/[^.!?…\r\n]+[.!?…]*|[.!?…]+/gu),m=>({segment:m[0],index:m.index}));
 const spans:Span[]=[];
 for(const {segment,index} of segments){
  if(!segment.trim())continue;
  const start=index+segment.length-segment.trimStart().length;
  const end=index+segment.trimEnd().length;
  const prior=spans.at(-1);
  // ICU commonly sees an honorific followed by a capitalized name as
  // two sentences. Join the exact source spans, not the strings.
  if(prior&&titles[locale].test(text.slice(prior.start,prior.end))&&/^\p{Lu}/u.test(text.slice(start,end))&&
    !/\n\s*\n/.test(text.slice(prior.end,start)))prior.end=end;
  else spans.push({start,end});
 }
 return spans;
}

function cutBoundary(text:string,index:number,after:boolean,locale:'en'|'es'){
 if(index<=0||index>=text.length)return index;
 const span=getSegmenter(locale,'grapheme')?.segment(text).containing(index);
 if(span)return span.index===index?index:after?span.index+span.segment.length:span.index;
 // UTF-16 fallback for clients without ICU segmentation.
 return /[\uD800-\uDBFF]/u.test(text[index-1])&&/[\uDC00-\uDFFF]/u.test(text[index])
  ?index+(after?1:-1):index;
}

function crop(text:string,range:Span,limit:number,locale:'en'|'es',edge:'head'|'tail'='head',focus?:Span){
 let {start,end}=range;
 if(end-start>limit){
  const center=focus?Math.floor((focus.start+focus.end-limit)/2):edge==='tail'?end-limit:start;
  start=Math.max(start,Math.min(center,end-limit));
  end=start+limit;
  start=cutBoundary(text,start,true,locale);
  end=cutBoundary(text,end,false,locale);
 }
 const raw=text.slice(start,end),result=raw.trim();
 return {text:result,start:start+raw.length-raw.trimStart().length};
}

function nearby(text:string|undefined,span:Span|undefined,edge:'head'|'tail',locale:'en'|'es'):string|undefined{
 if(!text)return;
 const sentences=span?null:sentenceSpans(text,locale);
 const range=span??(edge==='tail'?sentences?.at(-1):sentences?.[0]);
 if(range)return crop(text,range,WORD_LOOKUP_CONTEXT_LIMITS.adjacent,locale,edge).text||undefined;
}

/** Retain the target sentence and its nearest sentences without inventing an
 * occurrence. All emitted excerpts are exact source slices (aside from trim).
 * With conflicting distant matches and no click offset, send just the word.
 */
export function compactWordLookupContext(input:WordLookupContextInput):WordLookupContext{
 const {text}=input,locale=input.sourceLanguage==='es'?'es':'en',bound=WORD_LOOKUP_CONTEXT_LIMITS.text;
 const target=input.targetWord?.trim();
 const fallback=()=>({text:target?crop(target,{start:0,end:target.length},bound,locale).text:''});
 const matches=target?matchTargets(text,target):[];
 if(target&&!matches.length)return fallback();

 const exact=Number.isSafeInteger(input.targetOffset)?matches.find(m=>m.start===input.targetOffset):undefined;
 const focus=exact??(matches.length===1?matches[0]:undefined);
 const first=focus??matches[0],last=focus??matches.at(-1);
 if(first&&last&&last.end-first.start>bound)return fallback();

 const sentences=sentenceSpans(text,locale);
 if(!sentences.length)return fallback();
 const containing=(index:number)=>sentences.findIndex(span=>span.start<=index&&index<span.end);
 const low=first?containing(first.start):0,high=last?containing(last.end-1):low;
 const ambiguousAcrossSentences=!focus&&high>low;
 if(low<0||high<low||(ambiguousAcrossSentences&&high-low>=3))return fallback();
 const current=crop(text,{start:sentences[low].start,end:sentences[high].end},bound,locale,'head',
  first&&last?{start:first.start,end:last.end}:undefined);
 if(ambiguousAcrossSentences)return {text:current.text};
 const previousText=low>0
  ?nearby(text,sentences[low-1],'tail',locale):nearby(input.previousText,undefined,'tail',locale);
 const nextText=high+1<sentences.length
  ?nearby(text,sentences[high+1],'head',locale):nearby(input.nextText,undefined,'head',locale);
 // A headword alone needs no positional hint; the no-context fallback stays
 // identical through the client and server passes.
 return {text:current.text,...(previousText?{previousText}:{}),...(nextText?{nextText}:{}),
  ...(focus&&(focus.end-focus.start<current.text.length||previousText||nextText)
   ?{targetOffset:focus.start-current.start}:{})};
}
