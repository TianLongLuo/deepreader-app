import JSZip from 'jszip';
import {prisma} from '@/lib/prisma';
import {libraryDisplayTitle} from '@/components/documents/library-model';
import {ReadingError,requireDocument} from './reading.service';
import type {NoteScope} from './notebook';

type Book={title:string;page:string;annotations:string[]};
// No book title can create nested paths, write over a sibling, or become a Windows device name.
function fileName(title:string,used:Set<string>){
 const base=Array.from(libraryDisplayTitle(title).normalize('NFC')
  .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu,' ').replace(/\s+/g,' ').replace(/^[. ]+|[. ]+$/g,''))
  .slice(0,55).join('').replace(/[. ]+$/,'')||'未命名书籍';
 const stem=/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base)?'_'+base:base;
 let i=1,name=stem;
 while(used.has(name.normalize('NFKC').toLowerCase()))name=stem+' ('+(++i)+')';
 used.add(name.normalize('NFKC').toLowerCase());return name+'.md';
}
function annotation(row:{text:string;note:string;location:string}){
 const quote=row.text.replace(/\r\n?/g,'\n').split('\n').map(s=>'> '+s).join('\n');
 return [quote,row.note,row.location?'原文位置：'+row.location:''].filter(Boolean).join('\n\n');
}
export async function makeNotebookZip(u:NoteScope,documentId?:string){
 if(documentId)await requireDocument(documentId,u.workspaceId);
 const books=new Map<string,Book>();let after:string|undefined,bytes=0;
 // Bound the DB query size and peak memory: nothing is silently omitted on oversized exports.
 for(;;){
  const rows=await prisma.readingEntry.findMany({
   where:{userId:u.id,kind:{in:['notebook','note']},document:{workspaceId:u.workspaceId,status:{notIn:['DELETED','DELETING']}},
    ...(documentId?{documentId}:{}),...(after?{id:{gt:after}}:{})},
   select:{id:true,documentId:true,kind:true,note:true,text:true,location:true,document:{select:{title:true}}},
   orderBy:{id:'asc'},take:48,
  });
  for(const row of rows){
   if(row.kind==='notebook'&&!row.note.trim())continue;
   const content=row.kind==='notebook'?row.note:annotation(row);
   bytes+=Buffer.byteLength(content)+64;
   if(bytes>32*1024*1024)throw new ReadingError('笔记归档超过 32 MB，请按书籍分别导出。',413);
   const book=books.get(row.documentId)??{title:row.document.title,page:'',annotations:[]};books.set(row.documentId,book);
   if(row.kind==='notebook')book.page=content;else book.annotations.push(content);
  }
  if(rows.length<48)break;after=rows[rows.length-1].id;
 }
 if(!books.size)return null;
 const zip=new JSZip(),used=new Set<string>();
 for(const [,book] of [...books].sort(([a],[b])=>a.localeCompare(b))){
  const {page,annotations}=book;
  const md=annotations.length?[page,'## 划线与笔记',annotations.join('\n\n---\n\n')].filter(Boolean).join('\n\n'):page;
  zip.file(fileName(book.title,used),md);
 }
 return zip.generateAsync({type:'arraybuffer',compression:'DEFLATE',compressionOptions:{level:3}});
}
