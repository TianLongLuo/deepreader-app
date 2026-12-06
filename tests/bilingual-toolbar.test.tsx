// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,renderHook,screen} from '@testing-library/react';
import ReaderToolbar,{requestReaderChrome} from '@/components/reader/reader-toolbar';
import {useBilingualPreference} from '@/components/reader/bilingual-preference';
afterEach(()=>{cleanup();localStorage.clear();});
it('keeps bilingual reading off for other books and accounts; remembers an explicit opt-in after reload',()=>{
 const h=renderHook(({u,b})=>useBilingualPreference(u,b),{initialProps:{u:'a',b:'b'}});
 expect(h.result.current.choice).toBe('unset');
 act(()=>h.result.current.choose(true)); expect(h.result.current.choice).toBe('on');
 h.rerender({u:'a',b:'c'});expect(h.result.current.choice).toBe('unset');
 h.rerender({u:'z',b:'b'});expect(h.result.current.choice).toBe('unset');
 h.rerender({u:'a',b:'b'});expect(h.result.current.choice).toBe('on');
 h.unmount(); const again=renderHook(()=>useBilingualPreference('a','b'));
 expect(again.result.current.choice).toBe('on');act(()=>again.result.current.choose(false));expect(again.result.current.choice).toBe('off');
});
it('explains sending before first use, cancels without a call, allows opt-in and direct toggling afterwards',()=>{
 const toggle=vi.fn(), retry=vi.fn();
 const p={title:'Synthetic book',immersive:false,onPrevious:vi.fn(),onNext:vi.fn(),onBookmark:vi.fn(),onContents:vi.fn(),onFullscreen:vi.fn()};
 const notebook={active:false,toggle:vi.fn()};
 const view=render(<ReaderToolbar {...p} quickControls={{notebook,bilingual:{active:false,toggle,needsConsent:true,status:'idle',retry}}}/>);
 act(()=>requestReaderChrome('show',window));
 const button=()=>screen.getByRole('button',{name:'双语对照'});
 fireEvent.click(button());expect(screen.getByText(/发送给你配置的 AI/)).toBeTruthy();expect(toggle).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'暂不开启'}));expect(toggle).not.toHaveBeenCalled();
 fireEvent.click(button());fireEvent.click(screen.getByRole('button',{name:'开启本书对照'}));expect(toggle).toHaveBeenCalledTimes(1);
 view.rerender(<ReaderToolbar {...p} quickControls={{notebook,bilingual:{active:true,toggle,needsConsent:false,status:'error',retry}}}/>);
 expect(button().getAttribute('aria-pressed')).toBe('true');fireEvent.click(screen.getByRole('button',{name:'重试翻译'})); expect(retry).toHaveBeenCalledOnce();
 fireEvent.click(button());expect(toggle).toHaveBeenCalledTimes(2);
});
