import {readingUser} from '@/server/reading/http';
import {exportNotes} from '@/server/personal-notes/store';
import {failure,filters,headers} from '@/server/personal-notes/http';
export async function GET(req:Request){
 try{
  const owner=await readingUser(), notes=await exportNotes(owner,filters(req));
  if(!notes.length)return new Response(null,{status:204,headers});
  const now=new Date().toISOString();
  const md=['---','format: deepreader-notes/v1','exported_at: '+JSON.stringify(now),'count: '+notes.length,'---','','# 我的笔记',''];
  for(const [i,n] of notes.entries()){
   md.push('## 笔记 '+(i+1),'','- ID：'+n.id,'- 创建时间：'+n.createdAt,'- 修改时间：'+n.updatedAt,
    '- 分类：'+(n.category||'未分类'),'- 归类状态：'+({pending:'待归类',classified:'已归类',failed:'未归类'}[n.status]),'','### 我的记录','',n.body,'','---','');
  }
  return new Response(md.join('\n'),{headers:{...headers,'Content-Type':'text/markdown; charset=utf-8','X-Content-Type-Options':'nosniff','Content-Disposition':'attachment; filename="deepreader-notes-'+now.slice(0,10)+'.md"'}});
 }catch(e){return failure(e)}
}
