import {useId,useState} from 'react';
import {ChevronDown} from 'lucide-react';
import type {WordPartsGuide} from '@/lib/word-parts/types';

type Props={guide:WordPartsGuide;word:string;language:'zh'|'en'};

export default function WordPartsNote({guide,word,language}:Props){
 const [openRoot,setOpenRoot]=useState<number|null>(null);
 const familyPanel=useId();
 const zh=language==='zh',i=zh?0:1;
 // Older dictionary responses may contain a plain inflection. A story can
 // still stand on its own; a routine ending alone adds no useful reading cue.
 const affixes=guide.parts.filter(part=>part.kind!=='base');
 const grammarOnly=affixes.length>0&&affixes.every(part=>part.kind==='suffix'&&/^-?(s|es|ed|d|ing|ly)$/i.test(part.text));
 const parts=grammarOnly?[]:guide.parts;
 if(!parts.length&&!guide.story?.[i])return null;

 return <div role="group" aria-label={zh?'构词':'Word parts'} lang={language} className="mt-0.5 text-sm leading-snug text-muted-foreground [overflow-wrap:anywhere]">
  {parts.length>0&&<div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
   {parts.map((part,n)=>{
    const chip=(part.family?.length??0)>=3;
    const gloss=part.gloss?.[i];
    return <span key={n} className="inline-flex min-w-0 max-w-full items-baseline gap-x-1.5">
     {n>0&&<span aria-hidden="true" className="shrink-0 text-xs">+</span>}
     {chip?<button type="button" title={zh?'查看同根词':'Show related words'} aria-label={zh?`${part.kind==='root'?'词根 ':''}${part.text}${gloss?'（'+gloss+'）':''} · 同根词`:`${part.kind==='root'?'Root ':''}${part.text}${gloss?' ('+gloss+')':''} · Related words`}
      aria-expanded={openRoot===n} aria-controls={familyPanel+'-'+n} onClick={()=>setOpenRoot(openRoot===n?null:n)}
      className={`inline-flex min-h-7 max-w-full items-center gap-1 rounded-md text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-11 ${part.kind==='root'?'bg-primary/10 px-1.5 text-primary hover:bg-primary/15':'text-muted-foreground hover:text-foreground'}`}>
      <span><strong lang="en" className={part.kind==='root'?'font-semibold':'font-medium text-foreground underline decoration-dotted decoration-muted-foreground/65 underline-offset-4'}>{part.text}</strong>{gloss&&<> <span>{gloss}</span></>}</span>
      <ChevronDown aria-hidden="true" size={13} className={openRoot===n?'shrink-0 rotate-180':'shrink-0'}/>
     </button>:<span className="min-w-0 max-w-full"><span lang="en" className={part.kind==='base'?'font-medium text-foreground':'font-medium'}>{part.text}</span>{gloss&&<> <span>{gloss}</span></>}</span>}
    </span>;
   })}
   {guide.meaning?.[i]&&<span className="min-w-0 max-w-full"><span aria-hidden="true">→ </span>{guide.meaning[i]}</span>}
   {guide.lemma!==word&&!parts.some(part=>part.text===guide.lemma)&&<span className="text-xs">{zh?'（原形：':'(lemma: '}<span lang="en">{guide.lemma}</span>{zh?'）':')'}</span>}
  </div>}
  {parts.map((part,n)=>part.family&&part.family.length>=3&&
   <div key={n} id={familyPanel+'-'+n} hidden={openRoot!==n}>
    {openRoot===n&&<ul aria-label={zh?'同根词':'Related words'} className="mt-1.5 mb-2 space-y-1 border-s-2 border-primary/25 ps-3">
     {part.family.slice(0,5).map(item=><li key={item.word}><span lang="en" className="font-medium text-foreground">{item.word}</span>{' '}<span>{item.gloss[i]}</span></li>)}
    </ul>}
   </div>)}
  {guide.story?.[i]&&<details className="mt-0.5 text-xs"><summary className="w-fit cursor-pointer rounded py-1.5 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:py-3">{zh?'词源趣闻':'Word story'}</summary><p className="max-w-prose pb-1 leading-relaxed">{guide.story[i]}</p></details>}
 </div>;
}
