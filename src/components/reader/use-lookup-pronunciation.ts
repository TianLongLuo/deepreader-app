'use client';

import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {speakInBrowser,type SourceLanguage} from './language-tools';
import {fetchWordClip,playWordClip} from './word-audio-playback';

export type LookupPronunciation = {
 automatic:boolean;
 setAutomatic:(enabled:boolean)=>void;
 play:(word:string,language:SourceLanguage,audioUrl?:string)=>void;
 notice:string;
};

export function useLookupPronunciation(automatic:boolean){
 const enabled=useRef(automatic);
 const current=useRef<AbortController|null>(null);
 // Only keep recently prepared single-word audio in this mounted reader.
 const clips=useRef(new Map<string,Blob>());
 const [notice,setNotice]=useState('');
 const stop=useCallback(()=>{
  const request=current.current;current.current=null;request?.abort();
 },[]);
 useLayoutEffect(()=>{
  if(enabled.current&&!automatic)stop();
  enabled.current=automatic;
 },[automatic,stop]);
 useEffect(()=>stop,[stop]);

 const play=useCallback(async(input:string,language:SourceLanguage,audioUrl?:string)=>{
  stop();setNotice('');
  const word=input.trim().normalize('NFC');
  if(!word)return;
  const controller=new AbortController(),signal=controller.signal;
  current.current=controller;
  const key=language+':'+word;
  const cache=clips.current;
  try{
   // A previous automatic attempt may have prepared audio but lost browser
   // user activation. Replay that audio immediately inside this click.
   const cached=cache.get(key);
   if(cached){
    cache.delete(key);cache.set(key,cached);
    try{await playWordClip(cached,signal);return;}
    catch(error){
     if(signal.aborted||isErrorNamed(error,'NotAllowedError'))throw error;
     cache.delete(key);
    }
   }
   if(audioUrl){
    try{await playWordClip(audioUrl,signal);return;}
    catch{signal.throwIfAborted();}
   }
   try{await speakInBrowser(word,language,signal);return;}
   catch(error){
    if(signal.aborted||isErrorNamed(error,'AbortError'))return;
   }
   const blob=await fetchWordClip(word,language,signal);
   signal.throwIfAborted();
   cache.set(key,blob);
   if(cache.size>16)cache.delete(cache.keys().next().value!);
   await playWordClip(blob,signal);
  }catch(error){
   if(!signal.aborted&&current.current===controller){
    setNotice(isErrorNamed(error,'NotAllowedError')?'浏览器暂停了播放，请点喇叭发音。':'这次发音没有播放成功，请点喇叭重试。');
   }
  }finally{if(current.current===controller)current.current=null;}
 },[stop]);
 const onLookup=useCallback((word:string,language:SourceLanguage)=>{
  if(enabled.current)void play(word,language);
  else{stop();setNotice('');}
 },[play,stop]);
 return {notice,play,stop,onLookup};
}

function isErrorNamed(error:unknown,name:string){
 return !!error&&typeof error==='object'&&'name' in error&&error.name===name;
}
