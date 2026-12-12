import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {OpenAIProvider,listOpenAIModels} from '@/server/ai/openai.provider';
import {appConfigService} from '@/server/app-config/app-config.service';
import {aiConfigResolver} from '@/server/ai/config-resolver';
import {aiSettingsService} from '@/server/config/ai-settings.service';
import {POST} from '@/app/api/settings/ai/models/route';
import type {AIProviderSettings} from '@/types/ai';

const m=vi.hoisted(()=>({
  disk:'{}',admin:vi.fn(),fetch:vi.fn(),rows:new Map<string,Record<string,unknown>>(),
}));
vi.mock('fs/promises',()=>({default:{mkdir:vi.fn(),access:vi.fn(),readFile:()=>m.disk,writeFile:(_:string,value:string)=>{m.disk=value;}}}));
vi.mock('@/lib/auth',()=>({requireAdmin:m.admin,requireAuth:()=>({email:'user@example.test',workspaceId:'w'})}));
vi.mock('@/lib/crypto',()=>({encrypt:(v:string)=>'encoded:'+v,decrypt:(v:string)=>v.slice(8),maskApiKey:()=> '****',hashSettings:(data:unknown)=>JSON.stringify(data)}));
vi.mock('@/lib/prisma',()=>{
  const aIProviderConfig={
    findUnique:({where}: {where:{workspaceId_providerKey:{providerKey:string}}})=>m.rows.get(where.workspaceId_providerKey.providerKey),
    findFirst:()=>[...m.rows.values()].find(row=>row.isDefault),
    updateMany:()=>m.rows.forEach(r=>r.isDefault=false),
    upsert:({create}:{create:Record<string,unknown>})=>{
      const row={...create,createdAt:new Date(),updatedAt:new Date()};
      m.rows.set(String(create.providerKey),row);return row;
    },
  };
  return {prisma:{aIProviderConfig,$transaction:(cb:(tx:{aIProviderConfig:typeof aIProviderConfig})=>Promise<unknown>)=>cb({aIProviderConfig}),promptTemplate:{findFirst:()=>null}}};
});
const model='gpt-4.1-mini';
const fixture={model,apiKey:'example-key',temperature:.3,maxTokens:8192,timeoutMs:5000,retryCount:0};
beforeEach(()=>{
  m.disk='{}';m.rows.clear();m.fetch.mockReset();m.admin.mockReset();
  m.fetch.mockImplementation(async(url:string)=>url.endsWith('/models')
    ?Response.json({data:[{id:model},{id:model},{id:'gpt-4o-mini-tts'},{id:'text-embedding-3-small'},{id:'gpt-image-1'}]})
    :Response.json({choices:[{message:{content:'{"answer":"解释"}'}}]}));
  vi.stubGlobal('fetch',m.fetch);
});
afterEach(()=>vi.unstubAllGlobals());

it('filters non-chat models, sends credentials only to the official endpoint and sanitizes upstream errors',async()=>{
  expect(await listOpenAIModels(fixture.apiKey)).toEqual([model]);
  expect(m.fetch).toHaveBeenCalledWith('https://api.openai.com/v1/models',expect.objectContaining({redirect:'error',cache:'no-store',headers:{Authorization:'Bearer example-key'}}));
  m.fetch.mockResolvedValueOnce(new Response('SECRET',{status:401}));
  await expect(listOpenAIModels(fixture.apiKey)).rejects.toThrow(/密钥/);
});
it('rejects unauthorized global discovery even with a supplied key',async()=>{
  m.admin.mockRejectedValue(new Error('secret'));
  const response=await POST(new Request('http://localhost',{method:'POST',body:JSON.stringify({scope:'global',apiKey:'secret'})}));
  expect(response.status).toBe(403);expect(await response.text()).not.toContain('secret');expect(m.fetch).not.toHaveBeenCalled();
});
it('resolves global OpenAI, rejects absent model, then switches back without overwriting credentials',async()=>{
  await appConfigService.updateConfig({globalDeepseekApiKey:'deepseek-key',globalDeepseekModel:'deepseek-v4-pro'});
  const admin=await appConfigService.updateConfig({globalAiProvider:'openai',globalOpenaiApiKey:'example-key',globalOpenaiModel:model});
  expect(JSON.stringify(admin)).not.toContain('example-key');
  const resolved=await aiConfigResolver.resolve('w','reader@example.com');
  expect(resolved.providerKey).toBe('openai');
  await resolved.provider.complete({systemPrompt:'return JSON',userPrompt:'sample'});
  const [url,opts]=m.fetch.mock.calls.at(-1)!;
  expect(url).toBe('https://api.openai.com/v1/chat/completions');
  expect(opts.headers.Authorization).toBe('Bearer example-key');
  expect(JSON.parse(opts.body)).toMatchObject({model,response_format:{type:'json_object'},stream:false});
  await expect(appConfigService.updateConfig({globalOpenaiModel:'gpt-4o'})).rejects.toThrow();
  await appConfigService.updateConfig({globalAiProvider:'deepseek'});
  expect((await aiConfigResolver.resolve('w','reader@example.com')).model).toBe('deepseek-v4-pro');
  await appConfigService.updateConfig({globalAiProvider:'openai'});
  expect(await appConfigService.getGlobalAIConfig()).toMatchObject({model,apiKey:'example-key'});
});
it('retains both personal credentials, uses the selected one and ignores an OpenAI endpoint override',async()=>{
  await appConfigService.updateConfig({allowUserAiSettings:true});
  const config={...fixture,isDefault:true,isEnabled:true,providerKey:'deepseek',model:'deepseek-v4-flash',apiKey:'deepseek-key',baseUrl:'https://api.deepseek.com'} as AIProviderSettings;
  await aiSettingsService.saveSettings('w',config);
  await aiSettingsService.saveSettings('w',{...config,...fixture,providerKey:'openai',baseUrl:'https://ignored.example'});
  expect(m.rows.get('openai')?.baseUrl).toBe('https://api.openai.com/v1');
  expect((await aiConfigResolver.resolve('w','user@example.test')).model).toBe(model);
  await aiSettingsService.saveSettings('w',{...config,apiKey:''});
  expect((await aiConfigResolver.resolve('w','user@example.test')).providerKey).toBe('deepseek');
  const res=await POST(new Request('http://localhost',{method:'POST',body:JSON.stringify({scope:'personal'})}));
  expect(await res.json()).toEqual({models:[model],otherModels:expect.arrayContaining(['text-embedding-3-small','gpt-image-1','gpt-4o-mini-tts'])});
  expect(m.fetch.mock.calls.at(-1)![1].headers.Authorization).toBe('Bearer example-key');
});
it('streams plain text with a split UTF-8 codepoint and rejects broken streams',async()=>{
  const provider=new OpenAIProvider(fixture);
  const message='data: {"choices":[{"delta":{"content":"月份"}}]}\r\n\r\n';
  const send=(data:string)=>{
    const bytes=new TextEncoder().encode(data),mid=bytes.indexOf(230)+1;
    return new Response(new ReadableStream({start(c){c.enqueue(bytes.slice(0,mid));c.enqueue(bytes.slice(mid));c.close();}}),{headers:{'content-type':'text/event-stream'}});
  };
  const run=async()=>{let text='';for await(const chunk of provider.stream({systemPrompt:'no JSON',userPrompt:'sample',responseFormat:'text',maxTokens:140}))text+=chunk.content;return text;};
  m.fetch.mockResolvedValueOnce(send(message+'data: [DONE]\n'));
  expect(await run()).toBe('月份');
  const body=JSON.parse(m.fetch.mock.calls[0][1].body);
  expect(body.max_completion_tokens).toBe(140);expect(body.response_format).toBeUndefined();
  m.fetch.mockResolvedValueOnce(send(message));await expect(run()).rejects.toThrow(/中断/);
});

it('exposes the full project catalog, including snapshots, fine-tunes and unfamiliar model names',async()=>{
  const ids=['gpt-5-pro','gpt-5.2-codex','o3-pro','gpt-3.5-turbo','gpt-4o-2024-08-06','chatgpt-4o-latest','future-text-alias','ft:gpt-4o-mini:org:audio:abc'];
  const others=['text-embedding-3-small','gpt-audio','gpt-image-1','dall-e-3','gpt-realtime','tts-1','omni-moderation-latest','whisper-1','gpt-live-1.1'];
  const catalog=()=>Response.json({data:[...ids,...others,...ids].map(id=>({id}))});
  const req=(testModel?:string)=>new Request('http://localhost',{method:'POST',body:JSON.stringify({scope:'global',apiKey:'example-key',testModel})});
  m.fetch.mockResolvedValueOnce(catalog());
  const data=await (await POST(req())).json();
  expect(data.models.sort()).toEqual(ids.sort());
  expect(data.otherModels.sort()).toEqual(others.sort());
  for(const id of ['gpt-image-1','missing']){
    m.fetch.mockResolvedValueOnce(catalog());
    expect((await POST(req(id))).status).toBe(400);
  }
  expect(m.fetch).toHaveBeenCalledTimes(3);
  expect(m.fetch.mock.calls.every(([url])=>url.endsWith('/models'))).toBe(true);
});

it('saves a Responses-only model, routes requests and reads only assistant output, never reasoning',async()=>{
  const pro='gpt-5-pro';
  m.fetch.mockResolvedValueOnce(Response.json({data:[{id:pro}]}));
  await appConfigService.updateConfig({globalAiProvider:'openai',globalOpenaiApiKey:'example-key',globalOpenaiModel:pro});
  const {provider}=await aiConfigResolver.resolve('w','reader@example.test');
  const output=[{type:'reasoning',summary:[{text:'secret'}]},{type:'message',role:'assistant',content:[{type:'output_text',text:'{"answer":"月份"}'}]}];
  m.fetch.mockResolvedValueOnce(Response.json({status:'completed',output,usage:{input_tokens:4,output_tokens:6,total_tokens:10}}));
  const ask={systemPrompt:'Return JSON',userPrompt:'meses',maxTokens:140};
  expect(await provider.complete(ask)).toMatchObject({model:pro,content:'{"answer":"月份"}',usage:{promptTokens:4,completionTokens:6,totalTokens:10}});
  const [url,opts]=m.fetch.mock.calls.at(-1)!;
  expect(url).toBe('https://api.openai.com/v1/responses');
  expect(JSON.parse(opts.body)).toEqual({model:pro,store:false,stream:false,instructions:'Return JSON',input:'meses',max_output_tokens:1024});
  m.fetch.mockResolvedValueOnce(Response.json({status:'incomplete',output}));
  await expect(provider.complete(ask)).rejects.toThrow(/未完成/);
});

it('handles split Responses SSE, ignores non-output events, and requires successful completion',async()=>{
  const provider=new OpenAIProvider({...fixture,model:'gpt-5-codex'});
  const read=async(end:string)=>{
    const events=['event: response.created','data: {"type":"response.created"}','data: {"type":"response.reasoning_summary_text.delta","delta":"secret"}','data: {"type":"response.output_text.delta","delta":"月份"}',end];
    const bytes=new TextEncoder().encode(events.join('\r\n\r\n')+'\r\n\r\n');
    const cut=bytes.indexOf(230)+1;
    m.fetch.mockResolvedValueOnce(new Response(new ReadableStream({start(c){c.enqueue(bytes.slice(0,cut));c.enqueue(bytes.slice(cut));c.close();}}),{headers:{'content-type':'text/event-stream'}}));
    let text='';
    for await(const chunk of provider.stream({systemPrompt:'explain',userPrompt:'meses',responseFormat:'text'}))text+=chunk.content;
    return text;
  };
  expect(await read('data: {"type":"response.completed","response":{"status":"completed"}}')).toBe('月份');
  await expect(read('data: {"type":"response.incomplete"}')).rejects.toThrow(/不完整/);
  await expect(read('data: [DONE]')).rejects.toThrow(/中断/);
  expect(m.fetch.mock.calls[0][0]).toBe('https://api.openai.com/v1/responses');
});
