import {expect,it} from 'vitest';
import {nextBookmarkLabel} from '@/components/reader/bookmark-label';
it('new unnamed bookmarks do not reuse a number still on screen after a deletion',()=>{
 const rows=[{label:'Bookmark 2'},{label:'Chapter 7'}];
 expect(nextBookmarkLabel([rows[0]])).toBe('Bookmark 3');
 expect(nextBookmarkLabel(rows)).toBe('Bookmark 3');
 expect(nextBookmarkLabel([{label:'Bookmark 1'}])).toBe('Bookmark 2');
 expect(nextBookmarkLabel([])).toBe('Bookmark 1');
});
