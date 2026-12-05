import {readingUser} from '@/server/reading/http';
import NotesLibrary from '@/components/personal-notes/notes-library';
export const metadata={title:'我的笔记 · DeepReader'};
export default async function NotesPage(){
 const owner=await readingUser();
 return <NotesLibrary ownerKey={JSON.stringify([owner.workspaceId,owner.id])}/>;
}
