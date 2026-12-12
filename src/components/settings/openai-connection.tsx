'use client';

import {useEffect, useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';

type Props={
  scope:'personal'|'global';
  preview?:string|null;
  savedModel?:string;
  disabled:boolean;
  onSave:(model:string, key:string, done:()=>void)=>void;
  onClear?:()=>void;
};

export default function OpenAIConnection({scope,preview,savedModel,disabled,onSave,onClear}:Props){
  const [apiKey,setKey]=useState('');
  const [revision,refresh]=useState(0);
  const [models,setModels]=useState<string[]>([]);
  const [model,select]=useState(savedModel||'');
  const [loading,setLoading]=useState(false);
  const [testing,setTesting]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const key=apiKey.trim();
  const enabled=Boolean(key||preview);

  useEffect(()=>{
    if(!enabled)return;
    const controller=new AbortController();
    const {signal}=controller;
    const timer=setTimeout(async()=>{
      setLoading(true);
      try{
        const r=await fetch('/api/settings/ai/models',{method:'POST',signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify({scope,apiKey:key||undefined})});
        const data=await r.json();
        if(signal.aborted)return;
        if(!r.ok||!data.models?.length)throw new Error(data.error||'没有可选的对话模型');
        setModels(data.models);
        select(old=>data.models.includes(old)?old:savedModel&&data.models.includes(savedModel)?savedModel:'');
        setError('');
      }catch(e){
        if(!signal.aborted){setModels([]);setError(e instanceof Error?e.message:'读取失败，请重试');}
      }finally{if(!signal.aborted)setLoading(false);}
    },key?550:0);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[enabled,key,preview,revision,scope,savedModel]);

  async function test(){
    setTesting(true);setMessage('');setError('');
    try{
      const r=await fetch('/api/settings/ai/models',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({scope,apiKey:key||undefined,testModel:model})});
      const result=await r.json();
      if(!r.ok||!result.success)setError(result.message||result.error||'连接失败');
      else setMessage(result.message+' · '+result.latencyMs+' ms');
    }catch{setError('网络异常，请重试。');}finally{setTesting(false);}
  }
  const locked=disabled||testing;
  const ready=!locked&&!loading&&models.includes(model);
  return <div className="space-y-4">
    <label className="block space-y-2 text-sm font-medium">
      <span>OpenAI API Key</span>
      <Input type="password" autoComplete="off" disabled={locked} placeholder={preview||'sk-…'}
        value={apiKey} onChange={e=>{
          const next=e.target.value;
          if(next.trim()!==key){setModels([]);select('');setMessage('');setError('');setLoading(Boolean(next.trim()||preview));}
          setKey(next);
        }}/>
    </label>
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={'models-'+scope} className="text-sm font-medium">对话模型</label>
        <button type="button" disabled={!enabled||locked||loading} onClick={()=>{setError('');setLoading(true);refresh(n=>n+1);}}
          className="flex min-h-9 items-center gap-1.5 text-xs text-primary disabled:opacity-50">
          <RefreshCw size={13}/>{loading?'读取中…':'刷新列表'}
        </button>
      </div>
      <select id={'models-'+scope} className="h-11 w-full rounded-xl border border-border bg-card px-3 text-sm" disabled={locked||loading||!models.length}
        value={models.includes(model)?model:''} onChange={e=>{select(e.target.value);setMessage('');setError('');}}>
        <option value="">{!enabled?'输入密钥后自动读取':loading?'正在读取模型…':'请选择对话模型'}</option>
        {models.map(id=><option key={id} value={id}>{id}</option>)}
      </select>
      <p className="text-xs leading-relaxed text-muted-foreground">只列出适合文本对话的候选模型。测试连接会发送一条简短请求，不含书籍内容。</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button disabled={!ready} onClick={()=>onSave(model,key,()=>{setKey('');setMessage('已保存 · '+model);setError('');})}>保存并启用 OpenAI</Button>
      <Button variant="outline" disabled={!ready} onClick={test}>{testing?'测试中…':'测试连接'}</Button>
      {preview&&onClear&&<Button disabled={locked} variant="ghost" onClick={onClear}>清除密钥</Button>}
    </div>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {message&&<p role="status" className="text-sm text-muted-foreground">{message}</p>}
  </div>;
}
