import {getBookPage,putBookPage,NotebookConflict,PAGE_LIMIT} from '@/server/reading/notebook';
import {readingUser,readingFailure} from '@/server/reading/http';
import {ReadingError} from '@/server/reading/reading.service';

type Context={params:Promise<{id:string}>};
const headers={'Cache-Control':'private, no-store'};
async function parseInput(req:Request){
 // JSON may escape a UTF-16 code unit using six bytes. Enforce a bound even on chunked bodies.
 const limit=6*PAGE_LIMIT+1024;
 if(Number(req.headers.get('content-length'))>limit)throw new ReadingError('笔记超出大小限制。',413);
 const reader=req.body?.getReader();if(!reader)throw new ReadingError('缺少笔记内容。',400);
 const decoder=new TextDecoder('utf-8',{fatal:true});let json='',size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>limit){await reader.cancel();throw new ReadingError('笔记超出大小限制。',413);}json+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(json+decoder.decode());
 }catch(error){if(error instanceof ReadingError)throw error;throw new ReadingError('笔记格式有误。',400);}
 finally{reader.releaseLock();}
}
export async function GET(_req:Request,{params}:Context){
 try{return Response.json(await getBookPage(await readingUser(),(await params).id),{headers});}catch(e){return readingFailure(e);}
}
export async function PUT(req:Request,{params}:Context){
 try{const u=await readingUser();return Response.json(await putBookPage(u,(await params).id,await parseInput(req)),{headers});}
 catch(e){if(e instanceof NotebookConflict)return Response.json({error:e.message,current:e.current},{status:409,headers});return readingFailure(e);}
}
