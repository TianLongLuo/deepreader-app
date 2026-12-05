// @vitest-environment jsdom
import { afterEach,expect,it,vi } from 'vitest';
import {createNotebookSession,type NotePage} from '@/components/reader/notebook-session';
const empty:NotePage={revision:null,markdown:''};
afterEach(()=>localStorage.clear());
function setup(snapshot:NotePage=empty){
 const get=vi.fn(async()=>snapshot);
 const put=vi.fn(async(markdown:string,_revision:string|null):Promise<NotePage>=>({markdown,revision:'v2'}));
 return {get,put,make:(book='one',user='owner')=>createNotebookSession({documentId:book,userId:user,get,put,storage:()=>localStorage,delay:60000})};
}
it('writes only after loading; stores drafts immediately, scoped to reader and book',async()=>{
 const {make,put}=setup();const a=make();await a.load();expect(put).not.toHaveBeenCalled();a.edit('# 旅行');a.detach();
 const other=make('one','other');await other.load();expect(other.read().markdown).toBe('');
 const b=make();await b.load();expect(b.read().markdown).toBe('# 旅行');await b.flush();expect(put).toHaveBeenCalledWith('# 旅行',null);expect(b.read().status).toBe('saved');b.detach();other.detach();
});
it('serializes saves, including typing after the first request left the device',async()=>{
 const {make,put}=setup();let done!:(p:NotePage)=>void;put.mockImplementationOnce(()=>new Promise(r=>{done=r;}));
 const s=make();await s.load();s.edit('first');const flight=s.flush();s.edit('second');void s.flush();
 expect(put).toHaveBeenCalledTimes(1);done({markdown:'first',revision:'v1'});await flight;
 expect(put.mock.calls).toEqual([['first',null],['second','v1']]);expect(s.read().markdown).toBe('second');s.detach();
});
it('recovers an offline draft without replacing changes made on a different device',async()=>{
 const {make,get,put}=setup({markdown:'base',revision:'v0'});const a=make();await a.load();a.edit('本机');a.detach();
 get.mockResolvedValue({markdown:'远端',revision:'v1'});const b=make();await b.load();expect(b.read()).toMatchObject({markdown:'本机',status:'conflict',remote:{markdown:'远端'}});await b.flush();expect(put).not.toHaveBeenCalled();b.resolve('merge');await b.flush();expect(put).toHaveBeenCalledWith('远端\n\n本机','v1');b.detach();
});
it('retains draft after transport failure and handles a conflicting save explicitly',async()=>{
 const {make,put}=setup();const s=make();await s.load();s.edit('draft');
 put.mockRejectedValueOnce(new Error('offline'));await s.flush();expect(s.read()).toMatchObject({markdown:'draft',status:'error'});put.mockRejectedValueOnce(Object.assign(new Error('conflict'),{current:{markdown:'elsewhere',revision:'r3'}}));await s.flush();expect(s.read().status).toBe('conflict');s.resolve('remote');expect(s.read()).toMatchObject({markdown:'elsewhere',status:'saved'});expect(put).toHaveBeenCalledTimes(2);s.detach();
});
it('a successful write in one tab never deletes the unsaved draft in another',async()=>{
 const {make,get,put}=setup();const a=make(),b=make();await a.load();await b.load();let finish!:(n:NotePage)=>void;
 put.mockImplementationOnce(()=>new Promise(r=>{finish=r;}));a.edit('A');const flight=a.flush();b.edit('B offline');
 finish({markdown:'A',revision:'r1'});await flight;put.mockRejectedValueOnce(Error('offline'));await b.flush();a.detach();b.detach();
 get.mockResolvedValue({markdown:'A',revision:'r1'});const reopen=make();await reopen.load();expect(reopen.read()).toMatchObject({markdown:'B offline',status:'conflict'});reopen.detach();
});
it('keeps the latest intent when reverting during a save whose acknowledgement is lost',async()=>{
 const {make,get,put}=setup({markdown:'base',revision:'r1'});const s=make();await s.load();let fail!:(e:Error)=>void;
 put.mockImplementationOnce(()=>new Promise((_,reject)=>{fail=reject;}));s.edit('sent');const flight=s.flush();s.edit('base');fail(Error('ACK lost'));await flight;s.detach();
 get.mockResolvedValue({markdown:'sent',revision:'r2'});const reopen=make();await reopen.load();expect(reopen.read()).toMatchObject({markdown:'base',status:'conflict'});reopen.detach();
});

it('does not revive an acknowledged draft after another edit and reload',async()=>{
 const {make,get,put}=setup();const first=make();await first.load();first.edit('older note');
 put.mockRejectedValueOnce(new Error('ACK lost'));await first.flush();first.detach();
 // The write succeeded on the server before the connection closed.
 get.mockResolvedValue({markdown:'older note',revision:'r1'});
 const second=make();await second.load();expect(second.read().status).toBe('saved');
 second.edit('latest note');await second.flush();second.detach();
 get.mockResolvedValue({markdown:'latest note',revision:'v2'});
 const third=make();await third.load();
 expect(third.read()).toMatchObject({markdown:'latest note',status:'saved',alternates:[]});
 third.detach();
});

it('does not clear a draft edited by its owner while recovery is loading',async()=>{
 const {make,get}=setup();const owner=make();await owner.load();owner.edit('acknowledged');
 let reply!:(snapshot:NotePage)=>void;
 get.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;}));
 const visitor=make();const loading=visitor.load();owner.edit('still typing');
 reply({markdown:'acknowledged',revision:'r1'});await loading;visitor.detach();owner.detach();
 get.mockResolvedValue({markdown:'acknowledged',revision:'r1'});
 const reopened=make();await reopened.load();
 expect(reopened.read()).toMatchObject({markdown:'still typing',status:'conflict'});reopened.detach();
});
