import type { AICompletionRequest, AICompletionResponse, AIProviderInterface } from '@/types/ai';
import { abortableDelay } from '@/server/reading-assistant/cancellation';

export const OPENAI_URL = 'https://api.openai.com/v1';
export class OpenAIInputError extends Error {}
// /models also lists embeddings, image, realtime and Responses-only models.
// Use only text model families compatible with this reader's Chat Completions path.
export function isChatModel(id: unknown): id is string {
  if (typeof id !== 'string' || id.length > 200 || !/^[a-zA-Z0-9_.:-]+$/.test(id)) return false;
  const base = id.startsWith('ft:') ? id.split(':')[1] : id;
  return /^(?:gpt-4(?:o|\.1|\.5)?|gpt-5(?:\.\d+)?|o[134])(?:-|$)/.test(base)
    && !/(?:audio|realtime|transcribe|tts|image|search|instruct|codex|computer-use|deep-research|moderation|embedding|pro(?:-|$)|preview-o1|^o1-(?:mini|preview))/.test(base);
}
function auth(key:string) {
  if (!key.trim() || /\s/.test(key.trim())) throw new OpenAIInputError('请填写有效的 OpenAI API Key');
  return { Authorization: 'Bearer '+key.trim() };
}
function failure(status:number) {
  if (status===401 || status===403) return 'OpenAI 密钥或项目权限不足，请检查密钥和模型访问权限。';
  if (status===429) return 'OpenAI 额度不足或请求过快，请检查额度后重试。';
  if (status===400 || status===404) return '该模型不支持当前阅读请求，请刷新列表并选择其他对话模型。';
  return 'OpenAI 暂时不可用，请稍后重试。';
}
export async function listOpenAIModels(key:string, signal?:AbortSignal) {
  try {
    const timeout=AbortSignal.timeout(12000);
    const r=await fetch(OPENAI_URL+'/models',{headers:auth(key),cache:'no-store',redirect:'error',
      signal:signal?AbortSignal.any([signal,timeout]):timeout});
    if(!r.ok) { await r.body?.cancel(); throw new OpenAIInputError(failure(r.status)); }
    const data:unknown=(await r.json())?.data;
    if(!Array.isArray(data)) throw new Error();
    const ids=[...new Set<string>(data.map(row=>row?.id).filter(isChatModel))].sort((a,b)=>b.localeCompare(a,'en',{numeric:true}));
    if(!ids.length) throw new OpenAIInputError('此密钥下未找到适用于阅读的对话模型。');
    return ids;
  } catch(e) {
    if(e instanceof OpenAIInputError) throw e;
    throw new OpenAIInputError('读取 OpenAI 模型失败，请检查网络后重试。');
  }
}
export async function verifyOpenAIModel(key:string,model:string) {
  if(!isChatModel(model) || !(await listOpenAIModels(key)).includes(model))
    throw new OpenAIInputError('当前密钥未列出此模型，请刷新列表并重新选择。');
}

type Config={apiKey:string;model:string;maxTokens:number;timeoutMs:number;retryCount:number;temperature:number};
export class OpenAIProvider implements AIProviderInterface {
  constructor(private config:Config) {
    if(!isChatModel(config.model)) throw new OpenAIInputError('请选择 OpenAI 对话模型。');
  }

  private async send(request:AICompletionRequest,stream:boolean) {
    const {model,apiKey,timeoutMs,retryCount}=this.config;
    const family=model.startsWith('ft:')?model.split(':')[1]:model;
    const reasoning=/^(gpt-5|o\d)/.test(family);
    const json=request.responseFormat!=='text' && /json/i.test(request.systemPrompt+request.userPrompt);
    const limit=Math.min(request.maxTokens??this.config.maxTokens,/^gpt-4(-|$)/.test(family)?4096:16384);
    const body=JSON.stringify({
      model,stream,store:false,
      messages:[{role:'system',content:request.systemPrompt},{role:'user',content:request.userPrompt}],
      max_completion_tokens:reasoning?Math.max(1024,limit):limit,
      ...(!reasoning?{temperature:request.temperature??this.config.temperature}:{}),
      ...(json&&!/^gpt-4(?:$|-0)/.test(family)?{response_format:{type:'json_object'}}:{}),
    });
    const timeout=AbortSignal.timeout(timeoutMs);
    const signal=request.signal?AbortSignal.any([request.signal,timeout]):timeout;
    for(let i=0;;i++){
      signal.throwIfAborted();
      const r=await fetch(OPENAI_URL+'/chat/completions',{method:'POST',redirect:'error',cache:'no-store',
        headers:{...auth(apiKey),'Content-Type':'application/json'},body,signal});
      if(r.ok)return r;
      await r.body?.cancel();
      if(r.status<500 || i>=Math.min(2,retryCount)) throw new OpenAIInputError(failure(r.status));
      await abortableDelay(500*2**i,signal);
    }
  }

  async complete(request:AICompletionRequest):Promise<AICompletionResponse>{
    const start=Date.now();
    const r=await this.send(request,false);
    const result=await r.json().catch(()=>null);
    const choice=result?.choices?.[0];
    const content=choice?.message?.content;
    if(typeof content!=='string'||!content.trim()||choice.finish_reason==='length'||choice.finish_reason==='content_filter')
      throw new Error('OpenAI 未返回完整内容，请换用其他模型或缩短选文。');
    return {content,model:result.model||this.config.model,provider:'openai',latencyMs:Date.now()-start,
      usage:result.usage?{promptTokens:result.usage.prompt_tokens,completionTokens:result.usage.completion_tokens,totalTokens:result.usage.total_tokens}:undefined};
  }

  async *stream(request:AICompletionRequest){
    const res=await this.send(request,true);
    if(!res.body||!res.headers.get('content-type')?.includes('text/event-stream')) throw new Error('OpenAI 未返回流式内容。');
    const reader=res.body.getReader(),decoder=new TextDecoder();
    let pending='',hasContent=false;
    try{
      for(;;){
        request.signal?.throwIfAborted();
        const {done,value}=await reader.read();
        pending+=decoder.decode(value,{stream:!done});
        const lines=pending.split(/\r?\n/);
        pending=done?'':lines.pop()!;
        for(const line of lines){
          if(!line.startsWith('data:'))continue;
          const raw=line.slice(5).trim();
          if(raw==='[DONE]'&&hasContent)return;
          let message;
          try{message=JSON.parse(raw);}catch{throw new Error('OpenAI 响应格式异常。');}
          const choice=message.choices?.[0];
          if(message.error || choice?.finish_reason==='length'||choice?.finish_reason==='content_filter')
            throw new Error('OpenAI 返回的内容不完整，请重试。');
          const content=choice?.delta?.content;
          if(typeof content==='string'&&content){hasContent=true;yield {content};}
        }
        if(done)throw new Error('OpenAI 响应中断，请重试。');
      }
    } finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  }

  async testConnection(){
    const start=Date.now();
    try{
      const r=await this.complete({systemPrompt:'Return only JSON: {"ok":true}',userPrompt:'Return the requested JSON.',maxTokens:32});
      if(JSON.parse(r.content).ok!==true)throw new Error();
      return {success:true,message:this.config.model+' 连接正常',latencyMs:Date.now()-start};
    }catch(e){return {success:false,message:e instanceof OpenAIInputError?e.message:'模型测试失败，请更换模型或稍后重试。',latencyMs:Date.now()-start};}
  }
}
