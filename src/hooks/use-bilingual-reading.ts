'use client';
import {useCallback, useEffect, useRef, useState, type RefObject} from 'react';
import {clearBilingualTranslations} from '@/components/reader/bilingual-surface';
import {createBilingualViewport, type BilingualStatus} from './bilingual-viewport';

export type BilingualReadingInput = {
  root: RefObject<HTMLElement|null>;
  documentId: string;
  userId: string;
  language: 'en'|'es';
  enabled: boolean;
  ready: boolean;
  revision?: string|number;
  aiEpoch?: string|number;
  subscribeGeometry?: (refresh:()=>void)=>()=>void;
};

export function useBilingualReading({root,documentId,userId,language,enabled,ready,revision,aiEpoch,subscribeGeometry}: BilingualReadingInput) {
  const [status,setStatus] = useState<BilingualStatus>('idle');
  const driver = useRef<ReturnType<typeof createBilingualViewport>|null>(null);
  const memory = useRef({scope:'',values:new Map<string,string>()});
  const scope = JSON.stringify([userId,documentId,language,aiEpoch]);
  useEffect(()=>{
    if (memory.current.scope!==scope) memory.current = {scope,values:new Map()};
    const element = root.current;
    if (!enabled || !element) return;
    const viewport = createBilingualViewport({root:element,documentId,language,cache:memory.current.values,status:setStatus});
    driver.current = viewport;
    return ()=>{
      driver.current = null; viewport.dispose();
      clearBilingualTranslations(element);
    };
  },[root,documentId,language,scope,enabled]);

  useEffect(()=>{driver.current?.setReady(ready);},[root,enabled,ready,revision,scope]);
  useEffect(()=>{
    if (enabled) return subscribeGeometry?.(()=>driver.current?.schedule());
  },[subscribeGeometry,enabled]);
  const retry = useCallback(()=>driver.current?.retry(),[]);
  return {status: enabled && ready ? status : 'idle' as const, retry};
}
