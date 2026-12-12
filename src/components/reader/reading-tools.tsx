"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowUp, BookOpenText, Square } from 'lucide-react';
import GroupStyleSelect from './group-style-select';
import ContextualWordExplanation from "./contextual-word-explanation";
import DictionaryFormNote from "./dictionary-form-note";
import DictionaryMeanings from "./dictionary-meanings";
import { useLookupPronunciation } from "./use-lookup-pronunciation";
import {prepareReaderWordRequest} from '@/lib/compact-lookup-request';
import {requestReadingAnswer} from '@/lib/reading-stream-session';
import type {ReadingRequest} from '@/server/reading-assistant/service';
import { useReaderStore } from "@/hooks/use-reader-store";

import type {ReadingEntry,ReadingSelection,Answer,Dictionary} from '@/types/reading-tools';
export type {ReadingEntry,ReadingSelection} from '@/types/reading-tools';
export async function readingRequest(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(data.error || "请求失败，请重试。"),{status:response.status});
  return data;
}
const reply='whitespace-pre-wrap break-words text-sm leading-6';
const bubble=reply+' ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-md bg-primary/10 px-3 py-2';
const button =
  "rounded-xl border border-border px-3 py-2 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40";
const input =
  "w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground";
export default function ReadingTools({
  documentId,
  getPageSelection,
  initialTab="ai",
  embedded = false,
  selection,
  open,
  onClose,
  onOpen,
  onJump,
  onDetailed,
  paragraphAnalysis,
  entries,
  onSave,
  onDelete,
  onQuote,
  onRestoreSelection,
}: {
  documentId: string;
  getPageSelection?:()=>ReadingSelection|null;
  initialTab?:string;
  embedded?: boolean;
  selection: ReadingSelection | null;
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
  onJump: (location: string) => void;
  onDetailed?: () => void;
  paragraphAnalysis?: {checked:boolean;paused:boolean;onChange:(enabled:boolean)=>void};
  entries: ReadingEntry[];
  onSave: (
    kind: string,
    text: string,
    note?: string,
    location?: string,
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onQuote: (quote: string) => void;
  onRestoreSelection: (selection: ReadingSelection) => void;
}) {
  const {
    bilingualMode,
    fontSize,
    lineHeight,
    setTypography,
    readingLevel,
    setReadingLevel,
    explanationLanguage,
    setExplanationLanguage,
    sourceLanguage,
    setSourceLanguage,
  } = useReaderStore();
  const paragraphHint=useId();
  const [tab, setTab] = useState(initialTab);
  useEffect(()=>setTab(initialTab),[initialTab]);
  const [query, setQuery] = useState("");
  const [word, setWord] = useState("");
  const {play:playWord,stop:stopWord,notice:voiceNotice,onLookup:resetWord} = useLookupPronunciation(false);
  useEffect(()=>{resetWord('',sourceLanguage);return stopWord;},[word,open,tab,sourceLanguage,resetWord,stopWord]);
  const [wordAnswer, setWordAnswer] = useState<{
    word: string;
    answer: Answer;
  } | null>(null);
  const [dictionary, setDictionary] = useState<Dictionary | null>(null);
  const [results, setResults] = useState<{ text: string; location: string }[]>(
    [],
  );
  const [note, setNote] = useState("");
  const [pendingQuestion,setPendingQuestion]=useState('');
  const thread=useRef<HTMLDivElement>(null);
  const follow=useRef(true);
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<
    { role: "user" | "assistant"; content: string }[]
  >([]);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [draft,setDraft]=useState("");
  const [wordDraft,setWordDraft]=useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [revealed, setRevealed] = useState<number[]>([]);
  const [responses, setResponses] = useState<Record<number, string>>({});
  const controller = useRef<AbortController | null>(null);
  useEffect(()=>{
    const el=thread.current;
    if(tab==='ai' && el && follow.current) el.scrollTop=el.scrollHeight;
  },[draft,answer,pendingQuestion,tab,error]);
  const lastAction = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    controller.current?.abort();
    lastAction.current = null;
    setBusy(false);
    setAnswer(null);setDraft("");setWordDraft("");
    setHistory([]);
    setQuestion('');
    setPendingQuestion('');
    follow.current=true;
    setDictionary(null);
    setWordAnswer(null);
    setStatus("");
    setError("");
    setRevealed([]);
    setResponses({});
    if (selection) {
      setWord(
        /^[\p{L}\p{M}'’-]+$/u.test(selection.text.trim())
          ? selection.text.trim()
          : "",
      );
    }
  }, [selection,sourceLanguage,explanationLanguage,bilingualMode]);
  useEffect(()=>{if(tab==="dictionary"&&word.trim())lookupWord(word);},[sourceLanguage,explanationLanguage,bilingualMode]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(()=>{if(!open){controller.current?.abort();setBusy(false);}},[open]);
  async function perform(action: (signal: AbortSignal) => Promise<void>) {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError("");
    lastAction.current = () => perform(action);
    try {
      await action(c.signal);
    } catch (e) {
      if (!c.signal.aborted)
        setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      if (controller.current === c) setBusy(false);
    }
  }
  function lookupWord(term: string) {
    if(!term.trim())return;
    setDictionary(null);setWordAnswer(null);setWordDraft("");
    void perform(async signal=>{
      const context=selection?.contextText || selection?.text || term;
      const [lexical,contextual] = await Promise.allSettled([
        readingRequest(`/api/dictionary?word=${encodeURIComponent(term.trim().normalize('NFC'))}&language=${sourceLanguage}&definitionLanguage=${bilingualMode?'zh':'en'}`,{signal}).then(data=>{if(!signal.aborted)setDictionary(data);return data;}),
        requestReadingAnswer(prepareReaderWordRequest({documentId,mode:'word',targetWord:term.trim(),text:context,
          targetOffset:term.trim()===selection?.text.trim()?selection.contextTargetOffset:undefined,
          previousText:selection?.previousText,nextText:selection?.nextText,
          level:readingLevel,language:explanationLanguage,definitionMode:bilingualMode?'bilingual':'monolingual',sourceLanguage}),signal,text=>{if(!signal.aborted)setWordDraft(text);}).then(data=>{if(!signal.aborted)setWordAnswer({word:term.trim(),answer:data});return data;})
      ]);
      if(signal.aborted)return;
      if(lexical.status==='fulfilled')setDictionary(lexical.value);
      else setError(lexical.reason instanceof Error?lexical.reason.message:'所选语言的词典释义暂不可用。');
      if(contextual.status==='fulfilled')setWordAnswer({word:term.trim(),answer:contextual.value});
      else throw new Error('语境解析暂不可用，请检查 AI 配置后重试。词典结果若可用会保留。');
    });
  }
  function ask(mode: string) {
    if (!selection?.text || busy || (mode==='ask'&&!question.trim())) return;
    const prompt = mode==='ask'?question.trim():'';
    const previous = !answer || history.at(-1)?.content===answer.answer
      ? history : [...history,{role:'assistant' as const,content:answer.answer}];
    void perform(async (signal) => {
      follow.current=true;
      setPendingQuestion(prompt);
      setHistory(previous);
      setAnswer(null);setDraft("");setStatus('');
      const data = await requestReadingAnswer({
          documentId,
          mode:mode as ReadingRequest["mode"],
          text: (mode === "summary" || mode === "quiz"
            ? selection.chapterText || selection.text
            : selection.contextText||selection.text
          ).slice(0, 24000),
          previousText: selection.previousText?.slice(-6000),
          nextText: selection.nextText?.slice(0, 6000),
          question: prompt,
          ...(selection.kind==='word'&&selection.text.length<=64?{targetWord:selection.text}:{}),
          history: previous
            .slice(-12)
            .map((h) => ({ ...h, content: h.content.slice(0, 6000) })),
          level: readingLevel,
          language: explanationLanguage,
          sourceLanguage,
      },signal,text=>{if(!signal.aborted)setDraft(text);});
      if (signal.aborted) return;
      setAnswer(data);
      setRevealed([]);
      setResponses({});
      setPendingQuestion('');
      setHistory([...previous, {role:'user',content: prompt || ({quick:'先看大意',translate:'翻译选句',explain:'深入分析',summary:'本章 / 页回顾',quiz:'理解自测'}[mode]??mode)}, {role:'assistant',content:data.answer}]);
      if (prompt) setQuestion("");
    });
  }
  async function save(kind: string, text: string, body?: string) {
    setError("");
    try {
      await onSave(kind, text, body, selection?.location);
      setStatus("已保存到笔记");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    }
  }
  function usePage(){
    const excerpt=getPageSelection?.();
    if (!excerpt) {setError('本页没有可提取的文字，请选中原文后重试。');return;}
    if ((history.length || question.trim())&&!window.confirm('改用当前页会开启新对话，未保存的内容会清空。继续吗？'))return;
    onRestoreSelection(excerpt);
    setTab('ai');
  }
  const close = () => {
    controller.current?.abort();
    setBusy(false);
    onClose();
  };
  return (
    <>
      {!embedded && <button
        type="button"
        onClick={onOpen}
        className="absolute bottom-4 right-4 z-20 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white shadow-lg"
      >
        查词 · 阅读工具
      </button>}
      {open && (
        <aside
          aria-label="阅读工具"
          className={embedded ? "flex h-full min-h-0 flex-col overflow-hidden bg-card text-foreground" : "absolute inset-y-3 right-3 z-40 flex w-[min(440px,calc(100%-24px))] flex-col overflow-hidden rounded-3xl border border-border bg-card text-foreground shadow-sm "}
        >
          <nav aria-label="阅读工具" className="mx-3 mt-3 grid grid-cols-4 rounded-xl bg-muted p-1">
            {[
              ["ai", "AI 阅读"],
              ["notes", "笔记"],
              ["search", "书内搜索"],
              ["settings", "设置"],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-pressed={tab===id}
                className={'min-h-9 rounded-lg text-[13px] transition-colors '+(tab===id?'bg-card font-semibold shadow-sm':'text-muted-foreground hover:text-foreground')}
                onClick={() => {
                  controller.current?.abort();
                  setBusy(false);
                  setError("");
                  setStatus("");
                  lastAction.current = null;
                  setPendingQuestion("");
                  setTab(id);
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          {tab==='ai'&&<div className="mx-4 flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 text-xs text-muted-foreground">
            <label className="flex items-center gap-1">讲解难度
              <select disabled={busy} aria-label="讲解难度" className="min-h-8 bg-card font-medium text-foreground" value={readingLevel} onChange={e=>setReadingLevel(e.target.value as typeof readingLevel)}>
                <option value="beginner">初级</option><option value="intermediate">中级</option><option value="advanced">高级</option>
              </select>
            </label>
            {selection&&getPageSelection&&<button className="min-h-8 text-primary" onClick={usePage} disabled={busy}>改用当前页</button>}
          </div>}
          <div ref={thread} onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<50;}}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
            {selection && tab==='ai'&&<details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer truncate leading-6">引用原文 · {selection.text.slice(0,64)}</summary>
              <blockquote className="mt-2 max-h-32 overflow-auto border-l-2 border-primary/50 pl-3 text-sm leading-relaxed">{selection.text}</blockquote>
            </details>}
            {selection && tab!=='ai' && (
              <blockquote className="max-h-32 overflow-y-auto border-l-2 border-primary pl-3 text-sm leading-relaxed">
                {selection.text}
              </blockquote>
            )}
            {error && tab!=="ai" && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 p-3 text-sm text-red-800"
              >
                {error}{" "}
                {lastAction.current && (
                  <button
                    className={button}
                    onClick={() => void lastAction.current?.()}
                  >
                    重试本次操作
                  </button>
                )}
              </div>
            )}
            {status && (
              <p role="status" className="text-sm">
                {status}
              </p>
            )}
            {busy && tab!=="ai" && (
              <div
                role="status"
                className="flex items-center justify-between text-sm"
              >
                正在处理…
                <button
                  className={button}
                  onClick={() => {
                    controller.current?.abort();
                    setBusy(false);
                  }}
                >
                  停止
                </button>
              </div>
            )}
            {tab === "ai" && (
              <>
                {!selection && <div className="mx-auto max-w-64 space-y-3 py-5 text-center text-sm">
                  <BookOpenText aria-hidden className="mx-auto size-7 text-primary"/>
                  <p className="font-semibold">想问书里的哪一段？</p>
                  <p className="leading-relaxed text-muted-foreground">
                    {paragraphAnalysis?.paused ? '语义翻牌已开启。关闭翻牌后，可选中一句话使用 AI 阅读。'
                      : paragraphAnalysis?.checked ? '点击段落标记或选中一句话，开始理解原文。'
                      : '选中一句话，或引用当前页后提问。'}
                  </p>
                  {getPageSelection&&<button className="min-h-10 rounded-full bg-primary/10 px-4 font-medium text-primary" onClick={usePage}>引用当前页</button>}
                </div>}
                {selection && <div className="flex flex-wrap items-center gap-1.5">
                  {[['quick','先看大意'],['explain','深入分析'],['translate','翻译选句']].map(([mode,label])=>
                    <button type="button" key={mode} disabled={busy} onClick={()=>ask(mode)} className="min-h-9 rounded-full bg-muted px-3 text-[13px] hover:text-primary disabled:opacity-50">{label}</button>)}
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer px-2 leading-9">更多</summary>
                    <div className="flex flex-wrap gap-2">
                      <button className={button} disabled={busy} onClick={()=>ask('summary')}>本章 / 页回顾</button>
                      <button className={button} disabled={busy} onClick={()=>ask('quiz')}>理解自测</button>
                      {onDetailed&&<button className={button} disabled={busy} onClick={onDetailed}>句法详解</button>}
                    </div>
                    <p className="mt-2">回顾和自测仅依据{selection.chapterText?'已加载章节或 PDF 页':'引用原文'}{(selection.chapterText?.length||0)>24000?'的前 24,000 字符':''}。</p>
                  </details>
                </div>}
                {history.slice(0,answer && history.at(-1)?.role==='assistant' && history.at(-1)?.content===answer.answer?-1:undefined).map((h,i)=>
                  <p key={i} className={h.role==='user'?bubble:reply}><span className="sr-only">{h.role==='user'?'我':'AI'}：</span>{h.content}</p>)}
                {pendingQuestion&&<p className={bubble}>{pendingQuestion}</p>}
                {error&&<div role="alert" className="text-sm text-destructive">{error} {lastAction.current&&<button className="min-h-9 text-primary" onClick={()=>void lastAction.current?.()}>重试本次操作</button>}</div>}
                {busy&&!draft&&<p role="status" className="text-sm text-muted-foreground">正在阅读原文…</p>}
                {!answer&&draft&&<div className="break-words"><p className="whitespace-pre-wrap text-sm leading-7">{draft}</p><p role="status" className="mt-2 text-xs text-muted-foreground">{busy?"正在生成…":"已显示内容尚未校验"}</p></div>}
                {answer && (
                  <div className="space-y-2 break-words">
                    <p className="whitespace-pre-wrap text-sm leading-7">
                      {answer.questions?.length
                        ? "先作答，再展开参考答案。"
                        : answer.answer}
                    </p>
                    {answer.citations?.map((c, i) => (
                      <button
                        key={i}
                        className="block text-left text-xs text-primary underline"
                        onClick={() => onQuote(c.quote)}
                      >
                        原文依据：{c.quote}
                      </button>
                    ))}
                    {answer.questions?.map((q, i) => (
                      <div
                        key={i}
                        className="space-y-2 border-t border-border pt-3"
                      >
                        <p>
                          {i + 1}. {q.question}
                        </p>
                        <textarea
                          aria-label={`第 ${i + 1} 题答案`}
                          className={input}
                          value={responses[i] || ""}
                          onChange={(e) =>
                            setResponses({ ...responses, [i]: e.target.value })
                          }
                        />
                        <button
                          className={button}
                          disabled={!responses[i]?.trim()}
                          onClick={() => setRevealed([...revealed, i])}
                        >
                          查看解析
                        </button>
                        {revealed.includes(i) && (
                          <>
                            <p className="text-sm">{q.answer}</p>
                            <button
                              className="text-sm text-primary underline"
                              onClick={() => onQuote(q.quote)}
                            >
                              {q.quote}
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                    {(answer.provider || answer.model) && <p className="text-xs text-muted-foreground">本次模型：{answer.provider || "未知服务"} · {answer.model || "未知模型"}</p>}
                    <button
                      className="min-h-9 text-xs font-medium text-primary"
                      onClick={() =>
                        void save(
                          "chat",
                          selection?.text || "",
                          JSON.stringify({ answer, history, sourceLanguage }),
                        )
                      }
                    >
                      保存解释与追问
                    </button>
                  </div>
                )}
              </>
            )}
            {tab === "dictionary" && (
              <>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    lookupWord(word);
                  }}
                >
                  <input
                    aria-label="输入单词"
                    className={input}
                    value={word}
                    onChange={(e) => {
                      controller.current?.abort();
                      setBusy(false);
                      setWord(e.target.value);
                      setDictionary(null);
                      setWordAnswer(null);setWordDraft("");
                      setError("");
                      setStatus("");
                      lastAction.current = null;
                    }}
                    placeholder={sourceLanguage === "es" ? "输入西班牙语单词，如 corazón" : "输入英文单词"}
                  />
                  <button className={button} disabled={!word.trim() || busy}>查词</button>
                </form>
                <button type="button" className={button} disabled={!word.trim()} onClick={()=>void playWord(word.trim(),sourceLanguage,dictionary?.audioUrl)}>朗读单词</button>
                {voiceNotice&&<p role="status" className="text-xs text-muted-foreground">{voiceNotice}</p>}
                {!wordAnswer&&wordDraft&&<div className="break-words">{bilingualMode?<ContextualWordExplanation text={wordDraft}/>:<p className="whitespace-pre-wrap text-sm leading-7">{wordDraft}</p>}<p role="status" className="mt-2 text-xs text-muted-foreground">{busy?"正在生成…":"已显示内容尚未校验"}</p></div>}
                {wordAnswer && (
                  <div className="break-words">
                    <p className="text-xs text-primary">
                      AI 生成 · {wordAnswer.word} · 结合所选原文
                    </p>
                    {(wordAnswer.answer.provider || wordAnswer.answer.model) && <p className="mt-2 text-xs text-primary">本次模型：{wordAnswer.answer.provider || "未知服务"} · {wordAnswer.answer.model || "未知模型"}</p>}
                    {bilingualMode?<div className="mt-2"><ContextualWordExplanation text={wordAnswer.answer.answer}/></div>:
                     <p className="mt-2 whitespace-pre-wrap text-sm leading-7">{wordAnswer.answer.answer}</p>}
                  </div>
                )}
                {dictionary && (
                  <details className="space-y-2 break-words">
                    <summary className="cursor-pointer text-sm font-semibold">原始词典参考（{dictionary.definitionLanguage === 'zh' ? '中文' : dictionary.definitionLanguage === 'es' ? '西语' : '英语'}）</summary>
                    <h3 className="text-xl font-bold">
                      {dictionary.word}{" "}
                      <span className="text-sm font-normal">
                        {dictionary.phonetic}
                      </span>
                    </h3>
                    <p className="text-xs text-primary">词典 · {sourceLanguage === "es" ? "西班牙语词条" : "英语词条"}{dictionary.definitionLanguage === "zh" ? " · 中文释义" : " · 英文释义"}</p>
                    {dictionary.audioUrl && <audio controls src={dictionary.audioUrl} className="max-w-full"/>}
                    {dictionary.meanings.length>1&&dictionary.meanings.every(m=>m.form)
                      ? <DictionaryMeanings entry={dictionary} language={sourceLanguage} context={selection?.contextText} limit={5}/>
                      : dictionary.meanings.map((m, i) => (
                      <section key={i}>
                        <h4 className="text-sm font-semibold">
                          {m.partOfSpeech}
                        </h4>
                        {m.definitions.slice(0, 5).map((d, j) => (
                          <p key={j} className="mt-2 text-sm">
                            {d.definition}
                            {d.example && (
                              <em className="mt-1 block text-muted-foreground">
                                {d.example}
                              </em>
                            )}
                          </p>
                        ))}
                      </section>
                    ))}
                    <DictionaryFormNote entry={dictionary} language={sourceLanguage} />
                    {dictionary.attribution && <p className="text-xs text-muted-foreground">{dictionary.attribution}</p>}
                    {dictionary.licenseUrl && <a href={dictionary.licenseUrl} target="_blank" rel="noreferrer" className="block text-xs underline">CC BY-SA 许可</a>}
                    {dictionary.sourceUrl && (
                      <a
                        href={dictionary.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs underline"
                      >
                        {dictionary.source || "词典来源"}
                      </a>
                    )}
                  </details>
                )}
                <button
                  className={button}
                  disabled={!word.trim() || busy}
                  onClick={() => lookupWord(word)}
                >重新解析语境</button>

                {!dictionary && (
                  <p className="text-xs text-muted-foreground">
                    词典释义暂缺。仍可保存单词与原句，稍后补查；AI 释义会单独标明。
                  </p>
                )}
                <button
                  className={button}
                  disabled={!word.trim()}
                  onClick={() =>
                    void save(
                      "word",
                      word.trim(),
                      JSON.stringify({
                        context: [
                          selection?.previousText,
                          selection?.contextText || selection?.text,
                          selection?.nextText,
                        ]
                          .filter(Boolean)
                          .join(" ")
                          .slice(0, 6000),
                        phonetic: dictionary?.phonetic,
                        meanings: dictionary?.meanings || [],
                        definitionLemma: dictionary?.definitionLemma,
                        formNote: dictionary?.formNote,
                        formNoteSource: dictionary?.formNoteSource,
                        aiExplanation:
                          wordAnswer?.word.toLowerCase() ===
                          word.trim().toLowerCase()
                            ? wordAnswer.answer.answer
                            : undefined,
                        dictionaryAvailable: Boolean(dictionary),
                        provider: dictionary?.provider || dictionary?.source,
                        sourceUrl: dictionary?.sourceUrl,
                        licenseUrl: dictionary?.licenseUrl,
                        attribution: dictionary?.attribution,
                        definitionLanguage: dictionary?.definitionLanguage,
                        sourceLanguage,
                      }),
                    )
                  }
                >
                  加入生词本（保留原句）
                </button>
              </>
            )}
            {tab === "search" && (
              <>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void perform(async (signal) => {
                      const data = await readingRequest(
                        `/api/documents/${documentId}/search?q=${encodeURIComponent(query)}`,
                        { signal },
                      );
                      if (signal.aborted) return;
                      setResults(data.results);
                      setStatus(
                        data.truncated
                          ? "结果较多，请缩小关键词范围"
                          : `找到 ${data.results.length} 处`,
                      );
                    });
                  }}
                >
                  <input
                    className={input}
                    aria-label="全文关键词"
                    placeholder="搜索全书关键词"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <button disabled={busy || !query.trim()} className={button}>
                    搜索
                  </button>
                </form>
                {results.map((r, i) => (
                  <button
                    key={i}
                    className="block w-full rounded-xl bg-card p-3 text-left text-sm"
                    onClick={() => {
                      onJump(r.location);
                      close();
                    }}
                  >
                    {r.text}
                  </button>
                ))}
              </>
            )}
            {tab === "notes" && (
              <>
                <textarea
                  className={input}
                  aria-label="我的笔记"
                  placeholder="写下你的理解…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <div className="flex gap-2">
                  <button
                    disabled={!selection}
                    className={button}
                    onClick={() =>
                      void save("note", selection?.text || "", note)
                    }
                  >
                    保存划线与笔记
                  </button>
                  <button
                    disabled={!selection}
                    className={button}
                    onClick={() =>
                      void save("bookmark", selection?.text || "书签")
                    }
                  >
                    收藏原文
                  </button>
                </div>
                <a href="/study" className="block text-sm underline">
                  打开生词复习与学习库 →
                </a>
                {entries.length === 0 && (
                  <p className="text-sm">还没有笔记。选中原文即可保存。</p>
                )}
                {entries.map((item) => (
                  <article
                    key={item.id}
                    className="space-y-2 rounded-xl bg-card p-3"
                  >
                    <p className="text-xs text-primary">
                      {(
                        {
                          note: "笔记",
                          word: "生词",
                          chat: "AI 解释",
                          bookmark: "书签",
                        } as Record<string, string>
                      )[item.kind] || item.kind}
                    </p>
                    <p className="line-clamp-3 text-sm">{item.text}</p>
                    {item.kind === "note" && (
                      <p className="whitespace-pre-wrap text-sm">{item.note}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {item.location && (
                        <button
                          className={button}
                          onClick={() => {
                            if (item.kind === "word" || item.kind === "chat") {try {setSourceLanguage(JSON.parse(item.note || "{}").sourceLanguage === "es" ? "es" : "en");} catch {setSourceLanguage("en");}}
                              onJump(item.location!);
                            close();
                          }}
                        >
                          回原文
                        </button>
                      )}
                      {item.kind === "chat" && (
                        <button
                          className={button}
                          onClick={() => {
                            try {
                              const saved = JSON.parse(item.note || "{}");
                              setSourceLanguage(saved.sourceLanguage === "es" ? "es" : "en");
                              onRestoreSelection({
                                text: item.text,
                                location: item.location || "",
                              });
                              window.setTimeout(() => {
                                setAnswer(saved.answer);
                                setHistory(saved.history || []);
                                setTab("ai");
                              }, 0);
                            } catch {
                              setError("保存的解释无法读取");
                            }
                          }}
                        >
                          恢复解释
                        </button>
                      )}
                      <button
                        className={button}
                        onClick={() =>
                          void onDelete(item.id).catch((e) =>
                            setError(e.message),
                          )
                        }
                      >
                        删除
                      </button>
                    </div>
                  </article>
                ))}
              </>
            )}
            {tab === "settings" && (
              <>
          <label className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 text-sm">
            原文语言
            <select aria-label="原文语言" className="rounded-lg border border-border bg-card px-3 py-2" value={sourceLanguage} onChange={event=>{
              controller.current?.abort();setBusy(false);lastAction.current=null;
              setDictionary(null);setWordAnswer(null);setAnswer(null);setHistory([]);setError("");setStatus("");setRevealed([]);setResponses({});
              setSourceLanguage(event.target.value as "en"|"es");
            }}><option value="en">英语 · English</option><option value="es">西班牙语 · Español</option></select>
          </label>
                <GroupStyleSelect/>
                {paragraphAnalysis&&<label className="flex min-h-11 cursor-pointer items-center gap-2">
                  <input type="checkbox" aria-label="整段分析" aria-describedby={paragraphHint} checked={paragraphAnalysis.checked}
                    onChange={e=>paragraphAnalysis.onChange(e.currentTarget.checked)} className="h-4 w-4 shrink-0 accent-[hsl(var(--primary))]"/>
                  <span><span className="block text-sm">整段分析</span><span id={paragraphHint} className="block text-xs text-muted-foreground">
                    {paragraphAnalysis.paused?'语义翻牌开启时暂停整段分析。':'点击段落标记，查看整段的结构与语法。'}
                  </span></span>
                </label>}
                <label className="block text-sm">
                  字号 {fontSize}px
                  <input
                    className="mt-3 block w-full accent-primary"
                    type="range"
                    min="14"
                    max="30"
                    value={fontSize}
                    onChange={(e) =>
                      setTypography(Number(e.target.value), lineHeight)
                    }
                  />
                </label>
                <label className="block text-sm">
                  行距 {lineHeight.toFixed(1)}
                  <input
                    className="mt-3 block w-full accent-primary"
                    type="range"
                    min="1.3"
                    max="2.5"
                    step="0.1"
                    value={lineHeight}
                    onChange={(e) =>
                      setTypography(fontSize, Number(e.target.value))
                    }
                  />
                </label>
              </>
            )}
          </div>
          {tab==='ai'&&selection&&<form className="m-3 mt-0 flex shrink-0 items-end gap-2 rounded-2xl border border-border bg-muted/40 p-2 focus-within:border-primary" onSubmit={e=>{e.preventDefault();ask('ask');}}>
            <textarea rows={2} aria-label="继续追问" maxLength={2000} readOnly={busy}
              className="min-w-0 flex-1 resize-none bg-transparent p-1.5 text-sm leading-5 outline-none"
              placeholder={history.length?'继续追问…':'这段话想表达什么？'} value={question} onChange={e=>setQuestion(e.target.value)}
              onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();ask('ask');}}}/>
            {busy?<button key="stop" type="button" aria-label="停止" className="grid size-10 place-items-center rounded-full bg-muted" onClick={()=>{controller.current?.abort();setBusy(false);setPendingQuestion('');}}><Square size={16}/></button>
              :<button key="send" disabled={!question.trim()} type="submit" title="发送（Enter），换行（Shift + Enter）" aria-label="发送问题" className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground disabled:bg-muted disabled:text-muted-foreground"><ArrowUp size={21}/></button>}
          </form>}
        </aside>
      )}
    </>
  );
}
