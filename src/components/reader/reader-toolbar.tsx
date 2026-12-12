'use client';

import Link from 'next/link';
import {libraryDisplayTitle} from '@/components/documents/library-model';
import {useCallback, useEffect, useId, useRef, useState, type ReactNode} from 'react';
import {ArrowLeft, BookmarkPlus, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, List, Maximize2, Minimize2, MessageCircle, NotebookPen, Search, X} from 'lucide-react';

type ChromeAction = 'toggle' | 'show' | 'hide';
const chromeEvent = 'deepreader:reading-controls';

/** Both the iframe and the outer reading surface address the one mounted toolbar. */
export function requestReaderChrome(action: ChromeAction, owner?: Window) {
  if (!owner && typeof window === 'undefined') return;
  (owner ?? window).dispatchEvent(new CustomEvent<ChromeAction>(chromeEvent, {detail:action}));
}

export type ReadingToggle = {active:boolean; toggle:()=>void};
type QuickReadingControls = {
  meaning?: ReadingToggle;
  flip?: ReadingToggle;
  bilingual?: ReadingToggle & {needsConsent:boolean;status:'idle'|'loading'|'ready'|'error';retry:()=>void};
  vertical?: ReadingToggle;
  notebook: ReadingToggle;
};
const quickLabels = {meaning:'意群阅读',flip:'语义翻牌',bilingual:'双语对照',vertical:'垂直阅读',notebook:'笔记'} as const;
export type ReaderToolbarProps = {
  quickControls?: QuickReadingControls;
  title: string;
  navigationKind?: 'page' | 'screen';
  onUtility?: (tab:string) => void;
  positionLabel?: string;
  onPrevious: () => void;
  onNext: () => void;
  onBookmark: () => void;
  onContents: () => void;
  onFullscreen: () => void;
  immersive: boolean;
  previousDisabled?: boolean;
  nextDisabled?: boolean;
  bookmarkDisabled?: boolean;
  appearanceControls?: ReactNode;
  children?: ReactNode;
};

const iconControl = 'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40';
const menuAction = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium hover:bg-muted disabled:opacity-40 [&>svg]:size-[18px]';
const surface = 'border border-border bg-card text-foreground shadow-[0_6px_24px_-12px_rgba(0,0,0,.29)]';
type Panel = 'appearance' | 'actions' | 'bilingual';

export default function ReaderToolbar({
  title, navigationKind='page', onUtility, positionLabel, quickControls,
  onPrevious, onNext, onBookmark, onContents, onFullscreen, immersive,
  previousDisabled=false, nextDisabled=false, bookmarkDisabled=false, appearanceControls, children,
}: ReaderToolbarProps) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel|null>(null);
  const restoreFocus = useRef(false);
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const restore = useRef<HTMLButtonElement>(null);
  const appearanceButton = useRef<HTMLButtonElement>(null), menuButton = useRef<HTMLButtonElement>(null);
  const bilingualButton=useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>|null>(null);
  const pinned = useRef(false);
  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);
  const show = useCallback((persistent=false) => {
    cancelClose();
    if (persistent) pinned.current = true;
    setOpen(true);
  }, [cancelClose]);
  const hide = useCallback((focus=false) => {
    cancelClose();
    pinned.current = false;
    restoreFocus.current=focus; setPanel(null); setOpen(false);
  }, [cancelClose]);

  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current=false; restore.current?.focus({preventScroll:true});
    }
  }, [open]);
  useEffect(() => {
    const owner = root.current?.ownerDocument.defaultView;
    if (!owner) return;
    const command = (event:Event) => {
      const action = (event as CustomEvent<ChromeAction>).detail;
      if (action === 'hide' || (action === 'toggle' && open)) hide();
      else if (action === 'toggle' || action === 'show') show(true);
    };
    owner.addEventListener(chromeEvent, command);
    return () => owner.removeEventListener(chromeEvent, command);
  }, [open, hide, show]);
  useEffect(() => cancelClose, [cancelClose]);

  const scheduleClose = () => {
    cancelClose();
    if (pinned.current) return;
    closeTimer.current = setTimeout(() => {
      const active = root.current?.ownerDocument.activeElement;
      if (active && root.current?.contains(active) && active.matches(':focus-visible')) return;
      hide();
    }, 200);
  };
  const togglePanel = (value:Panel) => {
    show(true);
    setPanel(panel === value ? null : value);
  };
  const closePanel = () => {
    if (panel === 'appearance') appearanceButton.current?.focus({preventScroll:true});
    if (panel === 'actions') menuButton.current?.focus({preventScroll:true});
    if (panel === 'bilingual') bilingualButton.current?.focus({preventScroll:true});
    setPanel(null);
  };
  const perform = (fn:() => void) => { hide(); fn(); };
  const navigationLabel = navigationKind === 'screen' ? '屏' : '页';

  return (
    <header ref={root} data-reader-chrome="" data-reader-utility="" data-reader-toolbar={open?'visible':'hidden'}
      className="pointer-events-none absolute inset-0 z-30"
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault(); event.stopPropagation();
        if (panel) closePanel(); else hide(true);
      }}>
      <div className="relative h-0 w-full">
        <div data-toolbar-hover-zone="" aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-3 [@media(hover:hover)]:pointer-events-auto"
          onPointerEnter={event => {if (event.pointerType !== 'touch') show();}} onPointerLeave={scheduleClose}/>
        <button ref={restore} type="button" tabIndex={open?-1:0} aria-hidden={open}
          aria-label="展开阅读工具栏" title="展开阅读工具栏" aria-expanded={open} aria-controls={id+'-bar'}
          className={iconControl+' absolute right-[max(.5rem,env(safe-area-inset-right))] top-[max(.25rem,env(safe-area-inset-top))] bg-card/90 text-muted-foreground '+(open?'invisible':'pointer-events-auto opacity-65 hover:opacity-100 focus-visible:opacity-100 [@media(hover:hover)]:opacity-0')}
          onClick={event=>{show(true); if(event.detail===0)requestAnimationFrame(()=>appearanceButton.current?.focus({preventScroll:true}));}}>
          <ChevronDown size={17} aria-hidden="true"/>
        </button>
      </div>

      <div id={id+'-bar'} data-toolbar-surface="" inert={!open} aria-hidden={!open}
        className={'absolute inset-x-0 top-0 mx-auto flex max-h-full max-w-3xl flex-col pb-[max(.5rem,env(safe-area-inset-bottom))] px-[max(.5rem,env(safe-area-inset-left),env(safe-area-inset-right))] pt-[max(.4rem,env(safe-area-inset-top))] transition-[opacity,transform] duration-150 motion-reduce:transition-none '+(open?'translate-y-0 opacity-100':'-translate-y-2 opacity-0')}
        onPointerEnter={event => {if (event.pointerType !== 'touch') cancelClose();}}
        onPointerLeave={event => {if (event.pointerType !== 'touch') scheduleClose();}}>
        <div className={surface+' '+(open?'pointer-events-auto ':'')+'flex min-w-0 shrink-0 flex-wrap items-center gap-x-0.5 rounded-[1.125rem] px-1 py-0.5 sm:gap-x-2 sm:px-2'}>
          <Link href="/documents" aria-label="返回书库" title="返回书库"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full px-1 text-sm font-medium text-primary hover:bg-muted sm:px-3">
            <ArrowLeft size={18} aria-hidden="true"/><span className="hidden sm:inline">书库</span>
          </Link>
          <h1 className="min-w-0 flex-1 truncate px-1 text-sm font-semibold tracking-tight" title={title}>{libraryDisplayTitle(title)}</h1>
          <button ref={appearanceButton} type="button" aria-label="字体与版式" title="字体与版式" aria-expanded={panel==='appearance'} aria-controls={id+'-appearance'}
            className={iconControl+' aria-expanded:bg-muted'} onClick={()=>togglePanel('appearance')}><span aria-hidden="true" className="font-serif text-[21px] leading-none tracking-tight">Aa</span></button>
          <button type="button" className={iconControl} aria-label="打开目录与书签" title="目录与书签" onClick={()=>perform(onContents)}><List size={19} aria-hidden="true"/></button>
          <button ref={menuButton} type="button" aria-label="更多阅读操作" title="更多阅读操作" aria-expanded={panel==='actions'} aria-controls={id+'-actions'}
            className={iconControl+' aria-expanded:bg-muted'} onClick={()=>togglePanel('actions')}><Ellipsis size={20} aria-hidden="true"/></button>
          {quickControls && <div role="group" aria-label="阅读快捷开关"
            className="flex w-full min-w-0 basis-full items-stretch gap-1 border-t border-border pt-0.5 sm:ml-0.5 sm:w-auto sm:basis-auto sm:border-t-0 sm:border-l sm:pt-0 sm:pl-2">
            {(Object.keys(quickLabels) as Array<keyof QuickReadingControls>).map(key=>{
              const control=quickControls[key]; if(!control)return null;
              return <button key={key} ref={key==='bilingual'?bilingualButton:undefined} type="button" aria-pressed={control.active}
                aria-expanded={key==='notebook'?control.active:key==='bilingual'&&quickControls.bilingual?.needsConsent?panel==='bilingual':undefined} aria-controls={key==='notebook'?'reader-notebook':key==='bilingual'&&panel==='bilingual'?id+'-bilingual':undefined}
                title={key==='meaning'?'按意群标记正文；首次分析使用已配置模型的额度。':key==='bilingual'?'在原文下显示中文译文':undefined}
                className="relative inline-flex min-h-11 min-w-11 flex-1 items-center justify-center rounded-xl px-1.5 text-center text-[13px] leading-tight text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:text-foreground sm:flex-none sm:px-2"
                onClick={()=>{if(key==='bilingual'&&quickControls.bilingual?.needsConsent){togglePanel('bilingual');return;}show(true);setPanel(null);control.toggle();}}>
                {quickLabels[key]}
                {control.active&&<span aria-hidden="true" className="absolute bottom-1 left-1/2 h-0.5 w-3 -translate-x-1/2 rounded-full bg-primary"/>}
              </button>;
            })}
          </div>}
        </div>
        {open&&!panel&&quickControls?.bilingual?.active&&['error','loading'].includes(quickControls.bilingual.status)&&<div role="status" className={surface+' pointer-events-auto ml-auto mt-1 flex items-center gap-2 rounded-xl px-3 py-1 text-xs'}>
          {quickControls.bilingual.status==='loading'?'正在翻译当前页…':'本页翻译未完成，原文仍可阅读。'}
          {quickControls.bilingual.status==='error'&&<button type="button" className="min-h-11 text-primary" onClick={quickControls.bilingual.retry}>重试翻译</button>}
        </div>}
        {open && panel==='bilingual' && quickControls?.bilingual && <section id={id+'-bilingual'} aria-label="开启本书双语对照" className={surface+' pointer-events-auto ml-auto mt-2 w-[min(100%,22rem)] rounded-2xl p-4'}>
          <h2 className="text-base font-semibold">原文下方显示中文译文</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">进入视野的英文或西语段落会完整发送给你配置的 AI，使用你的模型额度。超长段落会跳过。此选择只对这本书生效。</p>
          <div className="mt-3 flex justify-end gap-2"><button type="button" className="min-h-11 rounded-xl px-3 text-sm" onClick={closePanel}>暂不开启</button>
          <button type="button" className="min-h-11 rounded-xl bg-primary px-3 text-sm font-medium text-primary-foreground" onClick={()=>{quickControls.bilingual!.toggle();closePanel();}}>开启本书对照</button></div>
        </section>}
        {open && panel && panel!=='bilingual' && <section id={id+'-'+panel} aria-label={panel==='appearance'?'字体与版式':'阅读操作'}
          className={surface+' pointer-events-auto ml-auto mt-2 min-h-0 max-h-[calc(100dvh-7rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-[1.25rem] p-3 sm:p-4 '+(panel==='appearance'?'w-[min(100%,25rem)]':'w-[min(100%,16rem)]')}>
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 className="pl-2 text-sm font-semibold">{panel==='appearance'?'字体与版式':'阅读操作'}</h2>
            <button type="button" className={iconControl} aria-label={panel==='appearance'?'关闭字体与版式':'关闭阅读操作'} onClick={closePanel}><X size={17} aria-hidden="true"/></button>
          </div>
          {panel==='appearance' ? <>
            {appearanceControls}
            {children && <div className={(appearanceControls?'mt-3 border-t border-border pt-3 ':'')+'space-y-1 [&_label]:min-h-11 [&_select]:min-h-9'}>
              <h3 className="mb-1 px-2 text-sm font-semibold">阅读与学习</h3>{children}
            </div>}
            {!appearanceControls && onUtility && <button className={menuAction} type="button" onClick={()=>perform(()=>onUtility('settings'))}><BookOpen aria-hidden="true"/>阅读设置</button>}
          </> : <div>
            <button type="button" className={menuAction} disabled={bookmarkDisabled} onClick={()=>perform(onBookmark)}><BookmarkPlus aria-hidden="true"/>添加书签</button>
            {onUtility && <>
              <button type="button" className={menuAction} onClick={()=>perform(()=>onUtility('ai'))}><MessageCircle aria-hidden="true"/>问 AI</button>
              <button type="button" className={menuAction} onClick={()=>perform(()=>onUtility('search'))}><Search aria-hidden="true"/>书内搜索</button>
              <button type="button" className={menuAction} onClick={()=>perform(()=>onUtility('notes'))}><NotebookPen aria-hidden="true"/>划线与 AI 阅读</button>
            </>}
            <button type="button" className={menuAction} onClick={()=>perform(onFullscreen)}>{immersive?<Minimize2 aria-hidden="true"/>:<Maximize2 aria-hidden="true"/>}{immersive?'退出全屏':'进入全屏'}</button>
            <button type="button" className={menuAction} onClick={()=>hide(true)}><Check aria-hidden="true"/>收起阅读工具栏</button>
          </div>}
        </section>}
      </div>
      <div data-toolbar-footer-zone="" aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-3 [@media(hover:hover)]:pointer-events-auto"
        onPointerEnter={event => {if (event.pointerType !== 'touch') show();}} onPointerLeave={scheduleClose}/>
      <div role="group" aria-label={navigationKind==='screen'?'逐屏阅读':'翻页'} data-book-progress="" aria-hidden={!open||!!panel} inert={!open||!!panel}
        onPointerEnter={cancelClose} onPointerLeave={scheduleClose}
        className={surface+' absolute bottom-[max(.75rem,env(safe-area-inset-bottom))] left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1 rounded-full px-1 transition-opacity duration-150 motion-reduce:transition-none '+(open&&!panel?'pointer-events-auto opacity-100':'invisible opacity-0')}>
        <button type="button" className={iconControl} aria-label={'上一'+navigationLabel} title={'上一'+navigationLabel} disabled={previousDisabled} onClick={onPrevious}><ChevronLeft size={19} aria-hidden="true"/></button>
        {positionLabel && <span className="min-w-14 truncate px-1 text-center text-xs font-medium tabular-nums text-muted-foreground" title={positionLabel}>{positionLabel}</span>}
        <button type="button" className={iconControl} aria-label={'下一'+navigationLabel} title={'下一'+navigationLabel} disabled={nextDisabled} onClick={onNext}><ChevronRight size={19} aria-hidden="true"/></button>
      </div>
    </header>
  );
}
