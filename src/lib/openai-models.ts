// Discovery is independent of routing: an unfamiliar ID must still be visible.
// Fine-tune labels may themselves contain words such as "image" or "pro".
export function openAIBase(id: string) {
  return (id.startsWith('ft:') ? id.split(':')[1] : id).toLowerCase();
}

export function openAIRoute(id: string): 'chat' | 'responses' | 'other' {
  const base = openAIBase(id);
  if (!base || id.length > 200 || /\s/.test(id)) return 'other';
  // These require a different modality, tool, or a legacy non-chat endpoint.
  if (/(^|[-_.:])(audio|live|realtime|transcribe|whisper|tts|image|dall-e|sora|video|moderation|embedding|embeddings|instruct|search|deep-research|computer-use|babbage|davinci|curie|ada)([-_.:]|$)/.test(base))
    return 'other';
  if (/(^|-)(pro|codex)(-|$)/.test(base)) return 'responses';
  // Keep the existing chat path for familiar models. Use Responses by default
  // for new families instead of dropping them whenever the catalog changes.
  if (/^(?:chatgpt-4o|gpt-3\.5-turbo|gpt-4(?:o|\.1|\.5)?|gpt-5(?:\.[1-4])?|o[134])(?:-|$)/.test(base))
    return 'chat';
  return 'responses';
}
