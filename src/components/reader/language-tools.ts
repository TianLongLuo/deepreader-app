export type SourceLanguage = 'en' | 'es';
export function validSourceLanguage(value: string | null): SourceLanguage | null {
  return value === 'en' || value === 'es' ? value : null;
}
export function sentencePatternHint(language: SourceLanguage) {
  return language === 'es'
    ? 'Sujeto explícito / tácito · verbo conjugado · complementos · orden flexible'
    : 'SV / SVC / SVO / SVOO / SVOC';
}

const pendingSpeech = new WeakMap<SpeechSynthesis, (reason: unknown) => void>();
const speechStartTimeoutMs = 8000;
const unsupportedSpeech = '此浏览器不支持朗读，请使用支持语音的浏览器。';

export async function speakInBrowser(text: string, language: SourceLanguage, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis;
  if (!synth) throw new Error(unsupportedSpeech);
  const voices = synth.getVoices();
  const voice = voices.find(item => item.lang.toLowerCase().replace('_', '-').split('-')[0] === language);
  if (voices.length && !voice) throw new Error(`此设备没有${language === 'es' ? '西班牙语' : '英语'}语音，请在系统中安装对应语音后重试。`);
  if (typeof SpeechSynthesisUtterance !== 'function') throw new Error(unsupportedSpeech);
  const utterance = new SpeechSynthesisUtterance(text);
  // An undiscovered voice list is not proof of missing support. Keep speak()
  // in the click stack and let the browser resolve the requested locale.
  utterance.lang = voice?.lang ?? (language === 'es' ? 'es-ES' : 'en-US');
  if (voice) utterance.voice = voice;
  await new Promise<void>((resolve, reject) => {
    const cancelled = () => new DOMException('朗读已取消', 'AbortError');
    // Some engines do not emit an event when cancel() clears a queued utterance.
    pendingSpeech.get(synth)?.(cancelled());
    let pending = true;
    const clean = () => {
      if (!pending) return false;
      pending = false;
      clearTimeout(timer);
      pendingSpeech.delete(synth);
      signal?.removeEventListener('abort', stop);
      utterance.onstart = utterance.onend = utterance.onerror = null;
      return true;
    };
    const fail = (reason: unknown) => {
      if (!clean()) return false;
      reject(reason);
      return true;
    };
    const cancel = (reason: unknown) => {
      if (fail(reason)) {
        try { synth.cancel(); } catch { /* The caller is already settled. */ }
      }
    };
    const stop = () => cancel(signal?.reason ?? cancelled());
    const timer = setTimeout(() => cancel(new Error('朗读未能启动，请检查设备语音设置后重试。')), speechStartTimeoutMs);
    pendingSpeech.set(synth, fail);
    signal?.addEventListener('abort', stop, { once: true });
    utterance.onstart = () => clearTimeout(timer);
    utterance.onend = () => { if (clean()) resolve(); };
    utterance.onerror = event => fail(event.error === 'canceled' || event.error === 'interrupted'
      ? cancelled()
      : new Error('朗读失败，请检查设备语音设置后重试。'));
    try {
      synth.cancel();
      synth.speak(utterance);
    } catch (error) {
      fail(error);
    }
  });
}
