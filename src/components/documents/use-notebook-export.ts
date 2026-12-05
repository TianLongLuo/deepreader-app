'use client';

import {useRef,useState} from 'react';

/** Download only after the server confirms an authenticated, non-empty ZIP. */
export function useNotebookExport(){
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failure,setFailure]=useState(false);
 const locked=useRef(false);
 async function download(documentId?:string){
  if(locked.current)return;locked.current=true;
  setBusy(true);setFailure(false);setNotice('正在打包笔记…');
  try{
   const url='/api/notes/export'+(documentId?'?documentId='+encodeURIComponent(documentId):'');
   const res=await fetch(url,{cache:'no-store',credentials:'same-origin'});
   if(res.status===204){setNotice('还没有可导出的笔记。');return;}
   if(!res.ok){const error=await res.json().catch(()=>null);throw new Error(res.status===401?'请重新登录后导出笔记。':error?.error||'导出未完成，请重试。');}
   if(!res.headers.get('content-type')?.startsWith('application/zip'))throw new Error('未收到笔记文件，请重新登录后重试。');
   const href=URL.createObjectURL(await res.blob()),link=document.createElement('a');
   link.href=href;link.download=documentId?'deepreader-book-notes.zip':'deepreader-notes.zip';link.hidden=true;
   document.body.appendChild(link);try{link.click();}finally{link.remove();window.setTimeout(()=>URL.revokeObjectURL(href),60_000);}
   setNotice('已生成 Markdown 笔记压缩包。');
  }catch(error){setFailure(true);setNotice(error instanceof Error?error.message:'导出未完成，请重试。');}
  finally{locked.current=false;setBusy(false);}
 }
 return {busy,notice,failure,download};
}
