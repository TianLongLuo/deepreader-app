import {readingUser} from '@/server/reading/http';
import {saveNote,listNotes} from '@/server/personal-notes/store';
import {failure,filters,paging,headers,readNote} from '@/server/personal-notes/http';
export async function GET(req:Request){
 try{const owner=await readingUser();return Response.json(await listNotes(owner,{...filters(req),...paging(req)}),{headers});}catch(e){return failure(e)}
}
export async function POST(req:Request){
 try{const owner=await readingUser();const note=await saveNote(owner,await readNote(req));return Response.json({note},{headers});}catch(e){return failure(e)}
}
