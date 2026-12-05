/** From the repository root, after npm run build:
 *   node --import tsx scripts/qa/reader-bookmarks.mjs
 * Requires Playwright+Chromium. PLAYWRIGHT_MODULE can name a local installation;
 * CHROME_CHANNEL=chrome selects installed Chrome. Never accepts a target URL or DB.
 */
import {createRequire} from 'node:module';
import {randomUUID,randomBytes} from 'node:crypto';
import {mkdtemp,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {bookmarkRoundTrip} from './reader-bookmarks.browser.mjs';

const require=createRequire(import.meta.url);
const {book:pdfBook}=require('../../tests/fixtures/pdf.ts');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const site=process.cwd();
await access(join(site,'.next/BUILD_ID'));
const dir=await mkdtemp(join(tmpdir(),'deepreader-bookmarks-'));
const env={...process.env, DATABASE_URL:'file:'+join(dir,'fixture.db'), STORAGE_PROVIDER:'local',
  STORAGE_LOCAL_ROOT:join(dir,'storage'),ENCRYPTION_KEY:randomBytes(32).toString('hex'),REDIS_URL:'redis://127.0.0.1:1',
  NEXT_TELEMETRY_DISABLED:'1'};
const net=createServer();net.listen(0,'127.0.0.1');await once(net,'listening');
const port=net.address().port; await new Promise(resolve=>net.close(resolve));
const base='http://127.0.0.1:'+port;env.APP_BASE_URL=base;
let server, browser; let log='';
async function epub(){
 const z=new JSZip();z.file('mimetype','application/epub+zip',{compression:'STORE'});
 z.file('META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
 z.file('book.opf','<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">bookmark-qa</dc:identifier><dc:title>Bookmark fixture</dc:title><dc:language>en</dc:language></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/><item id="nav" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>');
 const doc=body=>'<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Bookmark fixture</title></head><body>'+body+'</body></html>';
 z.file('nav.xhtml',doc('<nav epub:type="toc"><ol><li><a href="chapter.xhtml">Chapter</a></li></ol></nav>'));
 z.file('chapter.xhtml',doc(Array.from({length:150},(_,i)=>'<p id="marker'+i+'">Marker '+i+'. '+('We walked towards the quiet stone bridge at noon. ').repeat(7)+'</p>').join('')));
 return z.generateAsync({type:'nodebuffer'});
}
try{
 execFileSync(process.execPath,[require.resolve('prisma/build/index.js'),'db','push','--skip-generate'],{cwd:site,env,stdio:'pipe'});
 server=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(port)],{cwd:site,env,stdio:['ignore','pipe','pipe']});
 for(const stream of [server.stdout,server.stderr]) stream.on('data',chunk=>{log=(log+chunk).slice(-6000);});
 let ready=false;
 for(let i=0;i<120;i++){
   if(server.exitCode!==null) break;
   try {const r=await fetch(base+'/api/auth/signup'); if(r.status===405){ready=true;break;}} catch {}
   await new Promise(r=>setTimeout(r,200));
 }
 assert.ok(ready,'local Next did not start');
 const signup=await fetch(base+'/api/auth/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'bookmark-'+randomUUID()+'@example.test',password:'synthetic-reader-password',name:'Bookmark QA'})});
 assert.equal(signup.status,200,'synthetic signup failed: '+await signup.text());
 const cookie=signup.headers.get('set-cookie').split(';')[0];
 browser=await chromium.launch(process.env.CHROME_CHANNEL?{channel:process.env.CHROME_CHANNEL}:undefined);
 const context=await browser.newContext({viewport:{width:1100,height:765},reducedMotion:'reduce'});
 await context.addCookies([{name:'session_token',value:cookie.slice(cookie.indexOf('=')+1),url:base,httpOnly:true,sameSite:'Lax'}]);
 const pdf=pdfBook(Array.from({length:5},(_,p)=>'BT /F1 6 Tf 25 760 Td '+Array.from({length:96},(_,j)=>(j?'0 -7.5 Td ':'')+'(Page '+(p+1)+' line '+(j+1)+'. We walked towards the quiet stone bridge at noon and counted all the boats beside the station.) Tj').join('\n')+' ET'));
 const epubBytes=await epub();
 const modes=['epub-paginated','epub-vertical','pdf-text','pdf-original'];
 for(const mode of modes){
   const isEpub=mode.startsWith('epub'); const form=new FormData();
   form.set('file',new Blob([isEpub?epubBytes:pdf],{type:isEpub?'application/epub+zip':'application/pdf'}),mode+(isEpub?'.epub':'.pdf'));
   const upload=await fetch(base+'/api/documents/upload',{method:'POST',headers:{Cookie:cookie},body:form});
   const data=await upload.json();assert.equal(upload.status,200,JSON.stringify(data));
   console.log(JSON.stringify(await bookmarkRoundTrip(context,base,data.document.id,mode)));
 }
} catch(e) {console.error(log);throw e;}
finally{
 if(browser)await browser.close();
 if(server && server.exitCode===null){const stopped=once(server,'exit');server.kill('SIGTERM');await stopped;}
 await rm(dir,{recursive:true,force:true});
}
