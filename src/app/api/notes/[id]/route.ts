import {readingUser} from '@/server/reading/http';
import {getNote} from '@/server/personal-notes/store';
import {failure,headers,noteId} from '@/server/personal-notes/http';
export async function GET(_req:Request,{params}:{params:Promise<{id:string}>}){
 try{const owner=await readingUser();const note=await getNote(owner,noteId.parse((await params).id));
 return note?Response.json({note},{headers}):Response.json({error:'未找到这则笔记。'},{status:404,headers});}catch(e){return failure(e)}
}
