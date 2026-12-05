// One Markdown page per reader and book. Server CAS is authoritative; a local
// draft survives closing the tab, network failures, and concurrent edits.
export type NotePage={markdown:string;revision:string|null};
type Status='loading'|'load-error'|'saved'|'dirty'|'saving'|'error'|'conflict';
type State={markdown:string;status:Status;remote:NotePage|null;message:string;draftSafe:boolean;alternates:ReadonlyArray<{key:string;preview:string}>};
type Port={
 userId:string;documentId:string;get:()=>Promise<NotePage>;put:(markdown:string,rev:string|null)=>Promise<NotePage>;
 storage:()=>Storage;delay?:number;
};
export const notebookLimit=200_000;
export function createNotebookSession(p:Port){
 const prefix='deepreader:notebook-draft:v1:'+encodeURIComponent(p.userId)+':'+encodeURIComponent(p.documentId)+':';
 const key=prefix+(globalThis.crypto?.randomUUID?.()??(Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)));
 type Draft=NotePage & {key:string;value:string;stamp:number};
 let adopted:Draft|null=null,otherDrafts:Draft[]=[],uncertain=false;
 const subscribers=new Set<()=>void>();
 let s:State={markdown:'',status:'loading',remote:null,message:'',draftSafe:true,alternates:[]};
 let base:NotePage={markdown:'',revision:null},initialized=false,loadFlight:Promise<void>|null=null,saveFlight:Promise<void>|null=null;
 let timer:ReturnType<typeof setTimeout>|undefined;
 const emit=(patch:Partial<State>)=>{s={...s,...patch};subscribers.forEach(fn=>fn());};
 const valid=(v:unknown):v is NotePage=>!!v&&typeof v==='object'&&'markdown' in v&&typeof v.markdown==='string'&&'revision' in v&&(v.revision===null||typeof v.revision==='string');
 function drafts():Draft[]{
  try{const db=p.storage(),out:Draft[]=[];
   for(let i=0;i<db.length;i++){const k=db.key(i);if(!k?.startsWith(prefix)||k===key)continue;
    const value=db.getItem(k);if(value){let d;try{d=JSON.parse(value);}catch{continue;}if(valid(d))out.push({...d,key:k,value,stamp:Number((d as {stamp?:number}).stamp)||0});}
   }return out.sort((a,b)=>b.stamp-a.stamp);
  }catch{return [];}
 }
 function store(){
  try{const db=p.storage();
   if(s.markdown===base.markdown&&!s.remote&&!uncertain){
    db.removeItem(key);
    if(adopted&&db.getItem(adopted.key)===adopted.value)db.removeItem(adopted.key);
    adopted=null;
   }else{
    db.setItem(key,JSON.stringify({markdown:s.markdown,revision:base.revision,stamp:Date.now()}));
    if(adopted&&db.getItem(adopted.key)===adopted.value){db.removeItem(adopted.key);adopted=null;}
   }return true;
  }catch{return false;}
 }
 const listOther=()=>otherDrafts.map(v=>({key:v.key,preview:v.markdown.slice(0,48)||'（空白草稿）'}));
 function adopt(d:Draft,remote:NotePage){
  adopted=d;otherDrafts=otherDrafts.filter(x=>x.key!==d.key);base=remote;
  if(d.revision!==remote.revision){base={markdown:remote.markdown,revision:d.revision};emit({markdown:d.markdown,status:'conflict',remote,alternates:listOther()});}
  else{emit({markdown:d.markdown,status:'dirty',remote:null,alternates:listOther()});schedule();}
 }
 const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>void flush(),p.delay??650);};
 async function load(){
  if(initialized||loadFlight)return loadFlight;
  const candidates=drafts();emit({status:'loading',markdown:candidates[0]?.markdown??'',message:''});
  loadFlight=(async()=>{try{
   const remote=await p.get();if(!valid(remote))throw new Error('笔记格式异常，请重试。');initialized=true;base=remote;
   otherDrafts=candidates.filter(d=>{
    if(d.markdown!==remote.markdown)return true;
    // The server already has this draft (e.g. a lost PUT acknowledgment).
    // Retire only the snapshot we read; another tab may still be typing.
    try{const db=p.storage();if(db.getItem(d.key)===d.value)db.removeItem(d.key);}catch{/* Storage can be unavailable. */}
    return false;
   });
   if(otherDrafts.length)adopt(otherDrafts[0],remote);
   else emit({markdown:remote.markdown,status:'saved',remote:null,alternates:[]});
  }catch{emit({status:'load-error',message:'笔记尚未同步，已有草稿会保留。'});}finally{loadFlight=null;}})();
  return loadFlight;
 }
 function edit(markdown:string){
  if(!initialized||s.markdown===markdown)return;
  emit({markdown,status:s.remote?'conflict':saveFlight?'saving':'dirty',message:''});const ok=store();
  if(ok!==s.draftSafe)emit({draftSafe:ok});
  if(!s.remote)schedule();
 }
 function flush():Promise<void>{
  clearTimeout(timer);if(saveFlight)return saveFlight;
  if(!initialized||s.remote)return Promise.resolve();
  if(s.markdown===base.markdown&&!uncertain){emit({status:'saved',message:''});store();return Promise.resolve();}
  saveFlight=(async()=>{
   while((s.markdown!==base.markdown||uncertain)&&!s.remote){
    const mine=s.markdown;uncertain=true;emit({status:'saving',message:''});
    try{const saved=await p.put(mine,base.revision);if(!valid(saved)||saved.markdown!==mine)throw new Error('响应不完整');base=saved;uncertain=false;store();}
    catch(e){const remote=(e as {current?:unknown})?.current;
     if(valid(remote)){uncertain=false;if(remote.markdown===mine){base=remote;store();continue;}emit({status:'conflict',remote});}
     else emit({status:'error',message:e instanceof Error?e.message:'保存失败'});return;}
   }
   emit({status:'saved',message:''});
  })().finally(()=>{saveFlight=null;});
  return saveFlight;
 }
 function resolve(choice:'merge'|'remote'|'mine'){
  const remote=s.remote;if(!remote)return;
  const markdown=choice==='remote'?remote.markdown:choice==='mine'?s.markdown:[remote.markdown,s.markdown].filter(Boolean).join('\n\n');
  if(markdown.length>notebookLimit){emit({message:'合并后超过字数上限，请先复制草稿或精简内容。'});return;}
  base=remote;uncertain=false;emit({markdown,remote:null,status:markdown===base.markdown?'saved':'dirty',message:''});store();if(s.status==='dirty')schedule();
 }
 return {read:()=>s,subscribe:(fn:()=>void)=>{subscribers.add(fn);return()=>{subscribers.delete(fn);};},load,edit,flush,resolve,recover(key:string){if(s.status!=='saved')return;const d=otherDrafts.find(x=>x.key===key);if(d)adopt(d,base);},detach(){clearTimeout(timer);}};
}
export function notebookHttp(documentId:string){
 const url='/api/documents/'+encodeURIComponent(documentId)+'/notebook';
 async function request(init?:RequestInit):Promise<NotePage>{
  const res=await fetch(url,{cache:'no-store',...init});const out=await res.json().catch(()=>null);
  if(!res.ok)throw Object.assign(new Error(typeof out?.error==='string'?out.error:'保存或读取失败，请重试。'),res.status===409?{current:out?.current}:{});
  return out;
 }
 return {get:()=>request(),put:(markdown:string,revision:string|null)=>request({method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({markdown,revision})})};
}
