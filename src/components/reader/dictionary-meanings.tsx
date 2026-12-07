import {rankLemmaCandidates} from '@/lib/lemma-context-ranking';
import type {Dictionary,DictionaryMeaning} from '@/types/reading-tools';

const chineseParts:Record<string,string>={noun:'名词',verb:'动词',adjective:'形容词'};

function FormMeaning({meaning,language,zh,primary=false}:{
 meaning:DictionaryMeaning;language:'en'|'es';zh:boolean;primary?:boolean;
}){
 const {form,definitions,partOfSpeech}=meaning;
 if(!form)return null;
 const pos=zh?partOfSpeech.split(' / ').map(p=>chineseParts[p]??p).join(' / '):partOfSpeech;
 return <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
  {definitions.length?definitions.map((d,i)=><p key={i} className={i===0&&primary?'font-semibold leading-6':'leading-6'}>{d.definition}</p>)
   :<p className="text-xs text-muted-foreground">{zh?'暂无可核实的对应释义。':'No verified definition for this form.'}</p>}
  <p className="text-xs leading-5 text-muted-foreground">
   {zh?'原形：':'Base form: '}
   {form.source?<a lang={language} href={form.source.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2">{form.lemma}</a>
    :<span lang={language}>{form.lemma}</span>}
   {form.label&&<> · <span>{form.label}</span></>}{pos&&' · '+pos}
  </p>
 </div>;
}

export default function DictionaryMeanings({entry,language,context,limit}:{
 entry:Dictionary;language:'en'|'es';context?:string;limit?:number;
}){
 const groups=entry.meanings;
 if(groups.length<2 || !groups.every(m=>m.form)){
  return groups.map((m,i)=><div key={i} className="mb-2">
   {groups.length>1&&m.partOfSpeech&&<span className="text-xs text-muted-foreground">{m.partOfSpeech}</span>}
   {m.definitions.slice(0,limit).map((d,j)=><p key={j} className="mt-1 leading-6">{d.definition}</p>)}
  </div>);
 }
 const zh=entry.definitionLanguage==='zh';
 const {primary,alternatives}=rankLemmaCandidates(entry.word,language,context,groups);
 const content=(m:DictionaryMeaning,emphasize=false)=><FormMeaning key={m.form?.lemma+'|'+m.partOfSpeech}
  meaning={limit===undefined?m:{...m,definitions:m.definitions.slice(0,limit)}} primary={emphasize} language={language} zh={zh}/>;
 return <div lang={zh?'zh':'en'} className="space-y-3">
  {primary?<>
   {content(primary,true)}
   <details key={entry.word+'|'+entry.definitionLanguage+'|'+primary.form?.lemma+'|'+primary.partOfSpeech} className="text-sm">
    <summary className="w-fit cursor-pointer text-xs leading-6 text-muted-foreground">{zh?`其他可能原形（${alternatives.length}）`:`Other possible base forms (${alternatives.length})`}</summary>
    <div className="mt-2 space-y-3 border-l border-border pl-3">{alternatives.map(m=>content(m))}</div>
   </details>
  </>:alternatives.map(m=>content(m))}
 </div>;
}
