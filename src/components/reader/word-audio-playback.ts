// Observe the media element until it actually ends: play() may fulfill before
// a recording fails to decode. Cancel releases object URLs synchronously.
export function playWordClip(source:string|Blob, signal:AbortSignal) {
  return new Promise<void>((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    const objectUrl=typeof source==='string'?null:URL.createObjectURL(source);
    let audio:HTMLAudioElement;
    try{audio=new Audio(objectUrl??source as string);}
    catch(error){if(objectUrl)URL.revokeObjectURL(objectUrl);reject(error);return;}
    let settled=false;
    const finish=(error?:unknown)=>{
      if(settled)return;
      settled=true;
      clearTimeout(deadline);
      signal.removeEventListener('abort',abort);
      audio.removeEventListener('error',failed);
      audio.removeEventListener('ended',ended);
      if(error)audio.pause();
      if(objectUrl)URL.revokeObjectURL(objectUrl);
      if(error)reject(error);else resolve();
    };
    const abort=()=>finish(signal.reason??new DOMException('','AbortError'));
    const failed=()=>finish(new Error('发音音频未能播放'));
    const ended=()=>finish();
    const deadline=setTimeout(failed,12000);
    signal.addEventListener('abort',abort,{once:true});
    audio.addEventListener('error',failed);
    audio.addEventListener('ended',ended);
    try{Promise.resolve(audio.play()).catch(error=>finish(error));}catch(error){finish(error);}
  });
}

const wordOnly=/^\p{Script=Latin}+(?:['’‐‑-]\p{Script=Latin}+)*$/u;
export async function fetchWordClip(word:string,sourceLanguage:'en'|'es',signal:AbortSignal) {
  if(word.length>80||!wordOnly.test(word))throw new Error('请选择单个英语或西班牙语单词。');
  const controller=new AbortController(),abort=()=>controller.abort();
  signal.throwIfAborted();
  signal.addEventListener('abort',abort,{once:true});
  const timeout=setTimeout(abort,8500);
  try{
    const response=await fetch('/api/pronunciation',{method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json',Accept:'audio/wav'},body:JSON.stringify({word,sourceLanguage}),signal:controller.signal});
    if(!response.ok||response.headers.get('content-type')?.split(';')[0]!=='audio/wav')throw new Error('音频暂不可用');
    const blob=await response.blob();controller.signal.throwIfAborted();
    if(!blob.size||blob.size>512*1024)throw new Error('音频格式异常');
    return blob;
  }finally{clearTimeout(timeout);signal.removeEventListener('abort',abort);}
}
