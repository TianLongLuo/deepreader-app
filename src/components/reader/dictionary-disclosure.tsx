'use client';
import {useEffect,useState,type ReactNode} from 'react';

/** Mount keyed by account, not word or book. Storage is optional, never a lookup dependency. */
export default function DictionaryDisclosure({userId,summary,children}:{userId:string;summary:ReactNode;children:ReactNode}){
 const key=`deepreader:dictionary-expanded:${userId}`;
 const [open,setOpen]=useState(true);
 useEffect(()=>{
  try{setOpen(window.localStorage.getItem(key)!=='false');}catch{/* Keep the usable default when storage is blocked. */}
 },[key]);
 return <details className="mt-3 text-sm" open={open}><summary className="cursor-pointer text-muted-foreground" onClick={event=>{
  // The native toggle event is deferred and may be lost if the floating panel
  // closes immediately. Record the pointer or keyboard activation now.
  event.preventDefault();
  const next=!open;
  setOpen(next);
  try{window.localStorage.setItem(key,String(next));}catch{/* Session interaction still works. */}
 }}>{summary}</summary>{children}</details>;
}
