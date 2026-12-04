'use client';

import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {speakInBrowser,type SourceLanguage} from './language-tools';

export type LookupPronunciation = {
 automatic:boolean;
 setAutomatic:(enabled:boolean)=>void;
 play:(word:string,language:SourceLanguage,audioUrl?:string)=>void;
 notice:string;
};

/** Keep a single owned playback across the lookup gesture and its floating panel. */
export function useLookupPronunciation(automatic:boolean){
 const enabled=useRef(automatic);
 const current=useRef<{controller:AbortController;audio?:HTMLAudioElement}|null>(null);
 const [notice,setNotice]=useState('');
 const stop=useCallback(()=>{
  const request=current.current;current.current=null;
  request?.controller.abort();request?.audio?.pause();
 },[]);
 useLayoutEffect(()=>{
  if(enabled.current&&!automatic)stop();
  enabled.current=automatic;
 },[automatic,stop]);
 useEffect(()=>stop,[stop]);

 const play=useCallback(async(word:string,language:SourceLanguage,audioUrl?:string)=>{
  stop();setNotice('');
  if(!word.trim())return;
  const request:{controller:AbortController;audio?:HTMLAudioElement}={controller:new AbortController()};
  current.current=request;
  const signal=request.controller.signal;
  try{
   if(audioUrl){
    try{
     request.audio=new Audio(audioUrl);await request.audio.play();return;
    }catch{if(signal.aborted)return;}
   }
   await speakInBrowser(word,language,signal);
  }catch{
   if(current.current===request&&!signal.aborted)setNotice('发音暂不可用。请点喇叭重试，或检查设备语音设置。');
  }
 },[stop]);

 const onLookup=useCallback((word:string,language:SourceLanguage)=>{
  // Start in the click/tap handler, not after the dictionary fetch or render.
  if(enabled.current)void play(word,language);
  else{stop();setNotice('');}
 },[play,stop]);
 return {notice,play,stop,onLookup};
}
