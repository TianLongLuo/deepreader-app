'use client';
import GroupStyleSelect from '@/components/reader/group-style-select';
import {useId} from 'react';
import * as Switch from '@radix-ui/react-switch';
import {useReadingPreferences} from '@/components/reader/reading-preferences';
import {useUIPreferences} from '@/hooks/use-ui-preferences';
import {useReaderStore} from '@/hooks/use-reader-store';
import type {UITheme} from '@/lib/ui-preferences';
export default function AppearanceSettings({userId}:{userId:string}){
 const {theme,setTheme}=useUIPreferences();const reader=useReaderStore();
 const {preferences,setAutoPronounce}=useReadingPreferences(userId);
 const pronunciationDescriptionId=useId();
 return <div className="space-y-6">
  <section className="rounded-xl border border-border bg-card p-5"><h2 className="font-semibold">外观</h2><p className="mt-1 text-sm text-muted-foreground">日间与夜间切换同步阅读外观；暖纸偏好会保留。</p><div className="mt-4 flex flex-wrap gap-2">{[['system','跟随系统'],['light','浅色'],['dark','深色']].map(([v,label])=><button key={v} aria-pressed={theme===v} onClick={()=>setTheme(v as UITheme)} className={'native-action '+(theme===v?'ring-2 ring-primary':'')}>{label}</button>)}</div></section>
  <section className="rounded-xl border border-border bg-card p-5"><h2 className="mb-4 font-semibold">阅读偏好</h2><div className="grid gap-5 sm:grid-cols-3"><label className="text-sm">纸色<select className="native-field mt-2" value={reader.theme} onChange={e=>reader.setTheme(e.target.value as 'light'|'dark'|'sepia')}><option value="light">白纸</option><option value="sepia">暖纸</option><option value="dark">深色</option></select></label><label className="text-sm">字号 · {reader.fontSize}px<input className="mt-4 block w-full accent-primary" type="range" min="14" max="32" value={reader.fontSize} onChange={e=>reader.setTypography(+e.target.value,reader.lineHeight)}/></label><label className="text-sm">行距 · {reader.lineHeight}<input className="mt-4 block w-full accent-primary" type="range" min="1.3" max="2.4" step=".1" value={reader.lineHeight} onChange={e=>reader.setTypography(reader.fontSize,+e.target.value)}/></label></div>
   <div className="mt-5"><GroupStyleSelect/></div>
   <div className="mt-5 flex items-center justify-between gap-4 border-t border-border pt-4">
    <div>
     <p className="text-sm font-medium">自动发音</p>
     <p id={pronunciationDescriptionId} className="mt-1 text-sm text-muted-foreground">在此设备上，查词时自动朗读单词。</p>
    </div>
    <Switch.Root type="button" aria-label="自动发音" aria-describedby={pronunciationDescriptionId} checked={preferences.autoPronounce} onCheckedChange={setAutoPronounce} className="group grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg focus-visible:ring-2 focus-visible:ring-ring">
     <span aria-hidden="true" className="relative h-6 w-10 rounded-full border border-border bg-muted group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary">
      <Switch.Thumb className="absolute top-0.5 left-0.5 block size-[18px] rounded-full bg-white shadow-sm motion-safe:transition-transform data-[state=checked]:translate-x-4"/>
     </span>
    </Switch.Root>
   </div>
  </section>
 </div>;
}
