'use client';
import {useEffect,useMemo,useState} from 'react';
import type {Dictionary} from '@/types/reading-tools';
import {DictionaryLookupCache,identifyDictionaryLookup} from './dictionary-lookup-cache';
import {dictionaryLookupFailure,type DictionaryFailure} from './lookup-session';
import {readingRequest} from './reading-tools';

export function usePopupDictionary({workspaceId,userId,word,sourceLanguage,definitionLanguage}:Parameters<typeof identifyDictionaryLookup>[0],readerCache?:DictionaryLookupCache){
 const [ownCache]=useState(()=>readerCache??new DictionaryLookupCache());
 const cache=readerCache??ownCache;
 const [retryCount,setRetryCount]=useState(0);
 const lookup=useMemo(()=>identifyDictionaryLookup({workspaceId,userId,word,sourceLanguage,definitionLanguage}),[workspaceId,userId,word,sourceLanguage,definitionLanguage]);
 // Capture the hit at selection time: the first commit already has the matching
 // definition/IPA, and expiration elsewhere won't clear a currently open popup.
 const request=useMemo(()=>({lookup,hit:cache.peek(lookup),retryCount}),[lookup,cache,retryCount]);
 const [settled,setSettled]=useState<{request:typeof request;entry?:Dictionary;failure?:DictionaryFailure}|null>(null);
 useEffect(()=>{
  const {headword,sourceLanguage,definitionLanguage}=request.lookup;
  if(!headword||request.hit)return;
  const c=new AbortController();
  const params=new URLSearchParams({word:headword,language:sourceLanguage,definitionLanguage});
  if(sourceLanguage==='en')params.set('includeWordPartsOnMiss','1');
  void readingRequest('/api/dictionary?'+params,{signal:c.signal})
   .then((entry:Dictionary)=>{
    if(c.signal.aborted)return;
    setSettled(cache.acceptResponse(request.lookup,entry)
     ?{request,entry}
     :{request,failure:{message:'本站词库返回的词条不匹配，请重试。',retryable:true}});
   })
   .catch(error=>{if(!c.signal.aborted)setSettled({request,failure:dictionaryLookupFailure(error)});});
  return()=>c.abort();
 },[request,cache]);
 const current=settled?.request===request?settled:null;
 return {dictionary:request.hit??current?.entry,failure:current?.failure,pending:Boolean(word&&!request.hit&&!current),
  retryDictionary:()=>setRetryCount(n=>n+1),headword:lookup.headword,lookupKey:lookup.key};
}
