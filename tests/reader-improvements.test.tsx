// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {EpubCFI} from 'epubjs';
import {currentChapter} from '@/components/reader/current-chapter';
import {collectMeaningSources} from '@/components/reader/meaning-text-source';
import {paintMeaningHighlights,clearMeaningHighlights} from '@/components/reader/meaning-group-highlights';
import ReadingTools from '@/components/reader/reading-tools';
import AISettingsForm from '@/components/settings/ai-settings-form';

afterEach(()=>{cleanup();vi.unstubAllGlobals();document.body.innerHTML='';localStorage.clear();});
it('matches actual CFI and decoded anchors, not the last or prefetched section',()=>{
  document.body.innerHTML='<p>Before</p><h2 id="dos más">Second</h2><p>After</p><p id="three">Third</p>';
  const items=['chap','chap#dos%20m%C3%A1s','chap#three','next'].map(href=>({href}));
  const cfiFromRange=(r:Range)=>new EpubCFI(r,'/6/4').toString();
  for(const [i,expected] of [0,1,1,2].entries()){
    const r=document.createRange();r.setStart(document.body.children[i].firstChild!,1);r.collapse(true);
    expect(currentChapter(items,cfiFromRange(r),[{document,cfiFromRange}],p=>p==='chap'?1:2)).toBe(items[expected]);
  }
});
it('switches quiet styles without inserting markers or leaving verb color behind',()=>{
  document.body.innerHTML='<p>We walk home</p>';
  const source=collectMeaningSources(document.body)[0];
  const groups=[{start:0,end:2,text:'We'},{start:3,end:7,text:'walk'},{start:8,end:12,text:'home'}];
  const entries=[{source,offset:0,result:{text:source.text,groups,verbs:[groups[1]]}}];
  const highlights=new Map();
  vi.stubGlobal('CSS',{highlights});vi.stubGlobal('Highlight',class {});
  paintMeaningHighlights(document,entries,'light',false,'color');
  expect(highlights.has('reader-meaning-verb')).toBe(true);
  for(const mode of ['mono','underline'] as const){
    paintMeaningHighlights(document,entries,'dark',false,mode);
    expect(highlights.size).toBe(2);
    const css=document.querySelector('[data-reader-meaning-style]')!.textContent;
    expect(css).not.toContain('background-color');
    expect(css).toContain(mode==='mono'?'#b5b5b5':'underline dotted');
    expect(document.body.innerHTML).toBe('<p>We walk home</p>');
  }
  clearMeaningHighlights(document);
});
it('keeps two turns visible once, preserves history and clears it on a new excerpt',async()=>{
  const calls:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',async(_url:string,init:RequestInit)=>{
    calls.push(JSON.parse(String(init.body)));
    const requestId='reply-'+calls.length;
    return new Response([{type:'start',requestId,cached:false},{type:'complete',requestId,value:{answer:'解释'+calls.length,citations:[]}}].map(e=>JSON.stringify(e)).join('\n')+'\n',{headers:{'Content-Type':'application/x-ndjson'}});
  });
  const props={documentId:'doc',selection:{text:'They went home.',location:'loc'},entries:[],embedded:true,open:true,onClose:vi.fn(),onOpen:vi.fn(),onJump:vi.fn(),onSave:vi.fn(),onDelete:vi.fn(),onQuote:vi.fn(),onRestoreSelection:vi.fn()};
  const view=render(<ReadingTools {...props}/>);
  const box=screen.getByLabelText('继续追问');
  for(const i of [1,2]){
    fireEvent.change(box,{target:{value:'问题'+i}});
    fireEvent.keyDown(box,{key:'Enter',shiftKey:true});expect(calls).toHaveLength(i-1);
    fireEvent.keyDown(box,{key:'Enter'});await screen.findByText('解释'+i);
  }
  expect(calls[1].history).toEqual([{role:'user',content:'问题1'},{role:'assistant',content:'解释1'}]);
  expect(screen.getAllByText('解释1')).toHaveLength(1);
  view.rerender(<ReadingTools {...props} selection={{text:'New.',location:'new'}}/>);
  expect(screen.queryByText('解释1')).toBeNull();
});
it('loads model options from the supplied key, switches providers and does not save a secret in browser storage',async()=>{
  const post=vi.fn(async(url:string,init:RequestInit)=>{
    const data=JSON.parse(String(init.body));
    return Response.json(url.endsWith('/models')?{models:['gpt-4.1-mini']}:{providerKey:data.providerKey,model:data.model,maskedApiKeyPreview:'masked'});
  });
  vi.stubGlobal('fetch',post);
  render(<AISettingsForm initialData={{model:'existing'}} userId="reader"/>);
  fireEvent.click(screen.getByRole('button',{name:'OpenAI'}));
  fireEvent.change(screen.getByLabelText('OpenAI API Key'),{target:{value:'demo-only-key'}});
  await screen.findByRole('option',{name:'gpt-4.1-mini'},{timeout:3000});
  fireEvent.change(screen.getByLabelText('对话模型'),{target:{value:'gpt-4.1-mini'}});
  fireEvent.click(screen.getByText('保存并启用 OpenAI'));
  await waitFor(()=>expect(screen.getByText('个人配置 · gpt-4.1-mini')).toBeTruthy());
  expect(JSON.parse(String(post.mock.calls[1][1].body))).toMatchObject({providerKey:'openai',model:'gpt-4.1-mini',isDefault:true});
  fireEvent.click(screen.getByRole('button',{name:'DeepSeek'}));
  expect(screen.getByDisplayValue('existing')).toBeTruthy();
  expect(JSON.stringify({...localStorage})).not.toContain('demo-only-key');
});

it('searches all OpenAI model families and prevents activating a hidden or specialized model',async()=>{
  const post=vi.fn(async()=>Response.json({models:['gpt-4.1','gpt-5-pro'],otherModels:['gpt-image-1']}));
  vi.stubGlobal('fetch',post);
  render(<AISettingsForm initialData={{providerKey:'openai'}} saved={{deepseek:{},openai:{model:'gpt-4.1',maskedApiKeyPreview:'masked'}}} userId="reader"/>);
  const search=await screen.findByLabelText('搜索 OpenAI 模型');
  const save=screen.getByRole('button',{name:'保存并启用 OpenAI'}) as HTMLButtonElement;
  expect(screen.getByText(/共 3 个模型 · 2 个阅读候选/)).toBeTruthy();
  fireEvent.change(search,{target:{value:'image'}});
  expect((screen.getByRole('option',{name:'gpt-image-1'}) as HTMLOptionElement).disabled).toBe(true);
  expect(save.disabled).toBe(true);
  fireEvent.change(search,{target:{value:'PRO'}});
  expect(screen.getByText('匹配 1 / 3 个模型')).toBeTruthy();
  expect(screen.queryByRole('option',{name:'gpt-4.1'})).toBeNull();
  fireEvent.change(screen.getByLabelText('对话模型'),{target:{value:'gpt-5-pro'}});
  expect(screen.getByDisplayValue('gpt-5-pro')).toBeTruthy();
  expect(save.disabled).toBe(false);
  expect(post).toHaveBeenCalledTimes(1);
});
