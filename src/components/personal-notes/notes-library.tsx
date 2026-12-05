'use client';
import {useEffect,useRef,useState} from 'react';
import useSWR from 'swr';
import {Download,Feather,Plus,Search,X,ChevronRight,BookOpen,RefreshCw} from 'lucide-react';
import Link from 'next/link';
import NoteComposer from './note-composer';
import './notes-library.css';

type Entry={id:string,body:string,revision:number,createdAt:string,updatedAt:string,status:'pending'|'classified'|'failed',category:string};
type Collection={notes:Entry[],total:number,categories:string[]};
const stateNames={pending:'待归类',classified:'已归类',failed:'未归类'};
const limit=24;
async function fetchPage([url]:[string,string]):Promise<Collection>{
 const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw new Error(r.status===401?'登录已过期，请重新登录。':'笔记暂时没有加载成功。');return r.json();
}
function Editor({ownerKey,entry,close,saved}:{ownerKey:string,entry:Entry|null,close:()=>void,saved:()=>void}){
 const el=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=el.current;dialog?.showModal();return()=>{if(dialog?.open)dialog.close()}},[]);
 return <dialog className="pn-dialog" ref={el} aria-labelledby="pn-editor-title" onCancel={close}>
  <header><h2 id="pn-editor-title">{entry?'编辑笔记':'写笔记'}</h2><button type="button" className="pn-icon" onClick={close} aria-label="关闭编辑器"><X size={18}/></button></header>
  <NoteComposer ownerKey={ownerKey} initialNote={entry??undefined} onSaved={saved}/>
 </dialog>;
}
export default function NotesLibrary({ownerKey}:{ownerKey:string}){
 const [search,setSearch]=useState(''),[q,setQ]=useState(''),[category,setCategory]=useState(''),[status,setStatus]=useState(''),[offset,setOffset]=useState(0);
 const [editing,setEditing]=useState<Entry|null|undefined>(undefined),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 useEffect(()=>{const timer=setTimeout(()=>{setOffset(0);setQ(search.trim())},220);return()=>clearTimeout(timer)},[search]);
 const params=new URLSearchParams();if(q)params.set('q',q);if(category)params.set('category',category);if(status)params.set('status',status);
 const hasFilters=!!(q||status||category),url='/api/notes?'+new URLSearchParams([...params,['limit',String(limit)],['offset',String(offset)]]);
 const {data,error,mutate,isLoading}=useSWR<Collection>([url,ownerKey],fetchPage,{refreshInterval:(items)=>items?.notes.some(n=>n.status==='pending')?5000:0,shouldRetryOnError:false});
 function clear(){setSearch('');setQ('');setCategory('');setStatus('');setOffset(0)}
 async function download(all:boolean){
  setBusy(true);setNotice('');
  try{const r=await fetch('/api/notes/export-markdown'+(!all&&params.size?'?'+params:''),{cache:'no-store'});
   if(r.status===204){setNotice('当前范围没有可导出的笔记。');return}
   if(!r.ok){throw new Error((await r.json().catch(()=>null))?.error||'导出失败，请重试。')}
   const href=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=href;a.download='我的笔记-'+new Date().toISOString().slice(0,10)+'.md';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),2000);setNotice('Markdown 文件已生成。');
  }catch(e){setNotice(e instanceof Error?e.message:'导出失败，请重试。')}finally{setBusy(false)}
 }
 return <div className="pn-shell">
  <div className="pn-eyebrow"><span aria-hidden="true"/>私人手记</div>
  <header className="pn-head"><div><h1>我的笔记</h1><p>写下想法，让思路留在这里。</p></div>
   <button className="pn-primary" onClick={()=>setEditing(null)}><Plus size={17}/>新建笔记</button></header>
  <section aria-label="筛选笔记" className="pn-tools">
   <label className="pn-search"><Search size={16}/><input type="search" value={search} maxLength={200} onChange={e=>setSearch(e.target.value)} aria-label="搜索笔记正文" placeholder="搜索笔记正文"/></label>
   <label><span className="sr-only">按分类筛选</span><select value={category} onChange={e=>{setCategory(e.target.value);setOffset(0)}}><option value="">全部分类</option>{[...new Set([...(data?.categories??[]),category])].filter(Boolean).map(c=><option key={c}>{c}</option>)}</select></label>
   <label><span className="sr-only">按归类状态筛选</span><select value={status} onChange={e=>{setStatus(e.target.value);setOffset(0)}}><option value="">全部状态</option>{Object.entries(stateNames).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label>
  </section>
  <div className="pn-listhead"><span>{hasFilters?'筛选结果':'全部笔记'}{data?' · '+data.total:''}</span><div>
   <button disabled={busy||isLoading} onClick={()=>void download(false)}><Download size={15}/>{hasFilters?'导出筛选结果':'导出 Markdown'}</button>
   {hasFilters&&<button disabled={busy} onClick={()=>void download(true)}>导出全部</button>}</div></div>
  <div role="status" aria-live="polite" className="pn-notice">{notice}</div>
  {error?<div className="pn-empty" role="alert"><p>{error.message}</p><button onClick={()=>void mutate()} className="pn-text"><RefreshCw size={14}/>重新加载</button></div>:
   isLoading?<p className="pn-empty" role="status">正在打开笔记…</p>:
   data&&!data.total?<div className="pn-empty"><Feather size={32} strokeWidth={1.2}/><h2>{hasFilters?'没有符合条件的笔记':'在这里，留下一则想法。'}</h2><p>{hasFilters?'换个关键词，或看看全部笔记。':'从阅读器边读边写，或在这里直接开始。无需选择书籍。'}</p>
   <button className="pn-text" onClick={hasFilters?clear:()=>setEditing(null)}>{hasFilters?'清除筛选':'写下第一则笔记'}<ChevronRight size={16}/></button></div>:
   <ol className="pn-list">{data?.notes.map(n=>{
    const when=new Date(n.createdAt),[first,...lines]=n.body.trim().split(/\r?\n/);return <li key={n.id}><button className="pn-row" onClick={()=>setEditing(n)}>
    <time dateTime={n.createdAt}>{when.toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})}<small>{when.getFullYear()}</small></time>
    <div className="pn-preview"><strong>{first}</strong>{lines.some(v=>v.trim())&&<p>{lines.join(' ')}</p>}<span data-kind={n.status}>{n.status==='classified'?n.category:stateNames[n.status]}</span></div><ChevronRight size={17} aria-hidden="true"/></button></li>})}</ol>}
  {data&&data.total>limit&&<nav className="pn-pages" aria-label="笔记分页"><button disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-limit))}>上一页</button><span>{1+Math.floor(offset/limit)} / {Math.ceil(data.total/limit)}</span><button disabled={offset+limit>=data.total} onClick={()=>setOffset(offset+limit)}>下一页</button></nav>}
  <footer className="pn-foot"><BookOpen size={15}/><Link href="/documents">回到书库</Link><span>·</span>旧版书籍笔记仍可在书库导出。</footer>
  {editing!==undefined&&<Editor key={editing?.id??'new'} ownerKey={ownerKey} entry={editing} close={()=>setEditing(undefined)} saved={()=>void mutate()}/>}
 </div>;
}
