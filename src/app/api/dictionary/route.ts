import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import type {Dictionary} from "@/types/reading-tools";
import { resolveWordParts } from "@/lib/word-parts/resolve";
import { readWordPartsEvidence } from "@/server/reading-assistant/word-parts-index";
import { personalizeFamilyOrder } from "@/server/reading-assistant/word-parts-family-order";
import {
  DictionaryError,
  dictionaryWordSchema,
  spanishDictionaryWordSchema,
  lookupReaderDictionary,
} from "@/server/reading-assistant/dictionary";

export async function GET(req: Request) {
  try {
    const user = await requireAuth();
    const params = new URL(req.url).searchParams;
    const language = params.get("language") || "en";
    if (language !== "en" && language !== "es") return NextResponse.json({error:"Unsupported source language"}, {status:400});
    const definitionLanguage=params.get("definitionLanguage") || "en";
    if(definitionLanguage!=="en"&&definitionLanguage!=="zh")return NextResponse.json({error:"Unsupported definition language"},{status:400});
    const word = (language === "es" ? spanishDictionaryWordSchema : dictionaryWordSchema).safeParse(
      params.get("word"),
    );
    if (!word.success)
      return NextResponse.json(
        { error: "请输入一个所选语言的单词（最多 64 个字符）" },
        { status: 400 },
      );
    let entry:Dictionary;
    try {
      entry = await lookupReaderDictionary(word.data, req.signal, language, definitionLanguage);
    } catch(error) {
      if (!(error instanceof DictionaryError) || error.status !== 404 || language !== 'en' || params.get('includeWordPartsOnMiss') !== '1') throw error;
      req.signal.throwIfAborted();
      const options = await readWordPartsEvidence(word.data).catch(()=>({}));
      const guide = resolveWordParts(word.data,language,options);
      if(!guide) throw error;
      entry={word:word.data,sourceLanguage:language,definitionLanguage,meanings:[],definitionMissing:true,wordParts:guide};
    }
    const wordParts = entry.wordParts && await personalizeFamilyOrder(entry.wordParts, user);
    req.signal.throwIfAborted();
    return NextResponse.json(wordParts ? {...entry,wordParts} : entry, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    if (error instanceof DictionaryError)
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    if (error instanceof Error && error.message === "Authentication required")
      return NextResponse.json({ error: error.message }, { status: 401 });
    return NextResponse.json(
      { error: "查词失败，请稍后重试" },
      { status: 502 },
    );
  }
}
