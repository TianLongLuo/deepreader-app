// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within,waitFor} from '@testing-library/react';
import {createElement} from 'react';
import DocumentList from '@/components/documents/document-list';
import {libraryDisplayTitle} from '@/components/documents/library-model';

const book={id:'a',title:'Corazón (Vol. II) [Z-Library].EPUB',fileType:'EPUB',status:'ACTIVE',parseStatus:'COMPLETED',language:'es',pageCount:120,fileSize:54000,createdAt:'2024-10-01',updatedAt:'2024-11-01',readingProgress:[{location:'chapter',percentage:42,updatedAt:'2024-11-01'}]};
const blocked={...book,id:'b',title:'A Draft.pdf',fileType:'PDF',status:'DELETING',readingProgress:[{location:'p:1',percentage:3,updatedAt:'2025-01-02'}]};
afterEach(()=>{cleanup();vi.unstubAllGlobals();localStorage.clear();});
it('cleans file-derived display titles conservatively without shortening real titles',()=>{
 expect(libraryDisplayTitle(book.title)).toBe('Corazón (Vol. II)');expect(libraryDisplayTitle('One (a novel).pdf')).toBe('One (a novel)');expect(libraryDisplayTitle('A (Z-Library) Story')).toBe('A (Z-Library) Story');expect(libraryDisplayTitle('a'.repeat(200)+'.epub')).toHaveLength(200);expect(book.title.endsWith('.EPUB')).toBe(true);
});
it('resumes only a readable book, keeps a deleting book visible without a reader link, and reports numeric progress',()=>{
 render(createElement(DocumentList,{initialDocuments:[blocked,book],userId:'alice'}));
 const resume=screen.getByRole('region',{name:'继续阅读'});expect(within(resume).getByRole('link').getAttribute('href')).toBe('/reader/a');expect(within(resume).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('42');
 expect(screen.queryAllByRole('link').some(el=>el.getAttribute('href')==='/reader/b')).toBe(false);
 expect(screen.getByText('删除未完成，请重试')).toBeTruthy();expect(screen.queryByText(book.title)).toBeNull();
});
it('preserves per-user views and can search actual filenames or accent-insensitive book names',()=>{
 const mount=(userId:string)=>render(createElement(DocumentList,{initialDocuments:[book,blocked],userId}));const a=mount('a');
 fireEvent.click(screen.getByRole('button',{name:'列表视图'}));expect(screen.getByRole('button',{name:'列表视图'}).getAttribute('aria-pressed')).toBe('true');
 fireEvent.change(screen.getByLabelText('搜索书籍'),{target:{value:'corazon'}});expect(screen.getByRole('heading',{name:'Corazón (Vol. II)'})).toBeTruthy();expect(screen.queryByRole('region',{name:'继续阅读'})).toBeNull();
 fireEvent.change(screen.getByLabelText('搜索书籍'),{target:{value:'z-library'}});expect(screen.getByRole('heading',{name:'Corazón (Vol. II)'})).toBeTruthy();fireEvent.change(screen.getByLabelText('搜索书籍'),{target:{value:'absent'}});
 expect(screen.getByText('没有匹配的书籍')).toBeTruthy();fireEvent.click(screen.getByRole('button',{name:'清空搜索'}));expect(screen.getByRole('region',{name:'继续阅读'})).toBeTruthy();
 a.unmount();const b=mount('b');expect(screen.getByRole('button',{name:'网格视图'}).getAttribute('aria-pressed')).toBe('true');b.unmount();mount('a');expect(screen.getByRole('button',{name:'列表视图'}).getAttribute('aria-pressed')).toBe('true');
});
it('never renames during display cleanup and still patches the exact confirmed title',async()=>{
 const req=vi.fn().mockResolvedValue(Response.json({id:'a',title:'Nuevo título'}));vi.stubGlobal('fetch',req);
 render(createElement(DocumentList,{initialDocuments:[book]}));expect(req).not.toHaveBeenCalled();
 fireEvent.keyDown(screen.getByRole('button',{name:'书籍操作 Corazón (Vol. II)'}),{key:'ArrowDown'});
 fireEvent.click(await screen.findByRole('menuitem',{name:'重命名'}));
 expect((screen.getByLabelText('书名') as HTMLInputElement).value).toBe(book.title);
 fireEvent.change(screen.getByLabelText('书名'),{target:{value:'Nuevo título'}});fireEvent.click(screen.getByRole('button',{name:'保存'}));
 await waitFor(()=>expect(req).toHaveBeenCalledWith('/api/documents/a',expect.objectContaining({method:'PATCH',body:JSON.stringify({title:'Nuevo título'})})));
 expect(await screen.findByRole('heading',{name:'Nuevo título',level:3})).toBeTruthy();
});
it('keeps delete confirmation and recovers durable state after transient deletion errors',async()=>{
 const req=vi.fn().mockResolvedValueOnce(Response.json({error:'网络中断'},{status:503})).mockResolvedValueOnce(Response.json([blocked])).mockResolvedValueOnce(Response.json({ok:true}));vi.stubGlobal('fetch',req);
 render(createElement(DocumentList,{initialDocuments:[{...blocked,status:'ACTIVE'}]}));
 fireEvent.keyDown(screen.getByRole('button',{name:'书籍操作 A Draft'}),{key:'ArrowDown'});fireEvent.click(await screen.findByRole('menuitem',{name:'删除'}));expect(req).not.toHaveBeenCalled();
 fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'删除'}));expect((await screen.findByRole('alert')).textContent).toContain('网络中断');
 await waitFor(()=>expect(req).toHaveBeenCalledWith('/api/documents'));fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'取消'}));expect(screen.getByText('删除未完成，请重试')).toBeTruthy();
 fireEvent.keyDown(screen.getByRole('button',{name:'书籍操作 A Draft'}),{key:'ArrowDown'});fireEvent.click(await screen.findByRole('menuitem',{name:'重试删除'}));fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'删除'}));await waitFor(()=>expect(screen.getByText('书库还是空的')).toBeTruthy());
});
it('offers ZIP export for all books or the selected book and explains empty/error responses without leaving the library',async()=>{
 const req=vi.fn().mockResolvedValueOnce(new Response(null,{status:204})).mockResolvedValueOnce(Response.json({error:'请稍后再试'},{status:503}));vi.stubGlobal('fetch',req);
 render(createElement(DocumentList,{initialDocuments:[book],userId:'alice'}));
 fireEvent.click(screen.getByRole('button',{name:'导出笔记 ZIP'}));expect(await screen.findByText('还没有可导出的笔记。')).toBeTruthy();
 expect(req).toHaveBeenNthCalledWith(1,'/api/notes/export',expect.objectContaining({cache:'no-store'}));
 fireEvent.keyDown(screen.getByRole('button',{name:'书籍操作 Corazón (Vol. II)'}),{key:'ArrowDown'});fireEvent.click(await screen.findByRole('menuitem',{name:'导出本书笔记'}));
 expect(await screen.findByText('请稍后再试')).toBeTruthy();expect(req).toHaveBeenNthCalledWith(2,'/api/notes/export?documentId=a',expect.objectContaining({cache:'no-store'}));
});
