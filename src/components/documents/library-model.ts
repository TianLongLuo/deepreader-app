/** Presentation only. Keep source names intact for metadata, search and explicit rename. */
export function libraryDisplayTitle(raw:string):string{
 const title=raw.trim().replace(/\.(?:epub|pdf)$/iu,'').replace(/\s*(?:\(Z[- ]Library\)|\[Z[- ]Library\])$/iu,'').trim();
 return title||raw.trim()||'未命名书籍';
}
function searchKey(input:string){return input.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase().trim();}
export function filterLibrary<T extends {title:string}>(items:T[],query:string):T[]{const key=searchKey(query);return items.filter(i=>searchKey(i.title).includes(key)||searchKey(libraryDisplayTitle(i.title)).includes(key));}
export function libraryEmptyKind(total:number,visible:number){return total===0?'empty':visible===0?'filtered':null;}
type LibraryRecord={title:string;createdAt:Date|string;status:string;parseStatus:string;readingProgress?:{updatedAt:string|Date;percentage:number}[]};
export type LibrarySort='recent'|'upload'|'title';
export const canOpenBook=(book:LibraryRecord)=>book.status!=='DELETING'&&book.status!=='DELETED'&&book.parseStatus==='COMPLETED';
function time(stamp:string|Date|undefined){const ms=stamp?new Date(stamp).getTime():0;return Number.isFinite(ms)?ms:0;}
export function libraryPercentage(book:LibraryRecord):number|null{
 const p=book.readingProgress?.[0]?.percentage;
 return typeof p==='number'&&Number.isFinite(p)?Math.min(100,Math.max(0,Math.round(p))):null;
}
export function libraryResume<T extends LibraryRecord>(items:T[]):T|undefined {
 let result:T|undefined;
 for(const book of items){if(!canOpenBook(book)||!book.readingProgress?.length)continue;
  if(!result||time(book.readingProgress[0].updatedAt)>time(result.readingProgress?.[0]?.updatedAt))result=book;
 }
 return result;
}
const titles=new Intl.Collator('zh-Hans',{sensitivity:'base',numeric:true});
export function sortLibrary<T extends LibraryRecord>(items:T[],sort:LibrarySort):T[]{
 if(sort==='title')return [...items].sort((a,b)=>titles.compare(libraryDisplayTitle(a.title),libraryDisplayTitle(b.title)));
 const date=(book:T)=>time(sort==='recent'?book.readingProgress?.[0]?.updatedAt:book.createdAt);
 return [...items].sort((a,b)=>date(b)-date(a)||time(b.createdAt)-time(a.createdAt));
}
