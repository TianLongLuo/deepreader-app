/** End-to-end, local production build only: two synthetic readers and loopback DeepSeek double. */
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {spawn,execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import JSZip from 'jszip';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {PrismaClient}=require('@prisma/client'),{encrypt}=require('../../src/lib/crypto.ts');
const root=process.cwd(),dir=await mkdtemp(join(tmpdir(),'deepreader-private-qa-'));
process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
const env={...process.env,DATABASE_URL:'file:'+join(dir,'main.db'),PERSONAL_NOTES_DB_PATH:join(dir,'notes.sqlite'),STORAGE_LOCAL_ROOT:join(dir,'files'),STORAGE_PROVIDER:'local',REDIS_URL:'redis://127.0.0.1:1',NEXT_TELEMETRY_DISABLED:'1',TSX_TSCONFIG_PATH:join(root,'tsconfig.json')};
const messages=[],mock=createServer(async(req,res)=>{let s='';for await(const chunk of req)s+=chunk;const msg=JSON.parse(s).messages;messages.push(JSON.parse(msg.find(m=>m.role==='user').content));res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({category:'疑问'})}}]}));});
const listen=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port;};
const reserved=createServer(),port=await listen(reserved);await new Promise(ok=>reserved.close(ok));const base='http://127.0.0.1:'+port,provider='http://127.0.0.1:'+await listen(mock);
let web,worker,browser,db,log='';
function start(args,cwd=root){const child=spawn(process.execPath,args,{cwd,env,stdio:['ignore','pipe','pipe']});for(const s of [child.stdout,child.stderr])s.on('data',chunk=>log=(log+chunk).slice(-4000));return child;}
const pause=t=>new Promise(ok=>setTimeout(ok,t));
async function until(check,message){for(let i=0;i<100;i++){if(await check())return;await pause(180)}throw new Error(message);}
async function signup(){const email=randomUUID()+'@example.test';const r=await fetch(base+'/api/auth/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:'synthetic-reader-password',name:'QA'})});assert.equal(r.status,200);return {email,cookie:r.headers.get('set-cookie').split(';')[0]};}
async function upload(cookie){const z=new JSZip();z.file('mimetype','application/epub+zip',{compression:'STORE'});z.file('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');z.file('book.opf','<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Fixture book title</dc:title><dc:identifier id="id">fixture</dc:identifier><dc:language>en</dc:language></metadata><manifest><item id="ch" href="ch.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch"/></spine></package>');z.file('ch.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Fixture</title></head><body>'+Array.from({length:80},(_,i)=>'<p>'+('Visible synthetic context '+i+'. ').repeat(8)+'</p>').join('')+'</body></html>');const form=new FormData();form.set('file',new Blob([await z.generateAsync({type:'nodebuffer'})],{type:'application/epub+zip'}),'Fixture-book.epub');const r=await fetch(base+'/api/documents/upload',{method:'POST',headers:{Cookie:cookie},body:form});assert.equal(r.status,200);return (await r.json()).document.id;}
try{
 await mkdir(join(dir,'storage/system'),{recursive:true});await writeFile(join(dir,'storage/system/app-config.json'),JSON.stringify({allowUserAiSettings:true,shareGlobalDeepSeekWithUsers:false}));
 execFileSync(process.execPath,[require.resolve('prisma/build/index.js'),'db','push','--skip-generate'],{env,stdio:'pipe'});db=new PrismaClient({datasourceUrl:env.DATABASE_URL});
 web=start([require.resolve('next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(port)]);await until(async()=>{try{return (await fetch(base+'/login')).ok}catch{return false}},'fixture startup');
 const a=await signup(),b=await signup();
 const user=await db.user.findUniqueOrThrow({where:{email:a.email},include:{workspaceMembers:true}});
 await db.aIProviderConfig.create({data:{workspaceId:user.workspaceMembers[0].workspaceId,providerKey:'deepseek',model:'fixture-model',baseUrl:provider,encryptedApiKey:encrypt('fixture-not-a-key'),maskedApiKeyPreview:'***'}});
 worker=start(['--import',require.resolve('tsx'),join(root,'scripts/learning-worker.ts')],dir);
 browser=await chromium.launch(process.env.CHROME_CHANNEL?{channel:process.env.CHROME_CHANNEL}:undefined);
 const context=await browser.newContext({viewport:{width:1250,height:820},reducedMotion:'reduce'});await context.addCookies([{name:'session_token',value:a.cookie.split('=')[1],url:base}]);
 const page=await context.newPage();page.setDefaultTimeout(14000);
 const id=await upload(a.cookie);
 await page.goto(base+'/reader/'+id);await page.frameLocator('[data-book-paper] iframe').locator('p').first().waitFor();
 const expand=page.getByRole('button',{name:'展开阅读工具栏'});const chrome=async()=>{if(await expand.isVisible())await expand.click();};
 await page.locator('[data-reading-phase=ready]').waitFor();await chrome();await page.getByRole('button',{name:'笔记',exact:true}).click();
 const panel=page.locator('#reader-notebook');assert(!(await panel.innerText()).includes('Fixture-book'));
 const box=panel.getByRole('textbox',{name:'笔记正文'});await box.fill('为什么会有这个变化？');await chrome();await page.getByRole('button',{name:'下一页',exact:true}).click();assert.equal(await box.inputValue(),'为什么会有这个变化？');
 await panel.getByRole('button',{name:'新建笔记'}).click();await until(async()=>!(await box.inputValue()),'new note should save the prior text');
 await box.fill('第二条独立记录');await panel.getByRole('button',{name:'保存笔记'}).click();await panel.getByText('已保存',{exact:true}).waitFor();
 await until(async()=>messages.length>=2,'worker did not classify both local fixtures');
 assert.equal(messages[0].body,'为什么会有这个变化？');assert.match(messages[0].context,/Visible synthetic context/);assert(messages[0].context.length<=2000);
 await page.goto(base+'/notes');await page.getByRole('button',{name:/第二条独立记录/}).waitFor();
 await page.getByLabel('按分类筛选').selectOption('疑问');await page.getByLabel('搜索笔记正文').fill('为什么');await until(async()=>await page.locator('.pn-row').count()===1,'search filter');
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出筛选结果'}).click();const md=await readFile(await (await download).path(),'utf8');assert(md.includes('为什么会有这个变化？')&&!md.includes('第二条独立记录')&&!md.includes('Visible synthetic context'));
 const other=await fetch(base+'/api/notes',{headers:{Cookie:b.cookie}});assert.equal((await other.json()).total,0);const notes=(await (await fetch(base+'/api/notes',{headers:{Cookie:a.cookie}})).json()).notes;
 assert.equal((await fetch(base+'/api/notes/'+notes[0].id,{headers:{Cookie:b.cookie}})).status,404);
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'新建笔记',exact:true}).click();
 const dialog=page.getByRole('dialog'),mobileBox=dialog.getByRole('textbox',{name:'笔记正文'});await mobileBox.fill('移动草稿');await context.setOffline(true);await dialog.getByRole('button',{name:'保存笔记'}).click();await dialog.getByRole('alert').waitFor();assert.equal(await mobileBox.inputValue(),'移动草稿');
 await context.setOffline(false);await dialog.getByRole('button',{name:'关闭编辑器'}).click();await page.reload();await page.getByRole('button',{name:'新建笔记',exact:true}).click();assert.equal(await mobileBox.inputValue(),'移动草稿');
 await dialog.getByRole('button',{name:'保存笔记'}).click();await dialog.getByText('已保存',{exact:true}).waitFor();
 console.log('PASS: reader / page turn / distinct notes / visible source / reusable worker + loopback classifier / isolated owners / filtered Markdown / mobile offline recovery.');
} catch(e){console.error(log);throw e}finally{await browser?.close();for(const c of [worker,web])if(c&&c.exitCode===null){const ended=once(c,'exit');c.kill('SIGTERM');await ended;}await db?.$disconnect();await new Promise(r=>mock.close(r));await rm(dir,{force:true,recursive:true});}
