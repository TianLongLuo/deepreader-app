import {createHash,randomUUID} from 'node:crypto';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {prisma} from '@/lib/prisma';
import {ReadingError,requireDocument} from './reading.service';

export type NoteScope={id:string;workspaceId:string};
export type BookPage={markdown:string;revision:string|null};
export const PAGE_LIMIT=200_000;
const inputSchema=z.object({markdown:z.string(),revision:z.string().uuid().nullable()}).strict();
const blank=():BookPage=>({markdown:'',revision:null});
const snapshot=(row:{note:string;text:string}|null):BookPage=>row?{markdown:row.note,revision:row.text}:blank();
const scope=(u:NoteScope,documentId:string)=>({userId:u.id,documentId,kind:'notebook',document:{workspaceId:u.workspaceId,status:{notIn:['DELETED','DELETING']}}});
const keyFor=(u:NoteScope,documentId:string)=>'notebook:'+createHash('sha256').update(JSON.stringify([u.id,documentId])).digest('hex');
export class NotebookConflict extends ReadingError{
 constructor(public current:BookPage){super('此书笔记已在其他窗口更新，你的草稿仍被保留。',409);}
}
export async function getBookPage(u:NoteScope,documentId:string):Promise<BookPage>{
 await requireDocument(documentId,u.workspaceId);
 return snapshot(await prisma.readingEntry.findFirst({where:scope(u,documentId),select:{note:true,text:true}}));
}
export async function putBookPage(u:NoteScope,documentId:string,input:unknown):Promise<BookPage>{
 const data=inputSchema.parse(input);
 if(data.markdown.length>PAGE_LIMIT)throw new ReadingError('单本笔记最多保存 20 万字符。',413);
 await requireDocument(documentId,u.workspaceId);
 const next=randomUUID();
 // A notebook is a private, document-bound entry with a reserved kind; note stores Markdown,
 // text stores an opaque generation. A stale write can never succeed via the regular note routes.
 if(data.revision===null){
  try{
   await prisma.readingEntry.create({data:{kind:'notebook',userId:u.id,documentId,dedupKey:keyFor(u,documentId),text:next,note:data.markdown}});
  }catch(e){
   if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw new NotebookConflict(await getBookPage(u,documentId));
   throw e;
  }
 }else{
  const changed=await prisma.readingEntry.updateMany({where:{...scope(u,documentId),text:data.revision},data:{note:data.markdown,text:next}});
  if(!changed.count)throw new NotebookConflict(await getBookPage(u,documentId));
 }
 return {markdown:data.markdown,revision:next};
}
