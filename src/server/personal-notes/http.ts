import {z} from 'zod';
import {NotesError} from './store';
import {ReadingError} from '@/server/reading/reading.service';

export const headers={'Cache-Control':'private, no-store'};
export const noteId=z.string().uuid();
const saveInput=z.object({id:noteId,revision:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),body:z.string().max(20_000).refine(s=>!!s.trim()),context:z.string().max(2_000).optional()}).strict();
const filter=z.object({q:z.string().trim().max(200).optional(),category:z.string().max(80).optional(),status:z.enum(['classified','pending','failed']).optional()});
const page=z.object({offset:z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),limit:z.coerce.number().int().min(1).max(100).default(30)});
export function filters(req:Request){return filter.parse(Object.fromEntries(new URL(req.url).searchParams))}
export function paging(req:Request){return page.parse(Object.fromEntries(new URL(req.url).searchParams))}
export function failure(e:unknown){
 let status=500,message='笔记服务暂时不可用，请稍后重试。';
 if(e instanceof z.ZodError){status=400;message='笔记内容或筛选条件有误。'}
 else if(e instanceof NotesError || e instanceof ReadingError){status=e.status;message=e.message;}
 else if(e instanceof Error&&e.message==='Authentication required'){status=401;message='请先登录，再打开私人笔记。'}
 return Response.json({error:message},{status,headers});
}
export async function readNote(req:Request){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new ReadingError('需要 JSON 格式的笔记。',415);
 const reader=req.body?.getReader();if(!reader)throw new ReadingError('缺少笔记内容。',400);
 const decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,result='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;
   bytes+=value.byteLength;if(bytes>140_000){await reader.cancel();throw new ReadingError('笔记过长。',413);}
   result+=decoder.decode(value,{stream:true});}
   return saveInput.parse(JSON.parse(result+decoder.decode()));
 }catch(e){if(e instanceof ReadingError||e instanceof z.ZodError)throw e;throw new ReadingError('笔记格式有误。',400);}
 finally{reader.releaseLock()}
}
