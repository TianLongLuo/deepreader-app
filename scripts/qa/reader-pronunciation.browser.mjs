/**
 * Local fixture only. Start: node scripts/qa/reader-streaming.mjs --port 3018
 * Then: node scripts/qa/reader-pronunciation.browser.mjs
 * Override READER_QA_BASE or PLAYWRIGHT_PATH if needed. Chrome creates a temporary profile;
 * media actually decodes/plays, but the headless browser process mutes its output.
 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const base=new URL(process.env.READER_QA_BASE||'http://127.0.0.1:3018');
assert.ok(base.protocol==='http:'&&base.hostname==='127.0.0.1'&&!base.username&&!base.password,'Local HTTP fixture required');
const sampleText='Petunia walked to the station. The violet opened in the morning.';
const durations={petunia:.55,station:.70,violet:.85,morning:2.50};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const gate=()=>{let release;const wait=new Promise(r=>{release=r;});return {wait,release};};
function wav(seconds){
  const hz=8000,samples=Math.round(hz*seconds),pcm=samples*2,b=Buffer.alloc(44+pcm);
  b.write('RIFF',0);b.writeUInt32LE(36+pcm,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(hz,24);b.writeUInt32LE(hz*2,28);
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(pcm,40);
  for(let i=0;i<samples;i++)b.writeInt16LE(Math.round(1200*Math.sin(2*Math.PI*220*i/hz)),44+i*2);
  return b;
}
async function waitFor(check,msg,ms=10000){
  const end=Date.now()+ms;do{if(await check())return;await sleep(35);}while(Date.now()<end);throw Error(msg);
}
async function clickWord(page,word){
  const point=await page.evaluate(word=>{
    for(const el of document.querySelectorAll('[data-pdf-selection-key]')){
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      for(let node;(node=walker.nextNode());){
        const i=node.data.indexOf(word);if(i<0)continue;
        const range=document.createRange();range.setStart(node,i);range.setEnd(node,i+word.length);
        for(const rect of range.getClientRects()){
          const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
          if(x>0&&y>0&&x<innerWidth&&y<innerHeight&&el.contains(document.elementFromPoint(x,y)))return {x,y};
        }
      }
    }
  },word);
  assert.ok(point,'No unobstructed fixture token: '+word);
  await page.mouse.click(point.x,point.y);
  await page.locator('[data-study-panel]').getByRole('heading',{name:word,exact:true}).waitFor();
}
async function run(browser,{automatic,speech}){
  const ctx=await browser.newContext({viewport:{width:1320,height:900},reducedMotion:'reduce',serviceWorkers:'block',
    userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    storageState:{cookies:[],origins:[{origin:base.origin,localStorage:[{name:'deepreader-reading:fixture-reader',value:JSON.stringify({
      version:1,preferences:{flow:'paginated',semanticFlip:false,autoPronounce:automatic,targets:{en:'en',es:'en'}}})}]}]}});
  const requests=[],errors=[],holds=new Map(),settled=new Set();
  try {
    await ctx.addInitScript(({speech})=>{
      Object.defineProperty(navigator,'platform',{configurable:true,value:'Win32'});
      Object.defineProperty(window,'speechSynthesis',{configurable:true,value:speech==='missing'?undefined:{
        getVoices:()=>[],cancel(){},speak(utterance){queueMicrotask(()=>utterance.onerror?.({error:'synthesis-failed'}));}}});
      // Observe native media only: never replace play/paused/time progression with a stub.
      const observed=new Set(),events=[];window.__pronunciationQA={observed,events};
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...args){
        if(!observed.has(this)){
          observed.add(this);
          for(const type of ['playing','timeupdate','ended','pause'])this.addEventListener(type,()=>{
            events.push({type,duration:this.duration,at:this.currentTime});
          });
        }
        return play.apply(this,args);
      };
    },{speech});
    await ctx.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==base.origin)return route.abort();
      if(u.pathname.endsWith('/text'))return route.fulfill({json:{pageCount:3,
        paragraphs:Array.from({length:42},(_,i)=>({id:'p'+i,orderIndex:i,pageNumber:1+Math.floor(i/14),text:sampleText}))}});
      if(u.pathname!=='/api/pronunciation')return route.continue();
      const reqBody=req.postDataJSON();
      const word=String(reqBody?.word).toLowerCase();
      requests.push({method:req.method(),word,language:reqBody?.sourceLanguage});
      if(req.method()!=='POST'||reqBody?.sourceLanguage!=='en'||!Object.hasOwn(durations,word)){
        errors.push('Unexpected pronunciation request: '+JSON.stringify(reqBody));return route.fulfill({status:400});
      }
      const held=holds.get(word);if(held)await held.wait;
      try{await route.fulfill({contentType:'audio/wav',body:wav(durations[word])});}
      catch(e){if(!held)throw e;} // An obsolete held request may be canceled before fulfillment.
      finally{if(held)settled.add(word);}
    });
    const page=await ctx.newPage();page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    const panel=page.locator('[data-study-panel]');
    const speaker=panel.getByRole('button',{name:'朗读单词',exact:true});
    const close=async()=>{await panel.getByRole('button',{name:'关闭学习面板',exact:true}).click();await panel.waitFor({state:'hidden'});};
    const events=()=>page.evaluate(()=>window.__pronunciationQA.events);
    const match=(e,word)=>Math.abs(e.duration-durations[word])<.02;
    const played=async(word,type)=>waitFor(async()=>(await events()).some(e=>match(e,word)&&e.type===type&&(type==='playing'||e.at>.1)),word+': no decoded '+type+' event');
    const stopped=()=>page.evaluate(()=>[...window.__pronunciationQA.observed].every(m=>m.ended||m.paused));
    const requested=word=>waitFor(()=>requests.some(r=>r.word===word),word+': no POST /api/pronunciation');
    await page.goto(base.origin+'/?kind=pdf&lang=en&case=pronunciation-'+speech+'-'+automatic);
    await page.waitForSelector('[data-reading-phase="ready"]');
    await page.locator('[data-pdf-selection-key]').first().waitFor();
    await clickWord(page,'Petunia');
    if(!automatic){
      await sleep(260);assert.deepEqual(requests,[],'Auto-off lookup must be silent');await speaker.click();
    }
    await requested('petunia');await played('petunia','ended');
    assert.ok((await events()).some(e=>match(e,'petunia')&&e.type==='timeupdate'&&e.at>.1),'Playback did not advance');
    if(automatic){
      // Hold the old response until a different word has completed. Duration identifies
      // the actual sample even when its object URL is opaque; no sequence ids from the hook.
      holds.set('violet',gate());await clickWord(page,'violet');await requested('violet');
      await clickWord(page,'station');await requested('station');await played('station','ended');
      holds.get('violet').release();await waitFor(()=>settled.has('violet'),'Held request did not settle');
      await sleep(250);assert.ok(!(await events()).some(e=>match(e,'violet')&&e.type==='playing'),'Replaced word started late');
      await clickWord(page,'morning');await played('morning','playing');await close();
      await waitFor(stopped,'Audio continued after closing lookup',900);
      assert.ok(!(await events()).some(e=>match(e,'morning')&&e.type==='ended'),'Audio was not interrupted before natural completion');
    }else{
      await close();holds.set('violet',gate());await clickWord(page,'violet');await speaker.click();await requested('violet');
      await close();holds.get('violet').release();await waitFor(()=>settled.has('violet'),'Dismissed request did not settle');
      await sleep(250);assert.ok(!(await events()).some(e=>match(e,'violet')&&e.type==='playing'),'Dismissed word started late');
    }
    assert.ok(await stopped());assert.deepEqual(errors,[]);
    console.log(JSON.stringify({automatic,speech,requests,petuniaDecodedToEnd:true,cancellation:true}));
  } finally {for(const held of holds.values())held.release();await ctx.close();}
}
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true,args:['--mute-audio']});
try{
  await run(browser,{automatic:false,speech:'missing'});
  await run(browser,{automatic:true,speech:'error'});
}finally{await browser.close();}
