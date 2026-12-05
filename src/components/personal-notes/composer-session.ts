import {v4 as uuid} from 'uuid';

export type EditableNote={id:string;body:string;revision:number};
type Draft=EditableNote & {context:string|null; lane:string; stamp:number};
type Backup={key:string;raw:string;data:Draft};
type State={note:EditableNote;context:string|null;ready:boolean;dirty:boolean;saving:boolean;safe:boolean;message:string;error:string;conflict:boolean;alternates:Backup[]};
const volatile=new Map<string,string>(); // Keeps the draft on SPA navigation even if browser storage is full.
const isNote=(v:unknown):v is EditableNote=>{
  if(!v||typeof v!=='object')return false;
  const n=v as Partial<EditableNote>;
  return typeof n.id==='string'&&typeof n.body==='string'&&Number.isSafeInteger(n.revision)&&n.revision!>=0;
};
function source(get?:()=>string){
  try{return (get?.()??'').trim().slice(0,2000).replace(/[\uD800-\uDBFF]$/,'');}catch{return '';}
}

export function createComposerSession(ownerKey:string,initial?:EditableNote) {
  const prefix='deepreader:personal-note-draft:v1:'+encodeURIComponent(ownerKey)+':';
  let ownKey='',lane=initial?.id??'new',base=initial?.body??'',adopted:Backup|undefined;
  let state:State={note:initial??{id:'',body:'',revision:0},context:null,ready:false,dirty:false,saving:false,safe:true,message:'',error:'',conflict:false,alternates:[]};
  const listeners=new Set<()=>void>();
  function update(p:Partial<State>){state={...state,...p};listeners.forEach(f=>f());}
  function candidates(){
    const entries=new Map<string,string>();
    try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(prefix)){const value=localStorage.getItem(k);if(value)entries.set(k,value);}}}catch{}
    for(const [k,v] of volatile)if(k.startsWith(prefix))entries.set(k,v);
    const all:Backup[]=[];
    for(const [key,raw] of entries){
      try{
        const d=JSON.parse(raw) as Draft;
        if(isNote(d)&&typeof d.stamp==='number'&&(d.context===null||typeof d.context==='string')&&typeof d.lane==='string' && (initial?d.id===initial.id||d.lane===initial.id:d.lane==='new'))
          all.push({key,raw,data:d});
      }catch{}
    }
    return all.sort((a,b)=>b.data.stamp-a.data.stamp);
  }
  function forget(key:string,expected?:string){
    try{if(expected===undefined||localStorage.getItem(key)===expected)localStorage.removeItem(key);}catch{}
    if(expected===undefined||volatile.get(key)===expected)volatile.delete(key);
  }
  function releaseAdopted(){
    if(adopted){forget(adopted.key,adopted.raw);adopted=undefined;}
  }
  function backup(){
    if(!state.dirty){forget(ownKey);releaseAdopted();return;}
    const raw=JSON.stringify({...state.note,context:state.context,lane,stamp:Date.now()});
    let safe=true;
    try{localStorage.setItem(ownKey,raw);volatile.delete(ownKey);}catch{safe=false;volatile.set(ownKey,raw);}
    // If storage failed, keep the older durable copy as well.
    if(safe)releaseAdopted();
    if(safe!==state.safe)update({safe});
  }
  function adopt(d:Backup,others:Backup[]){
    adopted=d;lane=d.data.lane;base=initial?.id===d.data.id?initial.body:'';
    const conflict=Boolean(initial&&initial.id===d.data.id&&initial.revision!==d.data.revision&&initial.body!==d.data.body);
    update({note:{id:d.data.id,body:d.data.body,revision:d.data.revision},context:d.data.context,ready:true,dirty:true,
      safe:!volatile.has(d.key),message:'已恢复本机草稿',error:conflict?'这条笔记已有更新。你可以保留本机草稿的独立副本。':'',conflict,alternates:others});
  }
  function restore(){
    if(state.ready)return;
    ownKey=prefix+uuid();
    const drafts=candidates();
    if(drafts.length){adopt(drafts[0],drafts.slice(1));return;}
    update({ready:true,note:initial??{id:uuid(),revision:0,body:''},message:initial?'已保存':''});
  }
  function edit(value:string,get?:()=>string){
    if(!state.ready||state.saving)return;
    // Only the first edit of a new note samples the page; subsequent keystrokes and navigation never do.
    const context=state.context===null&&state.note.revision===0?source(get):state.context;
    update({note:{...state.note,body:value},dirty:value!==base||Boolean(adopted),context,error:state.conflict?state.error:'',message:'本机草稿'});
    backup();
  }
  async function save(asCopy=false){
    if(!state.ready||state.saving)return false;
    if(!state.dirty)return true;
    if(state.conflict&&!asCopy)return false;
    if(!state.note.body.trim()||Array.from(state.note.body).length>20000){
      update({error:state.note.body.trim()?'笔记最多可保存 20,000 字，请缩短正文。':'请写下笔记内容再保存。'});return false;
    }
    if(asCopy){
      // Persist the copy UUID before the request so retrying a lost response cannot duplicate a note.
      update({note:{...state.note,id:uuid(),revision:0},conflict:false});backup();
    }
    const submitted=state.note;
    update({saving:true,error:'',message:'正在保存…'});
    try{
      const res=await fetch('/api/notes',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...submitted,...(state.context?{context:state.context}:{})})});
      let note:unknown;
      if(res.status===409){
        // The server may have committed an earlier request whose response was lost.
        try{
          const latest=await fetch('/api/notes/'+encodeURIComponent(submitted.id),{cache:'no-store'});
          if(latest.ok)note=(await latest.json()).note;
        }catch{}
        if(!isNote(note)||note.id!==submitted.id||note.body!==submitted.body){
          update({conflict:true,error:'这条笔记已在其他地方更新。你的草稿仍在，可以另存一份。'});return false;
        }
      }else{
        if(!res.ok)throw new Error(res.status===401?'登录已过期。请重新登录，再保存这份草稿。':'保存未完成，请检查连接后重试。');
        note=(await res.json()).note;
      }
      if(!isNote(note)||note.id!==submitted.id||note.revision<=submitted.revision||note.body!==submitted.body)throw new Error('未收到保存确认，请重试。');
      base=submitted.body;
      update({note:{id:note.id,body:note.body,revision:note.revision},context:null,dirty:false,safe:true,conflict:false,message:'已保存',error:''});
      backup();return true;
    }catch(e){
      update({error:e instanceof Error&&e.message.includes('。')?e.message:'保存未完成，请检查连接后重试。'});return false;
    }finally{update({saving:false});}
  }
  async function fresh(get?:()=>string){
    if(!state.ready||state.saving)return false;
    const context=source(get);
    if(state.dirty&&!await save())return false;
    lane='new';base='';
    update({note:{id:uuid(),body:'',revision:0},context,dirty:false,safe:true,error:'',message:'',conflict:false});return true;
  }
  async function recoverOther(key:string){
    if(state.saving)return false;
    const other=state.alternates.find(d=>d.key===key);
    if(!other||!await save())return false;
    adopt(other,state.alternates.filter(d=>d!==other));return true;
  }
  return {restore,edit,save,fresh,recoverOther,read:()=>state,subscribe:(cb:()=>void)=>{listeners.add(cb);return ()=>{listeners.delete(cb);};}};
}
