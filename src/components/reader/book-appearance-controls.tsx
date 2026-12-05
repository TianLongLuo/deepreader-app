'use client';
import {Check,Minus,Plus} from 'lucide-react';
import {type ReactNode} from 'react';
import {useReaderStore} from '@/hooks/use-reader-store';
import {BOOK_PAPER_PALETTE} from '@/lib/reader-theme';
import type {useReadingPreferences} from './reading-preferences';

type AppearanceController=ReturnType<typeof useReadingPreferences>;
type Format='epub-reflowable'|'epub-fixed'|'pdf-text'|'pdf-original';
const selectClass='min-h-11 max-w-[60%] truncate rounded-lg bg-transparent pl-2 pr-1 text-right text-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary';
const stepClass='inline-flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-30';
const papers=[
 {value:'light',label:'日间'},
 {value:'sepia',label:'暖纸'},
 {value:'dark',label:'夜间'},
] as const;
function Choice<T extends string>({label,value,options,onChange}:{label:string;value:T;options:readonly (readonly [T,string])[];onChange:(value:T)=>void}){
 return <label className="flex min-h-11 items-center justify-between gap-2"><span className="text-sm">{label}</span><select aria-label={label} value={value} onChange={e=>{const option=options.find(([key])=>key===e.target.value);if(option)onChange(option[0]);}} className={selectClass}>{options.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>;
}
function Group({children}:{children:ReactNode}){return <div className="divide-y divide-border border-b border-border">{children}</div>;}
export function BookAppearanceControls({controller,format}:{controller:AppearanceController;format:Format}){
 const {preferences:p}=controller;
 const theme=useReaderStore(s=>s.theme),setTheme=useReaderStore(s=>s.setTheme);
 const size=useReaderStore(s=>s.fontSize),leading=useReaderStore(s=>s.lineHeight),setType=useReaderStore(s=>s.setTypography);
 const reflow=format==='epub-reflowable'||format==='pdf-text',pagination=format==='epub-reflowable'&&p.flow==='paginated';
 // Keep every existing value from the dashboard slider selectable, even between the common presets.
 const lineOptions=[...new Set([1.3,1.5,1.8,2,2.2,2.4,leading])].sort((a,b)=>a-b).map(n=>[String(n),n.toFixed(1)+' 倍'] as const);
 return <section aria-label="阅读外观" className="min-w-0 text-foreground">
  <div role="group" aria-label="纸色" className="grid grid-cols-3 gap-2 pb-3">
   {papers.map(({value,label})=><button type="button" key={value} aria-pressed={theme===value} onClick={()=>setTheme(value)}
     className={'inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary '+(theme===value?'border-primary ring-1 ring-primary':'border-border')}
     style={{background:BOOK_PAPER_PALETTE[value].background,color:BOOK_PAPER_PALETTE[value].foreground}}>{theme===value&&<Check size={14} aria-hidden="true"/>}{label}</button>)}
  </div>
  {reflow?<><Group>
   <Choice label="正文字体" value={p.bookFont} onChange={controller.setBookFont} options={[[ 'serif','书籍衬线' ],[ 'system','系统无衬线' ]] as const}/>
   <div role="group" aria-label="字号" className="flex min-h-11 items-center justify-between gap-2"><span className="text-sm">字号</span><div className="flex items-center gap-1">
    <button type="button" aria-label="减小字号" disabled={size<=14} className={stepClass} onClick={()=>setType(Math.max(14,size-1),leading)}><Minus size={16} aria-hidden="true"/></button>
    <output aria-live="polite" className="min-w-11 text-center text-sm tabular-nums">{size} px</output>
    <button type="button" aria-label="增大字号" disabled={size>=32} className={stepClass} onClick={()=>setType(Math.min(32,size+1),leading)}><Plus size={16} aria-hidden="true"/></button>
   </div></div>
   <Choice label="行距" value={String(leading)} onChange={s=>setType(size,Number(s))} options={lineOptions}/>
   <Choice label="页宽" value={p.pageWidth} onChange={controller.setPageWidth} options={[[ 'narrow','紧凑' ],[ 'comfortable','舒适' ],[ 'wide','宽松' ]] as const}/>
  </Group>
  {pagination&&<><Group>
   <Choice label="分页布局" value={p.spread} onChange={controller.setSpread} options={[[ 'auto','自动' ],[ 'single','单页' ],[ 'double','双页' ]] as const}/>
   <Choice label="翻页效果" value={p.pageTurn} onChange={controller.setPageTurn} options={[[ 'curl','卷页' ],[ 'fade','淡入淡出' ],[ 'none','无动画' ]] as const}/>
  </Group><p className="pt-2 text-xs leading-relaxed text-muted-foreground">窄屏使用单页。翻页动效遵循系统的减弱动态效果设置。</p></>}
  </>:<p className="text-xs leading-relaxed text-muted-foreground">原版书页保留书籍自身的字体与排版。</p>}
 </section>;
}
