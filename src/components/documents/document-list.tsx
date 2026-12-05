'use client';

import {useNotebookExport} from './use-notebook-export';
import {ConfirmDialog} from '@/components/ui/confirm-dialog';
import {canOpenBook,filterLibrary,libraryDisplayTitle,libraryPercentage,libraryResume,sortLibrary,type LibrarySort} from './library-model';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import Link from 'next/link';
import { formatFileSize } from '@/lib/utils';
import {BookOpen,Download,Ellipsis,LayoutGrid,List,Search,X} from 'lucide-react';
import { DocumentDTO } from '@/types/documents';

type DocumentListItem = Omit<DocumentDTO, 'createdAt' | 'updatedAt'> & {
  createdAt: string | Date;
  updatedAt: string | Date;
  readingProgress?: { location: string; percentage: number; updatedAt: string | Date }[];
};

const jackets=[
 'bg-[#e0e8e6] text-[#263e39] dark:bg-[#30413d] dark:text-[#e4eeea]',
 'bg-[#e1e6ee] text-[#273f5b] dark:bg-[#303d51] dark:text-[#e8eef8]',
 'bg-[#ede4d6] text-[#53432d] dark:bg-[#493f32] dark:text-[#f3eade]',
 'bg-[#eae3eb] text-[#51394d] dark:bg-[#473946] dark:text-[#f1e5ef]',
] as const;
function jacketTone(id:string){let h=0;for(const char of id)h=(h*31+char.charCodeAt(0))>>>0;return jackets[h%jackets.length];}
function Jacket({book,children,compact=false}:{book:DocumentListItem;children?:ReactNode;compact?:boolean}){
 return <div className={'relative isolate flex aspect-[3/4] min-w-0 flex-col justify-between overflow-hidden rounded-r-lg rounded-l-[3px] border border-black/[.08] shadow-[0_2px_4px_#0001] dark:border-white/10 '+jacketTone(book.id)+(compact?' w-[4.5rem] shrink-0 p-2.5 pl-4 sm:w-24':' w-full p-3 pl-4 sm:p-4 sm:pl-5')}>
  <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[5%] border-r border-black/[.09] bg-black/[.035]"/>
  <span aria-hidden="true" className={compact?'text-[9px] font-medium tracking-wide':'text-[11px] font-medium tracking-wide'}>{book.fileType}</span>
  {children??<BookOpen aria-hidden="true" className="size-5 opacity-75"/>}
 </div>;
}
function OpenBook({ready,book,children,className}:{ready:boolean;book:DocumentListItem;children:ReactNode;className:string}){
 return ready?<Link aria-label={'打开 '+libraryDisplayTitle(book.title)} href={'/reader/'+encodeURIComponent(book.id)} className={className}>{children}</Link>:<div className={className}>{children}</div>;
}
type View='grid'|'list';
export default function DocumentList({
  initialDocuments,userId,
}: {
  initialDocuments: DocumentListItem[]; userId?:string;
}) {
  const archive=useNotebookExport();
  const [documents, setDocuments] = useState(initialDocuments);
  const [view,setView]=useState<View>('grid');
  const viewKey=userId?'deepreader:library-view:'+userId:null;
  const search=useRef<HTMLInputElement>(null);
  useEffect(()=>{try{setView(viewKey&&window.localStorage.getItem(viewKey)==='list'?'list':'grid');}catch{setView('grid');}},[viewKey]);
  const changeView=(next:View)=>{setView(next);try{if(viewKey)window.localStorage.setItem(viewKey,next);}catch{}};
  const clearSearch=()=>{setQuery('');search.current?.focus();};
  const [action,setAction]=useState<{kind:'rename'|'delete';doc:DocumentListItem}|null>(null);
  const [title,setTitle]=useState('');
  const [busy,setBusy]=useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<LibrarySort>('recent');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<string[]>([]);
  const visible=sortLibrary(filterLibrary(documents,query),sort);
  const handleRename = async (doc: DocumentListItem) => {
    const nextTitle=title.trim();
    if (!nextTitle || nextTitle === doc.title) {setAction(null);return;}
    setError('');
    try {
      const response = await fetch('/api/documents/' + doc.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title:nextTitle }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || '重命名未完成，请重试。');
      setDocuments(list => list.map(d => d.id === doc.id ? { ...d, title: payload.title } : d));setAction(null);
    } catch (e) { setError((e as Error).message); }
  };

  const handleDelete = async (documentId: string) => {
    if (deleting.includes(documentId)) return;

    setError('');
    setDeleting(current => [...current, documentId]);
    try {
      const response = await fetch(`/api/documents/${documentId}`, { method: 'DELETE' });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || '删除未完成，请重试。');
      }
      setDocuments(current => current.filter(doc => doc.id !== documentId));setAction(null);
    } catch (failure) {
      // A failed response may have occurred after deletion started (or even
      // finished). Refresh its durable status before offering the next action.
      try {
        const response = await fetch('/api/documents');
        if (response.ok) {
          const refreshed: DocumentListItem[] = await response.json();
          setDocuments(refreshed);
          if (!refreshed.some(doc => doc.id === documentId)) {setAction(null);return;}
        }
      } catch { /* Keep the existing row so the user can retry after reconnecting. */ }
      setError(failure instanceof Error ? failure.message : '删除未完成，请重试。');
    } finally {
      setDeleting(current => current.filter(id => id !== documentId));
    }
  };


  const recent=libraryResume(documents.filter(d=>!deleting.includes(d.id)));
  const menuClass='flex min-h-11 cursor-pointer items-center rounded-lg px-3 text-sm outline-none data-[highlighted]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-40';
  return <div className="space-y-8">
    {recent&&!query.trim()&&<section aria-label="继续阅读">
      <h2 className="mb-3 text-xl font-semibold tracking-tight">继续阅读</h2>
      <Link href={'/reader/'+encodeURIComponent(recent.id)} className="group flex min-w-0 items-center gap-4 rounded-2xl bg-card p-4 text-foreground shadow-[0_1px_4px_#0001] hover:bg-card/80 sm:gap-6 sm:p-5">
        <div aria-hidden="true"><Jacket compact book={recent}/></div>
        <div className="min-w-0 flex-1"><p className="line-clamp-2 max-w-[42ch] font-serif text-xl leading-snug [overflow-wrap:anywhere] sm:text-2xl">{libraryDisplayTitle(recent.title)}</p>
          {libraryPercentage(recent)!==null&&<div className="mt-3 flex max-w-xs flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="text-xs tabular-nums text-muted-foreground">已读 {libraryPercentage(recent)}%</span>
            <span role="progressbar" aria-label="阅读进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={libraryPercentage(recent)!} className="h-1 w-20 overflow-hidden rounded-full bg-muted sm:w-28">
              <span className="block h-full rounded-full bg-primary" style={{width:libraryPercentage(recent)+'%'}}/></span></div>}
        </div><span aria-hidden="true" className="hidden h-11 shrink-0 items-center gap-2 rounded-full bg-muted px-4 text-sm text-foreground sm:inline-flex"><BookOpen size={16}/>接着读</span>
      </Link>
    </section>}
    <section aria-labelledby="library-all-books" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="library-all-books" className="text-xl font-semibold tracking-tight">全部书籍 <span className="ml-1 text-sm font-normal tabular-nums text-muted-foreground">{documents.length}</span></h2>
        <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={archive.busy} aria-label="导出笔记 ZIP" title="将个人笔记按书籍导出为 Markdown 压缩包" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-primary hover:bg-muted disabled:opacity-50" onClick={()=>void archive.download()}><Download size={16} aria-hidden="true"/>{archive.busy?'打包中…':'导出笔记'}</button>
        <div role="group" aria-label="书库视图" className="inline-flex items-center rounded-xl bg-muted p-0.5">{(['grid','list'] as const).map(v=>{const Icon=v==='grid'?LayoutGrid:List;const name=v==='grid'?'网格视图':'列表视图';return <button type="button" key={v} title={name} aria-label={name} aria-pressed={view===v} onClick={()=>changeView(v)} className={'inline-flex size-11 items-center justify-center rounded-[10px] '+(view===v?'bg-card text-foreground shadow-sm':'text-muted-foreground hover:text-foreground')}><Icon aria-hidden="true" size={18}/></button>;})}</div></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 min-w-36 flex-1 items-center gap-2 rounded-xl border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-ring"><Search aria-hidden="true" size={17} className="shrink-0 text-muted-foreground"/><input type="search" ref={search} aria-label="搜索书籍" placeholder="搜索书名" value={query} onChange={e=>setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none focus-visible:outline-none sm:text-sm"/></label>
        <label className="flex min-h-11 items-center gap-1 rounded-xl border border-border bg-card px-2 text-sm"><span className="sr-only">排序</span><select aria-label="排序" value={sort} onChange={e=>setSort(e.target.value as LibrarySort)} className="min-h-11 max-w-full bg-transparent"><option value="recent">最近阅读</option><option value="upload">最近导入</option><option value="title">书名</option></select></label>
      </div>
      {archive.notice&&<p role={archive.failure?'alert':'status'} className={archive.failure?'text-sm text-destructive':'text-sm text-muted-foreground'}>{archive.notice}</p>}
      {error&&!action&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      {!visible.length?<div className="py-12 text-center"><BookOpen aria-hidden="true" className="mx-auto mb-3 size-8 text-muted-foreground"/><h3 className="font-semibold">{documents.length?'没有匹配的书籍':'书库还是空的'}</h3><p className="mt-2 text-sm text-muted-foreground">{documents.length?'换一个书名试试。':'导入 EPUB 或 PDF，开始阅读。'}</p>{documents.length?<button type="button" onClick={clearSearch} className="mt-3 inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-medium text-primary"><X size={14} aria-hidden="true"/>清空搜索</button>:<Link href="/upload" className="mt-3 inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-primary">导入第一本书</Link>}</div>:
       <ul aria-label="书籍" className={view==='grid'?'grid grid-cols-2 gap-x-4 gap-y-6 pt-2 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4 xl:grid-cols-5':'divide-y divide-border'}>
        {visible.map(doc=>{
          const removing=deleting.includes(doc.id),pending=doc.status==='DELETING',ready=canOpenBook(doc)&&!removing;
          const display=libraryDisplayTitle(doc.title),percent=libraryPercentage(doc);
          const status=removing?'正在删除…':pending?'删除未完成，请重试':doc.parseStatus==='FAILED'?'解析失败':'正在解析…';
          const meta=doc.fileType+' · '+formatFileSize(doc.fileSize)+(percent!==null?' · 已读 '+percent+'%':'');
          return <li key={doc.id} className={'relative min-w-0 '+(view==='list'?'flex items-center':'')}>
            <OpenBook book={doc} ready={ready} className={view==='grid'?'block rounded-lg':'flex min-w-0 flex-1 items-center gap-3 rounded-md py-3 pr-2'}>
              {view==='grid'?<Jacket book={doc}><h3 className="line-clamp-4 font-serif text-[clamp(1rem,1.8vw,1.3rem)] leading-snug [overflow-wrap:anywhere]">{display}</h3></Jacket>:
              <span aria-hidden="true" className={'inline-flex h-14 w-10 shrink-0 items-end rounded-r-md border-l-[3px] border-black/10 p-1.5 text-[9px] font-medium '+jacketTone(doc.id)}>{doc.fileType}</span>}
              <div className={view==='grid'?'pt-2 pr-8':'min-w-0'}>
                {view==='list'&&<h3 className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]">{display}</h3>}
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{meta}</p>
                {!ready&&<p role="status" className="text-xs leading-5 text-muted-foreground">{status}</p>}
              </div>
            </OpenBook>
            <Menu.Root><Menu.Trigger asChild><button type="button" aria-label={'书籍操作 '+display} title="书籍操作" className={(view==='grid'?'absolute right-0 bottom-0 ':'')+'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground'}><Ellipsis aria-hidden="true" size={18}/></button></Menu.Trigger>
              <Menu.Portal><Menu.Content align="end" sideOffset={3} collisionPadding={8} className="z-40 min-w-36 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg">
                <Menu.Item disabled={removing||pending} className={menuClass} onSelect={()=>{setTitle(doc.title);setError('');setAction({kind:'rename',doc});}}>重命名</Menu.Item>
                <Menu.Item disabled={removing||pending||archive.busy} className={menuClass} onSelect={()=>void archive.download(doc.id)}>导出本书笔记</Menu.Item>
                <Menu.Item disabled={removing} className={menuClass+' text-destructive'} onSelect={()=>{setError('');setAction({kind:'delete',doc});}}>{pending?'重试删除':'删除'}</Menu.Item>
              </Menu.Content></Menu.Portal></Menu.Root>
          </li>;
        })}
      </ul>}
    </section>
    <ConfirmDialog open={Boolean(action)} onClose={()=>setAction(null)} title={action?.kind==='rename'?'重命名书籍':'删除书籍？'} busy={busy} confirmLabel={action?.kind==='rename'?'保存':'删除'} onConfirm={()=>{if(!action)return;setBusy(true);void (action.kind==='rename'?handleRename(action.doc):handleDelete(action.doc.id)).finally(()=>setBusy(false));}}>
      {action?.kind==='rename'?<input aria-label="书名" maxLength={250} autoFocus value={title} onChange={e=>setTitle(e.target.value)} className="native-field"/>:<p>将删除这本书及其阅读进度、笔记、生词和 AI 记录。此操作不可撤销。</p>}{error&&<p role="alert" className="mt-2 text-destructive">{error}</p>}
    </ConfirmDialog>
  </div>;
}
