import {readingUser,readingFailure} from '@/server/reading/http';
import {ReadingError} from '@/server/reading/reading.service';
import {makeNotebookZip} from '@/server/reading/notebook-export';

export async function GET(req:Request){
 try{
  const u=await readingUser(),documentId=new URL(req.url).searchParams.get('documentId');
  if(documentId!==null&&(!documentId||documentId.length>200))throw new ReadingError('书籍编号有误。',400);
  const bytes=await makeNotebookZip(u,documentId??undefined);
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
  return bytes?new Response(bytes,{headers:{...headers,'Content-Type':'application/zip','Content-Disposition':'attachment; filename="deepreader-notes.zip"'}}):new Response(null,{status:204,headers});
 }catch(e){return readingFailure(e);}
}
