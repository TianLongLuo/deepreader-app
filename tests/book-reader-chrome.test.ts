// @vitest-environment jsdom
import {afterEach, expect, it, vi} from 'vitest';
import {createElement as h} from 'react';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import ReaderToolbar, {requestReaderChrome} from '@/components/reader/reader-toolbar';

afterEach(cleanup);
const props = () => ({
  title:'Una historia (Z-Library).epub', positionLabel:'已读 42%', immersive:false,
  onPrevious:vi.fn(), onNext:vi.fn(), onContents:vi.fn(), onBookmark:vi.fn(), onFullscreen:vi.fn(), onUtility:vi.fn(),
  appearanceControls:h('label', null,'字号',h('input', {type:'range'})),
  children:h('label', null, '意群阅读',h('input', {type:'checkbox'})),
});
it('summons or dismisses the same non-modal controls from page whitespace without navigating', () => {
  const p=props(); render(h(ReaderToolbar, p));
  const root=document.querySelector('[data-reader-toolbar]')!;
  const send=()=>act(()=>requestReaderChrome('toggle', window));
  expect(root.getAttribute('data-reader-toolbar')).toBe('hidden');
  send(); expect(root.getAttribute('data-reader-toolbar')).toBe('visible');
  expect(screen.getByRole('link',{name:'返回书库'}).getAttribute('href')).toBe('/documents');
  expect(screen.getByText('已读 42%').closest('[data-reader-chrome]')).not.toBeNull();
  expect(screen.queryByRole('checkbox',{name:'意群阅读'})).toBeNull();
  send(); expect(root.getAttribute('data-reader-toolbar')).toBe('hidden');
  expect(p.onNext).not.toHaveBeenCalled();
});
it('discloses appearance and learning settings on demand and restores keyboard focus on Escape', () => {
  render(h(ReaderToolbar, props()));
  fireEvent.click(screen.getByRole('button',{name:'展开阅读工具栏'}));
  const aa=screen.getByRole('button',{name:'字体与版式'});
  fireEvent.click(aa);
  expect(aa.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('slider', {name:'字号'})).toBeTruthy();
  const check=screen.getByRole('checkbox',{name:'意群阅读'}); check.focus(); fireEvent.keyDown(check,{key:'Escape'});
  expect(aa.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(aa);
  fireEvent.keyDown(aa,{key:'Escape'});
  expect(screen.getByRole('button',{name:'展开阅读工具栏'})).toBe(document.activeElement);
});
it('secondary actions open once and return to reading; dismissing never changes reading progress', () => {
  const p=props(); render(h(ReaderToolbar,p));
  act(()=>requestReaderChrome('show', window));
  fireEvent.click(screen.getByRole('button',{name:'更多阅读操作'}));
  fireEvent.click(screen.getByRole('button',{name:'书内搜索'}));
  expect(p.onUtility).toHaveBeenCalledExactlyOnceWith('search');
  expect(document.querySelector('[data-reader-toolbar]')!.getAttribute('data-reader-toolbar')).toBe('hidden');
  act(()=>requestReaderChrome('hide',window));
  expect(p.onPrevious).not.toHaveBeenCalled();
});
it('keeps user-opened controls reachable across the page after closing Aa, but top-edge previews still withdraw', () => {
  vi.useFakeTimers();
  try {
    const tree=render(h(ReaderToolbar,props()));
    const toolbar=tree.container.querySelector('[data-reader-toolbar]')!;
    const surface=tree.container.querySelector('[data-toolbar-surface]')!;
    const hover=tree.container.querySelector('[data-toolbar-hover-zone]')!;
    fireEvent.pointerEnter(hover,{pointerType:'mouse'});
    expect(toolbar.getAttribute('data-reader-toolbar')).toBe('visible');
    fireEvent.pointerLeave(hover,{pointerType:'mouse'});act(()=>vi.advanceTimersByTime(250));
    expect(toolbar.getAttribute('data-reader-toolbar')).toBe('hidden');
    fireEvent.click(screen.getByRole('button',{name:'展开阅读工具栏'}),{detail:1});
    fireEvent.click(screen.getByRole('button',{name:'字体与版式'}));
    fireEvent.click(screen.getByRole('button',{name:'关闭字体与版式'}));
    (document.activeElement as HTMLElement)?.blur();
    fireEvent.pointerLeave(surface,{pointerType:'mouse'});act(()=>vi.advanceTimersByTime(1000));
    expect(toolbar.getAttribute('data-reader-toolbar')).toBe('visible');
    expect(screen.getByRole('button',{name:'下一页'})).toBeTruthy();
    act(()=>requestReaderChrome('hide',window));
    const footer=tree.container.querySelector('[data-toolbar-footer-zone]')!;
    fireEvent.pointerEnter(footer,{pointerType:'mouse'});
    expect(screen.getByRole('button',{name:'下一页'})).toBeTruthy();
  } finally {vi.useRealTimers();}
});
it('exposes one-tap reading tools in a distinct group and keeps their state controlled by the reader', () => {
  const p=props();
  const onFlip=vi.fn(), onNotebook=vi.fn();
  const controls={meaning:{active:true,toggle:vi.fn()},flip:{active:false,toggle:onFlip},vertical:{active:false,toggle:vi.fn()},notebook:{active:false,toggle:onNotebook}};
  const view=render(h(ReaderToolbar,{...p,quickControls:controls}));
  act(()=>requestReaderChrome('show',window));
  const bar=screen.getByRole('group',{name:'阅读快捷开关'});
  const labels=['意群阅读','语义翻牌','垂直阅读','笔记'];
  expect(Array.from(bar.querySelectorAll('button'),b=>b.textContent)).toEqual(labels);
  const flip=screen.getByRole('button',{name:'语义翻牌'}),note=screen.getByRole('button',{name:'笔记'});
  expect(flip.getAttribute('aria-pressed')).toBe('false');
  expect(screen.getByRole('button',{name:'意群阅读'}).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(flip); expect(onFlip).toHaveBeenCalledOnce();
  fireEvent.click(note); expect(onNotebook).toHaveBeenCalledOnce();
  view.rerender(h(ReaderToolbar,{...p,quickControls:{...controls,flip:{active:true,toggle:onFlip},notebook:{active:true,toggle:onNotebook}}}));
  expect(flip.getAttribute('aria-pressed')).toBe('true');
  expect(note.getAttribute('aria-expanded')).toBe('true');
  expect(note.getAttribute('aria-controls')).toBe('reader-notebook');
  expect(screen.getByRole('button',{name:'字体与版式'}).getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByRole('button',{name:'更多阅读操作'}).getAttribute('aria-expanded')).toBe('false');
});
it('keeps the notebook accessible on formats without interactive prose or pagination', () => {
  const p=props(),toggle=vi.fn();
  render(h(ReaderToolbar,{...p,quickControls:{notebook:{active:true,toggle}}}));
  act(()=>requestReaderChrome('show',window));
  const list=screen.getByRole('group',{name:'阅读快捷开关'});
  expect([...list.querySelectorAll('button')].map(b=>b.textContent)).toEqual(['笔记']);
  expect(screen.getByRole('button',{name:'笔记'}).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button',{name:'笔记'}));expect(toggle).toHaveBeenCalledOnce();
});
