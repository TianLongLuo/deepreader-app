'use client';

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';

type Bookmark = { id: string; label: string; location: string; createdAt: string };
type Props = {
  bookmarks: readonly Bookmark[];
  onSelect: (bookmark: Bookmark) => void;
  onDelete: (id: string) => Promise<void>;
  emptyState?: ReactNode;
  onEmptyFocus?: () => void;
};
type NextFocus = { action: 'jump' | 'trash'; id: string } | { action: 'cancel' | 'confirm' | 'empty' };
const buttonStyle = 'rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring disabled:opacity-50';
const actionStyle = buttonStyle + ' min-h-11 min-w-11 px-3 text-sm font-medium transition-colors';

export default function BookmarkList({ bookmarks, onSelect, onDelete, emptyState, onEmptyFocus }: Props) {
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState('');
  const inFlight = useRef(false);
  const nextFocus = useRef<NextFocus | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const jumps = useRef(new Map<string, HTMLButtonElement>());
  const deletes = useRef(new Map<string, HTMLButtonElement>());
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const questionId = useId();

  // Move focus only as a result of an explicit action, after React has
  // replaced/removed the affected buttons. Rendering the list never takes focus.
  useLayoutEffect(() => {
    const target = nextFocus.current;
    if (!target) return;
    nextFocus.current = null;
    if (target.action === 'empty') {
      if (onEmptyFocus) onEmptyFocus(); else root.current?.focus();
    } else {
      const el = target.action === 'jump' ? jumps.current.get(target.id)
        : target.action === 'trash' ? deletes.current.get(target.id)
        : target.action === 'cancel' ? cancel.current : confirm.current;
      el?.focus();
    }
  });

  function begin(id: string) {
    if (inFlight.current) return;
    nextFocus.current = { action: 'cancel' };
    setError(false); setNotice(''); setActive(id);
  }
  function cancelDelete(id: string) {
    if (inFlight.current) return;
    nextFocus.current = { action: 'trash', id };
    setError(false); setActive(null);
  }
  async function remove(bookmark: Bookmark, index: number) {
    if (inFlight.current || active !== bookmark.id) return;
    inFlight.current = true;
    setPending(true); setError(false);
    const neighbor = bookmarks[index + 1] ?? bookmarks[index - 1];
    // Don't pull focus back if the reader tabbed to another control while waiting.
    const canMoveFocus = () => {
      const document = root.current?.ownerDocument;
      return !!document && (document.activeElement === document.body || document.activeElement === cancel.current || document.activeElement === confirm.current);
    };
    try {
      await onDelete(bookmark.id);
      if (canMoveFocus()) nextFocus.current = neighbor ? { action: 'jump', id: neighbor.id } : { action: 'empty' };
      setActive(null); setNotice('已删除书签：' + bookmark.label);
    } catch {
      if (canMoveFocus()) nextFocus.current = { action: 'confirm' };
      setError(true);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <div ref={root} tabIndex={-1}>
    <span role="status" className="sr-only">{notice}</span>
    {bookmarks.length ? <ul className="space-y-2" aria-label="已保存的书签">
      {bookmarks.map((bookmark, index) => <li key={bookmark.id} className="rounded-2xl border border-border bg-card">
        <div className="flex items-center gap-1 pr-1">
          <button type="button" className={buttonStyle + ' min-h-11 min-w-0 flex-1 px-3 py-3 text-left hover:bg-muted'}
            aria-label={'跳转到书签：' + bookmark.label} data-bookmark-jump={bookmark.id} onClick={() => onSelect(bookmark)}
            ref={el => { if (el) jumps.current.set(bookmark.id, el); else jumps.current.delete(bookmark.id); }}>
            <span className="block text-sm font-medium [overflow-wrap:anywhere]">{bookmark.label}</span>
            <time dateTime={bookmark.createdAt} className="mt-1 block text-xs text-muted-foreground">{new Date(bookmark.createdAt).toLocaleString()}</time>
          </button>
          {active !== bookmark.id && <button type="button" className={buttonStyle + ' inline-grid size-11 shrink-0 place-items-center text-muted-foreground hover:bg-muted hover:text-destructive'}
            aria-label={'删除书签：' + bookmark.label} title="删除书签" disabled={pending} onClick={() => begin(bookmark.id)}
            ref={el => { if (el) deletes.current.set(bookmark.id, el); else deletes.current.delete(bookmark.id); }}>
            <Trash2 size={17} aria-hidden="true"/>
          </button>}
        </div>
        {active === bookmark.id && <div role="group" aria-labelledby={questionId} className="border-t border-border p-2"
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelDelete(bookmark.id); } }}>
          <p id={questionId} className="px-1 text-sm font-medium [overflow-wrap:anywhere]">删除「{bookmark.label}」？</p>
          {error && <p role="alert" className="px-1 pt-1 text-xs text-destructive">删除失败，书签仍保留。请重试。</p>}
          <div className="mt-1 flex flex-wrap justify-end gap-1">
            <button type="button" ref={cancel} disabled={pending} className={actionStyle + ' hover:bg-muted'} onClick={() => cancelDelete(bookmark.id)}>取消</button>
            <button type="button" ref={confirm} disabled={pending} className={actionStyle + ' text-destructive hover:bg-muted'} onClick={() => void remove(bookmark, index)}>
              {pending ? '正在删除…' : '确认删除'}
            </button>
          </div>
        </div>}
      </li>)}
    </ul> : emptyState ?? <p className="rounded-2xl border border-dashed border-border px-3 py-4 text-sm">还没有书签。</p>}
  </div>;
}
