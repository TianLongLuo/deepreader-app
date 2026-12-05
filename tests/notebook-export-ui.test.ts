// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {createElement} from 'react';
import ReadingRecords from '@/components/study/reading-records';
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});
it('exports the personal notebook bundle independently of the legacy reading records filter',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json({items:[]})).mockResolvedValueOnce(new Response(new Uint8Array([80,75]),{headers:{'content-type':'application/zip'}}));
 vi.stubGlobal('fetch',fetcher);const mockCreate=vi.fn(()=> 'blob:notebook-download');
 vi.stubGlobal('URL',Object.assign(class extends URL{},{createObjectURL:mockCreate,revokeObjectURL:vi.fn()}));
 const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){expect(this.download).toBe('deepreader-notes.zip');});
 render(createElement(ReadingRecords));expect(await screen.findByText('暂无匹配的记录。')).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'导出笔记 ZIP'}));
 await waitFor(()=>expect(click).toHaveBeenCalledOnce());expect(mockCreate).toHaveBeenCalledOnce();expect(screen.getByText('已生成 Markdown 笔记压缩包。')).toBeTruthy();
});
