'use client';
import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {NotebookPen,Quote,X} from 'lucide-react';
import {libraryDisplayTitle} from '../documents/library-model';
import {NotebookEditor} from './notebook-editor';
import {NotebookResizeGrip} from './notebook-resize-grip';
import {createNotebookSession,notebookHttp,notebookLimit} from './notebook-session';
const labels={loading:'正在打开…','load-error':'尚未同步',saved:'已同步',dirty:'待保存',saving:'正在保存…',error:'尚未同步',conflict:'发现另一版本'} as const;
export default function ReaderNotebook({documentId,userId,title,open,onClose,quote}:{documentId:string;userId:string;title:string;open:boolean;onClose:()=>void;quote?:string}){
 const session=useMemo(()=>createNotebookSession({...notebookHttp(documentId),documentId,userId,storage:()=>localStorage}),[userId,documentId]);
 const state=useSyncExternalStore(session.subscribe,session.read,session.read);
 const composing=useRef(false);
 const shown=useRef(false),heading=useRef<HTMLHeadingElement>(null),[quoteMessage,setQuoteMessage]=useState('');
 useEffect(()=>{if(open){shown.current=true;void session.load();heading.current?.focus({preventScroll:true});}else if(shown.current){composing.current=false;void session.flush();}},[open,session]);
 useEffect(()=>{
  const before=(e:BeforeUnloadEvent)=>{const s=session.read();if(!['saved','loading','load-error'].includes(s.status)){void session.flush();if(!s.draftSafe){e.preventDefault();e.returnValue='';}}};
  const hide=()=>{if(window.document.visibilityState==='hidden')void session.flush();};
  window.addEventListener('beforeunload',before);window.document.addEventListener('visibilitychange',hide);
  return()=>{window.removeEventListener('beforeunload',before);window.document.removeEventListener('visibilitychange',hide);void session.flush();session.detach();};
 },[session]);
 if(!open)return null;
 const unavailable=state.status==='loading'||state.status==='load-error';
 return <aside id="reader-notebook" data-reader-utility="" className="book-notebook" aria-labelledby="reader-notebook-title"
  onCompositionStartCapture={()=>{composing.current=true;}} onCompositionEndCapture={()=>{composing.current=false;}}
  onKeyDown={e=>{if(composing.current||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229){e.stopPropagation();return;}if(e.key==='s'&&(e.metaKey||e.ctrlKey)){e.preventDefault();void session.flush();}else if(e.key==='Escape'){e.stopPropagation();onClose();}}}>
  <NotebookResizeGrip userId={userId}/>
  <header className="notebook-header"><div><p><NotebookPen size={15} aria-hidden="true"/>阅读笔记</p><h2 id="reader-notebook-title" ref={heading} tabIndex={-1}>{libraryDisplayTitle(title)}</h2></div>
   <button type="button" className="notebook-close" aria-label="关闭书籍笔记" onClick={onClose}><X size={19}/></button></header>
  <div className="notebook-scroll">
   {state.status==='loading'&&<p role="status">正在打开这本书的笔记…</p>}
   {state.status==='load-error'&&<div role="alert"><p>{state.message}</p><button type="button" className="notebook-link" onClick={()=>void session.load()}>重新加载</button>{state.markdown&&<pre className="notebook-local-draft">{state.markdown}</pre>}</div>}
   {state.alternates.length>0&&<details className="notebook-conflict"><summary>其他本机草稿（{state.alternates.length}）</summary><p>当前笔记同步后，可逐份恢复。</p>{state.alternates.map(item=><button type="button" key={item.key} disabled={state.status!=='saved'} onClick={()=>session.recover(item.key)}>{item.preview}</button>)}</details>}
   {state.remote&&<div className="notebook-conflict" role="alert"><strong>其他设备也改过这页笔记</strong><p>你的草稿已保留。可以合并两份，或明确选择一份。</p><details><summary>查看另一设备的版本</summary><pre>{state.remote.markdown||'（空白）'}</pre></details><div>{([['merge','合并两份'],['remote','采用另一版本'],['mine','保留本机版本']] as const).map(([key,text])=><button type="button" key={key} onClick={()=>session.resolve(key)}>{text}</button>)}</div>{state.message&&<p>{state.message}</p>}</div>}
   {!unavailable&&<NotebookEditor value={state.markdown} onChange={session.edit}/>}
  </div>
  <footer className="notebook-footer"><span role="status" aria-live="polite">{labels[state.status]}{!state.draftSafe&&state.status!=='saved'?' · 本机草稿未备份，暂勿关闭':''}</span>
   {state.status==='error'&&<button type="button" className="notebook-link" title={state.message} onClick={()=>void session.flush()}>重试保存</button>}
   {quote&&!unavailable&&<button type="button" className="notebook-link" onClick={()=>{const next=[state.markdown,quote.trim()].filter(Boolean).join('\n\n');if(next.length<=notebookLimit){session.edit(next);setQuoteMessage('已插入引文');}else setQuoteMessage('笔记内容过长，未插入引文');}}><Quote size={14}/>插入所选原文</button>}
   {quoteMessage&&<span role="status" className={quoteMessage==='已插入引文'?'sr-only':undefined}>{quoteMessage}</span>}
  </footer>
 </aside>;
}
