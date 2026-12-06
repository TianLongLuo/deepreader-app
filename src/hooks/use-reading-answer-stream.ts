'use client';
import {useEffect,useMemo,useState} from 'react';
import {createReadingStreamSession,type ReadingStreamState} from '@/lib/reading-stream-session';

const empty:ReadingStreamState={draft:'',answer:null,busy:false,error:''};

/** The new selection must never render or save the old stream, even before effects run. */
export function useReadingAnswerStream(owner:object) {
 const [published,publish]=useState<{owner:object;state:ReadingStreamState}|null>(null);
 const session=useMemo(()=>createReadingStreamSession(state=>publish({owner,state})),[owner]);
 useEffect(()=>()=>session.dispose(),[session]);
 return {...(published?.owner===owner?published.state:empty),start:session.start};
}
