/** Exercise the full Next app (not the mocked reader fixture). Use a disposable loopback
 * instance with its own DB/storage; each run signs up a new synthetic reader and uploads
 * an in-memory EPUB. No AI provider, external book, or pre-existing account is used.
 * READER_QA_BASE=http://127.0.0.1:4292 PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/qa/reader-note-persistence.mjs
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import JSZip from 'jszip';

const base=new URL(process.env.READER_QA_BASE??'http://127.0.0.1:4292');
assert(base.protocol==='http:'&&base.hostname==='127.0.0.1'&&base.port,'disposable loopback app required');
const url=path=>new URL(path,base).href;
const quote='The copper lantern shines.',anchorBody='划线批注：lámpara。';
const first='## 第一章\n\n- [ ] leer  ',last=first+'\n\n最后一行：雨后。';
const zip=new JSZip();
zip.file('mimetype','application/epub+zip',{compression:'STORE'});
zip.file('META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
const page=body=>'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Note test</title></head><body>'+body+'</body></html>';
zip.file('OEBPS/book.opf','<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">qa-notes</dc:identifier><dc:title>Note QA</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>');
zip.file('OEBPS/nav.xhtml',page('<nav epub:type="toc"><ol><li><a href="a.xhtml">Departure</a></li><li><a href="b.xhtml">Arrival</a></li></ol></nav>'));
zip.file('OEBPS/a.xhtml',page('<h1>Departure</h1><p>'+quote+'</p>'));
zip.file('OEBPS/b.xhtml',page('<h1>Arrival</h1><p>A distant lake appears.</p>'));
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const browser=await chromium.launch(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{});
try{
 const ctx=await browser.newContext({viewport:{width:1200,height:800}});
 const result=await ctx.request.post(url('/api/auth/signup'),{data:{email:'notes-'+randomUUID()+'@example.test',password:'notes-fixture-only',name:'Note fixture'}});
 assert.equal(result.status(),200,await result.text());
 const upload=await ctx.request.post(url('/api/documents/upload'),{multipart:{file:{name:'Note QA.epub',mimeType:'application/epub+zip',buffer:await zip.generateAsync({type:'nodebuffer'})}}});
 assert.equal(upload.status(),200,await upload.text()); const book=(await upload.json()).document.id;
 const path='/reader/'+book,api='/api/documents/'+book;
 const open=async(context,target=path)=>{
  const p=await context.newPage();p.setDefaultTimeout(7500);
  await p.goto(url(target));await p.locator('[data-reading-phase="ready"]').waitFor(); return p;
 };
 const button=(p,name)=>p.getByRole('button',{name,exact:true});
 const chrome=async p=>{if(await p.locator('[data-reader-toolbar]').getAttribute('data-reader-toolbar')==='hidden')await button(p,'展开阅读工具栏').click();};
 const notebook=async p=>{await chrome(p);await button(p,'笔记').click();return p.getByRole('textbox',{name:'笔记正文'});};
 const p=await open(ctx);
 const field=await notebook(p);await field.fill(first);
 await p.getByRole('status').filter({hasText:'已同步'}).waitFor();
 assert.equal((await (await ctx.request.get(url(api+'/notebook'))).json()).markdown,first);
 // Navigate before the debounce expires: a second, clean context proves this isn't a local draft.
 await field.fill(last);await p.getByRole('link',{name:'返回书库'}).click();
 await p.waitForURL('**/documents');
 const cookies=await ctx.cookies();const fresh=await browser.newContext({viewport:{width:1200,height:800}});
 await fresh.addCookies(cookies);
 const r=await open(fresh);const reloaded=await notebook(r);
 assert.equal(await reloaded.inputValue(),last);
 await button(r,'关闭书籍笔记').click();await r.locator('[data-reading-phase=ready]').waitFor();
 // Select a DOM Range in the real EPUB iframe. A synthetic mouseup delivers the
 // selection to the reader without relying on OS-specific native drag interception.
 const passage=r.frameLocator('iframe').first().getByText(quote,{exact:true});
 await passage.evaluate(el=>{
  const doc=el.ownerDocument,win=doc.defaultView,range=doc.createRange();range.selectNodeContents(el.firstChild);
  const selection=win.getSelection();selection.removeAllRanges();selection.addRange(range);
  el.dispatchEvent(new win.MouseEvent('mouseup',{bubbles:true,button:0}));
 });
 await chrome(r);await button(r,'更多阅读操作').click();await button(r,'划线与 AI 阅读').click();
 assert.equal(await r.locator('blockquote').innerText(),quote);
 await r.getByRole('textbox',{name:'我的笔记'}).fill(anchorBody);
 await button(r,'保存划线与笔记').click();
 const item=r.locator('article').filter({hasText:anchorBody});await item.waitFor();
 const reading=await (await fresh.request.get(url(api+'/reading'))).json();
 const note=reading.items.find(row=>row.kind==='note');
 assert.equal(note.text,quote);assert.equal(note.note,anchorBody);assert.match(note.location,/^epubcfi\(/);
 await button(r,'关闭阅读工具').click();
 await chrome(r);await button(r,'下一页').click();
 // Explicitly prove we are away before following the study record's deep link.
 const visibleText=async(p,text)=>p.waitForFunction(target=>[...document.querySelectorAll('iframe')].some(f=>{
   const book=document.querySelector('[data-reading-body]').getBoundingClientRect(),outer=f.getBoundingClientRect();
   return [...(f.contentDocument?.querySelectorAll('p')??[])].some(el=>{
    if(el.textContent.trim()!==target)return false;
    const range=el.ownerDocument.createRange();range.selectNodeContents(el);const b=range.getBoundingClientRect();
    return b.height>0 && b.right+outer.left>book.left && b.left+outer.left<book.right && b.bottom+outer.top>book.top && b.top+outer.top<book.bottom;
   });
 }),text,{timeout:10000});
 await visibleText(r,'A distant lake appears.');
 await r.goto(url('/study'));await button(r,'阅读记录').click();
 const record=r.locator('article').filter({hasText:quote});
 await record.getByText('查看记录',{exact:true}).click();assert((await record.innerText()).includes(anchorBody));
 const downloaded=r.waitForEvent('download');await button(r,'导出笔记 ZIP').click();
 const file=await downloaded;assert.equal(file.suggestedFilename(),'deepreader-notes.zip');
 const contents=await JSZip.loadAsync(await readFile(await file.path()),{checkCRC32:true});
 const files=Object.values(contents.files).filter(f=>!f.dir);assert.equal(files.length,1);
 const md=await files[0].async('string');assert(md.startsWith(last+'\n\n'));assert(md.includes('> '+quote)&&md.includes(anchorBody)&&md.includes(note.location));
 await record.getByRole('link',{name:'返回原文'}).click();await r.locator('[data-reading-phase=ready]').waitFor();
 assert.equal(new URL(r.url()).searchParams.get('location'),note.location);
 await visibleText(r,quote);
 console.log(JSON.stringify({notebookAutosave:true,editedAndLeftImmediately:true,cleanContextReopened:true,anchoredSelectionSaved:true,studyRecordReopened:true,jumpedBackFromDifferentChapter:true,markdownZIPContentsVerified:true}));
}finally{await browser.close();}
