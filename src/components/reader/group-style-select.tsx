'use client';
import { useReaderStore, type GroupStyle } from '@/hooks/use-reader-store';

export default function GroupStyleSelect() {
  const style = useReaderStore(s => s.groupStyle);
  const setStyle = useReaderStore(s => s.setGroupStyle);
  return <label className="inline-flex items-center justify-between gap-2 text-sm">
    意群样式
    <select className="min-h-9 rounded-lg border border-border bg-card px-2 text-sm text-foreground"
      value={style} onChange={e => setStyle(e.target.value as GroupStyle)}>
      <option value="color">柔和彩底</option>
      <option value="mono">黑灰交替</option>
      <option value="underline">轻下划线</option>
    </select>
  </label>;
}
