import {useId,useLayoutEffect,useRef,useState} from 'react';
import {ChevronRight} from 'lucide-react';
import type {WordPart,WordPartsGuide} from '@/lib/word-parts/types';

type Props={guide:WordPartsGuide;word:string;language:'zh'|'en'};

// These endings mark grammatical categories; -less, -able, -phobia, etc.
// change the meaning and keep their gloss. Never segment a word here.
const nominal=new Set(['-ion','-tion','-ation','-ition','-ment','-ity','-ness']);
const isNominal=(p:WordPart)=>p.kind==='suffix'&&nominal.has(p.text);
const shortLabels:ReadonlyMap<string,string>=new Map([
 ['预先；在…之前','提前'],['不；非','不'],['说；讲','说'],['建造；搭建','建造'],
 ['向内；进入','向内'],['重新；再','再'],['搬运；携带','搬运'],['跨越；从一处到另一处','跨越'],
 ['说；讲述','说'],['回；向后','向后'],['共同；一起','共同'],['可…的','可…'],
 ['across; from one place to another','across'],['say; speak','say'],['look; watch','look'],
]);
function shortGloss(part:WordPart,i:0|1){
 if(isNominal(part))return '';
 const gloss=part.gloss?.[i]??'';
 return shortLabels.get(gloss)??gloss;
}

export default function WordPartsNote({guide,word,language}:Props){
 const [open,setOpen]=useState(false);
 const panel=useId(),zh=language==='zh',i=zh?0:1;
 const {parts,meaning}=guide;
 const triggerRef=useRef<HTMLButtonElement>(null);
 // Compare the actual rendered text, not the window width: a resizable popover,
 // CJK fallback fonts and system text zoom change which version really fits.
 useLayoutEffect(()=>{
  const el=triggerRef.current;
  if(!el||!meaning?.[i])return;
  const chain=el.querySelector<HTMLElement>('.wp-chain'),takeaway=el.querySelector<HTMLElement>('.wp-meaning');
  if(!chain||!takeaway)return;
  let width=-1;
  function fit(){
   if(!el||!chain||!takeaway||!el.clientWidth)return;
   width=el.clientWidth;
   for(const density of ['full','concise','core','minimal']){
    el.dataset.density=density;
    if(chain.scrollWidth<=chain.clientWidth+1&&takeaway.scrollWidth<=takeaway.clientWidth+1)break;
   }
  }
  fit();
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>{if(el.clientWidth!==width)fit();});
  observer?.observe(el); document.fonts?.addEventListener?.('loadingdone',fit);
  return ()=>{observer?.disconnect();document.fonts?.removeEventListener?.('loadingdone',fit);};
 },[guide,meaning,i]);
 const modifiers=parts.filter(p=>p.kind==='suffix'||p.kind==='prefix');
 const routine=modifiers.length>0&&modifiers.every(p=>p.kind==='suffix'&&/^-?(s|es|ed|d|ing|ly)$/i.test(p.text))
  &&!parts.some(p=>p.kind==='root');
 const bareBoundary=!meaning&&!parts.some(p=>(p.kind==='base'||p.kind==='root')&&(p.gloss?.[i]||p.family?.length))
  &&modifiers.length>0&&modifiers.every(isNominal);
 const label=zh?'构词':'Word parts';
 if(!parts.length||routine||bareBoundary)return null;
 const main=parts.find(p=>p.kind==='root')??parts.find(p=>p.kind==='base'&&p.family?.length)??parts.find(p=>p.kind==='base');
 const families=parts.filter(p=>p.family?.length);
 const lemma=guide.lemma!==word&&!parts.some(p=>p.text===guide.lemma)?guide.lemma:'';
 const expandable=Boolean(meaning?.[i]||families.length||lemma||parts.some(isNominal));
 const chain=<>{parts.map((p,n)=>{
  const gloss=shortGloss(p,i);
  const archaic=zh&&gloss.endsWith('（古义）');
  return <span key={n} className={p===main?'wp-primary-part':'wp-other-part'}>{n>0&&<span className="wp-plus"> + </span>}
   {p===main?<strong lang="en">{p.text}</strong>:<span lang="en">{p.text}</span>}
   {gloss&&<span className={p===main?'wp-anchor-gloss':'wp-modifier-gloss'}> {archaic?<>{gloss.slice(0,-4)}<sup className="wp-historic">古义</sup></>:gloss}</span>}
  </span>;
 })}</>;
 const line=<>
  <span className="wp-chain">{chain}</span>
  {meaning?.[i]&&<span className="wp-meaning"><span aria-hidden="true"> → </span>{meaning[i]}</span>}
 </>;
 return <div role="group" aria-label={label} lang={language} className="word-parts-note">
  {expandable?<button type="button" ref={triggerRef} className="wp-trigger" onClick={()=>setOpen(!open)}
   aria-expanded={open} aria-controls={panel}
   aria-label={parts.map(p=>[p.text,shortGloss(p,i)].filter(Boolean).join(' ')).join(' + ')+(meaning?.[i]?' → '+meaning[i]:'')+' · '+(zh?'构词详情':'Word details')}>
   {line}<ChevronRight size={13} aria-hidden="true" className="wp-chevron"/>
  </button>:<div className="wp-static">{line}</div>}
  {expandable&&<div hidden={!open} id={panel} className="wp-panel">{open&&<>
   <p className="wp-full-chain" data-repeats={Boolean(families.length&&!lemma)}>{parts.map((p,n)=><span key={n}>{n>0&&' + '}<b lang="en">{p.text}</b>{' '}{isNominal(p)?(zh?'名词':'noun'):p.gloss?.[i]}</span>)}
    {meaning?.[i]&&<> → {meaning[i]}</>}{lemma&&<> · {zh?'原形：':'lemma: '}<span lang="en">{lemma}</span></>}
   </p>
   {families.map((p,n)=><div key={n} className="wp-family">
    <span className="wp-family-label">{zh?'同根联想':'Word family'}{families.length>1&&<> · <span lang="en">{p.text}</span></>}</span>{' '}
    <ul role="list" aria-label={zh?'同根词':'Related words'}>{p.family!.slice(0,5).map(item=><li key={item.word}><b lang="en">{item.word}</b>{' '}{item.gloss[i]}</li>)}</ul>
   </div>)}
  </>}</div>}
 </div>;
}
