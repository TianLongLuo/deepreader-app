'use client';
import {useCallback,useSyncExternalStore} from 'react';

type Choice='unset'|'on'|'off';
const changeEvent='deepreader:bilingual-preference';
const fallback=new Map<string,Choice>();
const initial=():Choice=>'unset';
export function useBilingualPreference(userId:string,documentId:string){
  const key='deepreader:bilingual:'+JSON.stringify([userId,documentId]);
  const read=useCallback(():Choice=>{
    if(fallback.has(key))return fallback.get(key)!;
    try{const v=window.localStorage.getItem(key);return v==='on'||v==='off'?v:'unset';}catch{return 'unset';}
  },[key]);
  const subscribe=useCallback((notify:()=>void)=>{
    const update=(e:StorageEvent)=>{if(e.key===key||e.key===null){fallback.delete(key);notify();}};
    const local=(e:Event)=>{if((e as CustomEvent<string>).detail===key)notify();};
    window.addEventListener('storage',update);window.addEventListener(changeEvent,local);
    return ()=>{window.removeEventListener('storage',update);window.removeEventListener(changeEvent,local);};
  },[key]);
  const choice=useSyncExternalStore(subscribe,read,initial);
  const choose=useCallback((on:boolean)=>{
    const v=on?'on':'off';
    try{window.localStorage.setItem(key,v);fallback.delete(key);}catch{fallback.set(key,v);}
    window.dispatchEvent(new CustomEvent(changeEvent,{detail:key}));
  },[key]);
  return {choice,choose};
}
