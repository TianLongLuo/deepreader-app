import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import JSZip from 'jszip';

const {session}=vi.hoisted(()=>({session:{user:'alice',workspace:'shared'}}));
vi.mock('@/lib/auth',()=>({requireAuth:async()=>{
 if(!session.user)throw new Error('Authentication required');
 return {id:session.user,workspaceId:session.workspace};
}}));
vi.mock('@/lib/prisma',async()=>{
 const {PrismaClient}=await import('@prisma/client');
 const dir=mkdtempSync(join(tmpdir(),'reader-notebook-test-'));
 return {prisma:new PrismaClient({datasourceUrl:'file:'+join(dir,'test.db')}),dir};
});
import {prisma} from '@/lib/prisma';
import {GET,PUT} from '@/app/api/documents/[id]/notebook/route';
import {GET as exportNotes} from '@/app/api/notes/export/route';
import {readingService} from '@/server/reading/reading.service';

const read=(id:string)=>GET(new Request('http://local/'),{params:Promise.resolve({id})});
const put=(id:string,body:unknown)=>PUT(new Request('http://local/',{method:'PUT',body:JSON.stringify(body)}),{params:Promise.resolve({id})});
const archive=(query='')=>exportNotes(new Request('http://local/api/notes/export'+query));
let dir:string;
beforeAll(async()=>{
 ({dir}=await import('@/lib/prisma') as unknown as {dir:string});
 const url='file:'+join(dir,'test.db'), schema=join(dir,'schema.prisma');
 writeFileSync(schema,readFileSync('prisma/schema.prisma','utf8').replace('env("DATABASE_URL")',JSON.stringify(url)));writeFileSync(join(dir,'test.db'),'');
 execFileSync(process.execPath,[resolve('node_modules/prisma/build/index.js'),'db','push','--schema',schema,'--skip-generate'],{stdio:'pipe'});
 for(const id of ['alice','bob','new-user'])await prisma.user.create({data:{id,email:id+'@fixture',passwordHash:'unused'}});
 for(const id of ['shared','other'])await prisma.workspace.create({data:{id,name:id}});
 for(const [id,title] of [['one','同一本.epub'],['two','同一本.pdf'],['unsafe','../../Ideas:tags?.epub'],['deleted','gone.epub'],['foreign','different.epub'],['other-account','private.epub'],['empty','clear.epub']]){
  await prisma.document.create({data:{id,title,userId:'alice',workspaceId:id==='foreign'?'other':'shared',fileType:'EPUB',storageKey:id,fileSize:1}});
 }
},30_000);
afterAll(async()=>{await prisma.$disconnect();if(dir)rmSync(dir,{recursive:true,force:true});});
it('stores a separate Markdown page, preserves formatting and detects stale creates and writes',async()=>{
 const pristine=await read('one');expect(pristine.status).toBe(200);expect(await pristine.json()).toEqual({markdown:'',revision:null});
 const first=await put('one',{markdown:'# 第一章\n\n- [ ] tarea\n  ',revision:null});expect(first.status).toBe(200);
 const saved=await first.json();expect(saved.markdown).toBe('# 第一章\n\n- [ ] tarea\n  ');expect(saved.revision).toBeTruthy();
 const duplicate=await put('one',{markdown:'另一台设备',revision:null});expect(duplicate.status).toBe(409);expect((await duplicate.json()).current).toEqual(saved);
 const [left,right]=await Promise.all([put('one',{revision:saved.revision,markdown:'**最新笔记**'}),put('one',{revision:saved.revision,markdown:'**另一个编辑**'})]);
 expect([left.status,right.status].sort()).toEqual([200,409]);
 const winner=await (left.status===200?left:right).json();expect(await (await read('one')).json()).toEqual(winner);
 const stale=await put('one',{revision:saved.revision,markdown:'过期内容'});expect(stale.status).toBe(409);expect((await stale.json()).current).toEqual(winner);
 expect((await readingService.get('alice','shared','one')).items).toEqual([]);
 const notebook=await prisma.readingEntry.findFirstOrThrow({where:{kind:'notebook',documentId:'one'}});
 await expect(readingService.remove('alice','shared',notebook.id,'one')).rejects.toMatchObject({status:404});
});
it('requires a session; keeps private notes isolated, even when the book is shared, and rejects spoofed scope',async()=>{
 session.user='bob';
 expect(await (await read('one')).json()).toEqual({markdown:'',revision:null});
 await put('other-account',{markdown:'private-Bob',revision:null});session.user='alice';
 expect((await read('foreign')).status).toBe(404);expect((await put('foreign',{revision:null,markdown:'denied'})).status).toBe(404);
 expect((await put('one',{revision:null,markdown:'invalid',userId:'bob'})).status).toBe(400);
 expect((await put('one',{revision:null,markdown:'a'.repeat(200001)})).status).toBe(413);
 session.user='';try{expect((await read('one')).status).toBe(401);expect((await put('one',{})).status).toBe(401);expect((await archive()).status).toBe(401);}finally{session.user='alice';}
});
it('returns a real UTF-8 ZIP of personal notes by book, preserves Markdown & excerpts, sanitizes and disambiguates names',async()=>{
 const md='## Español\n\n- [x] ¡Buenos días!\n  ';
 expect((await put('two',{markdown:md,revision:null})).status).toBe(200);
 await put('deleted',{markdown:'not available',revision:null});
 await prisma.document.update({where:{id:'deleted'},data:{status:'DELETING'}});
 session.workspace='other';await put('foreign',{markdown:'other workspace',revision:null});session.workspace='shared';
 await readingService.create('alice','shared','unsafe',{kind:'note',text:'línea 1\nlínea 2',note:'我的划线笔记',location:'epubcfi(/6/2)'});
 await readingService.create('alice','shared','unsafe',{kind:'chat',text:'private chat'});
 await readingService.create('bob','shared','unsafe',{kind:'note',text:'private quote'});
 const cleared=await (await put('empty',{markdown:'temporary',revision:null})).json();
 await put('empty',{markdown:'',revision:cleared.revision});
 const response=await archive();expect(response.status).toBe(200);expect(response.headers.get('content-type')).toBe('application/zip');
 expect(response.headers.get('cache-control')).toContain('no-store');expect(response.headers.get('content-disposition')).toMatch(/attachment.*\.zip/i);
 const zip=await JSZip.loadAsync(await response.arrayBuffer(),{checkCRC32:true});const names=Object.keys(zip.files);
 expect(names).toHaveLength(3);expect(names.filter(n=>n.startsWith('同一本'))).toHaveLength(2);
 for(const name of names)expect(name).toMatch(/^[^./][^/\\:*?"<>|]*\.md$/);
 const texts=await Promise.all(names.map(n=>zip.file(n)!.async('string')));expect(texts).toContain(md);const content=texts.join('\n');
 expect(content).toContain('> línea 1\n> línea 2');expect(content).toContain('我的划线笔记');expect(content).toContain('epubcfi(/6/2)');
 for(const excluded of ['private-Bob','private quote','private chat','other workspace','not available','temporary'])expect(content).not.toContain(excluded);
 const single=await archive('?documentId=two');expect(Object.keys((await JSZip.loadAsync(await single.arrayBuffer())).files)).toHaveLength(1);
 expect((await archive('?documentId=foreign')).status).toBe(404);
 session.user='new-user';try{expect((await archive()).status).toBe(204);}finally{session.user='alice';}
});

it('appending prose to an older note preserves its original text through reload and Markdown export',async()=>{
 const id='plain-writing';
 await prisma.document.create({data:{id,title:'Notas.epub',userId:'alice',workspaceId:'shared',fileType:'EPUB',storageKey:id,fileSize:1}});
 const legacy='## Antes\n\n- [ ] leer  \n> 昨天的原文';
 const original=await (await put(id,{markdown:legacy,revision:null})).json();
 expect(await (await read(id)).json()).toEqual(original);
 const text=legacy+'\n\n今天读到这里。\n  Mañana continúo. 📖';
 expect((await put(id,{revision:original.revision,markdown:text})).status).toBe(200);
 expect((await (await read(id)).json()).markdown).toBe(text);
 const response=await archive('?documentId='+id);expect(response.status).toBe(200);
 const zip=await JSZip.loadAsync(await response.arrayBuffer(),{checkCRC32:true});
 const files=Object.values(zip.files).filter(f=>!f.dir);expect(files).toHaveLength(1);
 expect(await files[0].async('string')).toBe(text);
});
