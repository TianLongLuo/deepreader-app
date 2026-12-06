export type SourceLanguage = 'en' | 'es';
export function validSourceLanguage(value: string | null): SourceLanguage | null {
  return value === 'en' || value === 'es' ? value : null;
}
export function sentencePatternHint(language: SourceLanguage) {
  return language === 'es'
    ? 'Sujeto explícito / tácito · verbo conjugado · complementos · orden flexible'
    : 'SV / SVC / SVO / SVOO / SVOC';
}

const activeSpeech = new WeakMap<SpeechSynthesis, AbortController>();
const nextSpeakAfter = new WeakMap<SpeechSynthesis, number>();
const cancelGraceMs = 50;
const discoveryTimeoutMs = 650;
const speechStartTimeoutMs = 1200;
const unsupportedSpeech = '此浏览器不支持朗读，请使用支持语音的浏览器。';
const speechFailed = '朗读失败，请检查设备语音设置后重试。';

const retryableStartErrors = new Set<SpeechSynthesisErrorCode>([
  'voice-unavailable', 'language-unavailable', 'synthesis-unavailable',
  'synthesis-failed', 'audio-busy', 'network', 'canceled',
]);
class VoiceStartError extends Error {}

function matchesLanguage(voice: SpeechSynthesisVoice, language: SourceLanguage) {
  return voice.lang.toLowerCase().split(/[-_]/, 1)[0] === language;
}

function chooseVoice(voices: SpeechSynthesisVoice[], language: SourceLanguage, failed?: SpeechSynthesisVoice) {
  const candidates = voices.filter(voice =>
    matchesLanguage(voice, language) && voice !== failed && !(failed?.voiceURI && failed.voiceURI === voice.voiceURI)
  );
  return candidates.find(voice => voice.localService && voice.default)
    ?? candidates.find(voice => voice.localService)
    ?? candidates.find(voice => voice.default)
    ?? candidates[0];
}

// A partial catalog (e.g. only Chinese voices so far) doesn't rule out English or Spanish.
// Stop waiting on cancellation even if the engine never emits voiceschanged.
function waitForVoice(synth: SpeechSynthesis, language: SourceLanguage, signal: AbortSignal, failed?: SpeechSynthesisVoice) {
  return new Promise<void>((resolve, reject) => {
    function finish() {
      clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', changed);
      signal.removeEventListener('abort', aborted);
    }
    function ready() { finish(); resolve(); }
    function aborted() { finish(); reject(signal.reason); }
    function changed() {
      if (chooseVoice(synth.getVoices(), language, failed)) ready();
    }
    const timer = setTimeout(ready, discoveryTimeoutMs);
    synth.addEventListener?.('voiceschanged', changed);
    signal.addEventListener('abort', aborted, { once: true });
    changed();
  });
}

function speakOnce(synth: SpeechSynthesis, text: string, language: SourceLanguage, voice: SpeechSynthesisVoice | undefined, signal: AbortSignal) {
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice?.lang.replace('_', '-') ?? (language === 'es' ? 'es-ES' : 'en-US');
  if (voice) utterance.voice = voice;

  return new Promise<void>((resolve, reject) => {
    let started = false;
    let settled = false;
    function finish() {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      utterance.onstart = utterance.onend = utterance.onerror = null;
      return true;
    }
    function cancel(reason: unknown) {
      if (!finish()) return;
      // Windows engines can flush a new utterance submitted in the same task as cancel().
      nextSpeakAfter.set(synth, Date.now() + cancelGraceMs);
      try { synth.cancel(); } catch { /* The engine may have disconnected. */ }
      reject(reason);
    }
    function abort() { cancel(signal.reason); }
    const timer = setTimeout(() => cancel(new VoiceStartError('朗读未能启动，请检查设备语音设置后重试。')), speechStartTimeoutMs);
    signal.addEventListener('abort', abort, { once: true });
    utterance.onstart = () => { started = true; clearTimeout(timer); };
    utterance.onend = () => { if (finish()) resolve(); };
    utterance.onerror = ({error}) => {
      if (!finish()) return;
      if (error === 'not-allowed') reject(new DOMException('请点击喇叭以允许播放。', 'NotAllowedError'));
      // An explicit abort has already removed these handlers; a pre-start
      // cancellation from the engine itself may be its previous queue flush.
      else if (!started && retryableStartErrors.has(error)) reject(new VoiceStartError(speechFailed));
      else if (error === 'canceled' || error === 'interrupted') reject(new DOMException('朗读已取消', 'AbortError'));
      else reject(new Error(speechFailed));
    };
    try {
      if (synth.paused) synth.resume();
      synth.speak(utterance);
    } catch (error) {
      if (finish()) reject(error);
    }
  });
}

export async function speakInBrowser(text: string, language: SourceLanguage, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance !== 'function') throw new Error(unsupportedSpeech);

  activeSpeech.get(synth)?.abort();
  const owner = new AbortController();
  activeSpeech.set(synth, owner);
  const abort = () => owner.abort(signal?.reason);
  signal?.addEventListener('abort', abort, { once: true });
  let failed: SpeechSynthesisVoice | undefined;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = (nextSpeakAfter.get(synth) ?? 0) - Date.now();
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, Math.min(remaining, cancelGraceMs)));
      owner.signal.throwIfAborted();

      let voices = synth.getVoices();
      let voice = chooseVoice(voices, language, failed);
      // Keep the initial speak() in the click handler if the catalog is still empty.
      // After a startup failure, give late-installed voices one bounded chance to appear.
      if (!voice && (voices.length || attempt > 0)) {
        await waitForVoice(synth, language, owner.signal, failed);
        owner.signal.throwIfAborted();
        voices = synth.getVoices();
        voice = chooseVoice(voices, language, failed) ?? chooseVoice(voices, language);
        if (!voice && voices.length) throw new Error(`此设备没有${language === 'es' ? '西班牙语' : '英语'}语音，请在系统中安装对应语音后重试。`);
      }
      try {
        await speakOnce(synth, text, language, voice, owner.signal);
        return;
      } catch (error) {
        if (attempt || !(error instanceof VoiceStartError)) throw error;
        failed = voice;
      }
    }
  } finally {
    if (activeSpeech.get(synth) === owner) activeSpeech.delete(synth);
    signal?.removeEventListener('abort', abort);
  }
}
