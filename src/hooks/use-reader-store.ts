import {resolveReaderTheme} from '@/lib/reader-theme';
import { getStudyLanguage, type StudyLanguage } from '@/components/reader/study-interaction';
import { create } from 'zustand';
import { persist,createJSONStorage } from 'zustand/middleware';

export const groupStyles = {
  breath:'纯留白', 'breath-dot':'淡点留白',
  color:'柔和彩底', mono:'黑灰交替', underline:'轻下划线',
} as const;
export type GroupStyle = keyof typeof groupStyles;
function savedGroupStyle(style: unknown): GroupStyle {
  return typeof style==='string' && Object.hasOwn(groupStyles,style) ? style as GroupStyle : 'breath';
}
type ReaderState = {
  groupStyle: GroupStyle;
  setGroupStyle:(style:GroupStyle)=>void;
  meaningGroupReading:boolean;
  meaningGroupLowSaturation:boolean;
  setMeaningGroupLowSaturation:(value:boolean)=>void;
  setMeaningGroupReading:(value:boolean)=>void;
  studyPinned:boolean;
  setStudyPinned:(value:boolean)=>void;
  studyLanguages: Partial<Record<'en'|'es', StudyLanguage>>;
  setStudyLanguage: (mode:StudyLanguage)=>void;
  sourceLanguage: 'en' | 'es';
  setSourceLanguage: (sourceLanguage: 'en' | 'es') => void;
  fontSize: number;
  lineHeight: number;
  setTypography: (fontSize: number, lineHeight: number) => void;
  readingLevel: 'beginner' | 'intermediate' | 'advanced';
  setReadingLevel: (readingLevel: 'beginner' | 'intermediate' | 'advanced') => void;
  theme: 'light' | 'dark' | 'sepia';
  themeExplicit:boolean;
  setTheme: (theme: 'light' | 'dark' | 'sepia') => void;
  learningDepth: 'quick' | 'structure' | 'grammar';
  setLearningDepth: (learningDepth: 'quick' | 'structure' | 'grammar') => void;
  bilingualMode: boolean;
  setBilingualMode: (v: boolean) => void;
  grammarMode: boolean;
  setGrammarMode: (v: boolean) => void;
  explanationLanguage: string;
  setExplanationLanguage: (lang: string) => void;
  explanationPanelWidth: number;
  explanationPanelHeight: number;
  setExplanationPanelSize: (size: {
    width: number;
    height: number;
  }) => void;
  sidebarCustomized:boolean;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
};

export const useReaderStore = create<ReaderState>()(
  persist(
    (set, get) => ({
      groupStyle:'breath',
      setGroupStyle:groupStyle=>set({groupStyle}),
      meaningGroupLowSaturation:false,
      setMeaningGroupLowSaturation:meaningGroupLowSaturation=>set({meaningGroupLowSaturation}),
      meaningGroupReading:false,
      setMeaningGroupReading:meaningGroupReading=>set({meaningGroupReading}),
      studyPinned:false,
      setStudyPinned:studyPinned=>set({studyPinned}),
      studyLanguages: {},
      setStudyLanguage: (mode) => {const source=get().sourceLanguage; const valid=getStudyLanguage(source,{[source]:mode});set({studyLanguages:{...get().studyLanguages,[source]:valid},explanationLanguage:valid==='es'?'Spanish':valid==='bilingual'?'Chinese':'English',bilingualMode:valid==='bilingual'});},
      sourceLanguage: 'en',
      setSourceLanguage: (sourceLanguage) => {const mode=getStudyLanguage(sourceLanguage,get().studyLanguages);set({sourceLanguage,explanationLanguage:mode==='es'?'Spanish':mode==='bilingual'?'Chinese':'English',bilingualMode:mode==='bilingual'});},
      fontSize: 18,
      lineHeight: 1.8,
      setTypography: (fontSize, lineHeight) => set({fontSize, lineHeight}),
      readingLevel: 'intermediate',
      setReadingLevel: (readingLevel) => set({readingLevel}),
      theme: 'light',
      themeExplicit:false,
      setTheme: (theme) => set({ theme,themeExplicit:true }),
      learningDepth: 'quick',
      setLearningDepth: (learningDepth) => set({ learningDepth }),
      bilingualMode: false,
      setBilingualMode: (bilingualMode) => set({ bilingualMode }),
      grammarMode: true,
      setGrammarMode: (grammarMode) => set({ grammarMode }),
      explanationLanguage: 'English',
      setExplanationLanguage: (explanationLanguage) => set({ explanationLanguage }),
      explanationPanelWidth: 620,
      explanationPanelHeight: 760,
      setExplanationPanelSize: ({ width, height }) =>
        set({
          explanationPanelWidth: width,
          explanationPanelHeight: height,
        }),
      sidebarCustomized:false,
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed,sidebarCustomized:true }),
    }),
    {
      name: 'reader-preferences',
      merge:(saved,current)=>{const value=saved&&typeof saved==='object'?saved as Partial<ReaderState>:{};return {...current,...value,groupStyle:savedGroupStyle(value.groupStyle),meaningGroupLowSaturation:value.meaningGroupLowSaturation===true,theme:resolveReaderTheme(value),themeExplicit:value.themeExplicit===true||(!('themeExplicit' in value)&&['light','dark','sepia'].includes(String(value.theme)))};},
      storage:createJSONStorage(()=>({getItem:key=>{try{return localStorage.getItem(key);}catch{return null;}},setItem:(key,value)=>{try{localStorage.setItem(key,value);}catch{}},removeItem:key=>{try{localStorage.removeItem(key);}catch{}}})),
    }
  )
);
