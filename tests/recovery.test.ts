import {expect,it} from 'vitest'
import {DatabaseSync} from 'node:sqlite'
import {sqlite} from '../packages/offline/node.ts'
import {fixture,source,png,layer} from './fixture.ts'
import {Projects} from '../packages/offline/projects.ts'
import {Autosave} from '../packages/offline/autosave.ts'
import {accounting,available,cleanup,discard,importMedia} from '../packages/offline/media.ts'
import {pack,unpack} from '../packages/offline/archive.ts'
it('upgrades a populated SQLite v1 and refuses a future version',async()=>{
 const db=new DatabaseSync(':memory:')
 db.close()
 const f=await fixture()
 try{
 const old=new DatabaseSync(f.root+'/old')
 old.exec("create table records(k text primary key,v text not null);insert into records values ('a/backup/b','keep'),('x','ok');pragma user_version=1")
 old.close()
 const upgraded=await sqlite(f.root+'/old')
 expect(await upgraded.run(tx=>tx.get('a/backup/b'))).toBe('keep')
 expect(await upgraded.run(tx=>tx.get('x'))).toBe('ok')
 await upgraded.close()
 const future=new DatabaseSync(f.root+'/old');future.exec('pragma user_version=99');future.close()
 await expect(sqlite(f.root+'/old')).rejects.toThrow()
 }finally{await f.close()}
})
it('recovers journal after termination and rollback, quarantines corrupt head',async({onTestFinished})=>{
 const f=await fixture();onTestFinished(f.close)
 const h=await f.p.create('before')
 const a=new Autosave(f.p)
 await a.stage(h.id,1,{...h.document,name:'after'})
 a.cancelTimer(h.id)
 expect(await a.dirty(h.id)).toBe(true)
 await expect(f.s.run(async tx=>{await tx.del('journal/'+h.id);throw Error('db failure')})).rejects.toThrow()
 const s=await f.restart(),b=new Autosave(new Projects(s))
 expect((await b.recover(h.id)).document.name).toBe('after')
 await s.run(tx=>tx.put('projects/'+h.id,'{'))
 expect((await b.recover(h.id)).document.name).toBe('after')
 expect(await b.dirty(h.id)).toBe(false)
})
it('handles insufficient space, failed writes, cancellation, missing files and relinking',async({onTestFinished})=>{
 const f=await fixture();onTestFinished(f.close)
 await expect(importMedia({...f.s,files:{...f.files,available:async()=>0}},source(png()))).rejects.toThrow('quota')
 await expect(importMedia({...f.s,files:{...f.files,write:async()=>{throw Error('io')}}},source(png()))).rejects.toThrow('io')
 await expect(importMedia(f.s,source(png()),AbortSignal.abort())).rejects.toThrow()
 await expect(importMedia(f.s,source(png().slice(0,50)))).rejects.toThrow()
 const a=await importMedia(f.s,source(png()))
 await f.files.remove(a.file+'-0')
 expect(await available(f.s,a.id)).toBe(false)
 await importMedia(f.s,source(png()),undefined,a.id)
 await cleanup(f.s)
 expect(await available(f.s,a.id)).toBe(true)
 expect((await accounting(f.s)).temporary).toBe(0)
})
it('rejects tampered, over-limit, truncated and trailing archive bytes without publication',async({onTestFinished})=>{
 const f=await fixture();onTestFinished(f.close)
 const a=await importMedia(f.s,source(png()))
 const h=await f.p.create('test','poster',{layers:[layer(a.id)]})
 const data=Buffer.concat(await Array.fromAsync(pack(f.s,h.id,true)))
 const corrupt=Buffer.from(data);corrupt[81]=0
 for(const bad of [corrupt,data.slice(0,-1),Buffer.concat([data,png()])])await expect(unpack(f.s,source(bad))).rejects.toThrow()
 await expect(unpack(f.s,source(data),{bytes:3})).rejects.toThrow()
 expect(await f.p.list()).toHaveLength(1)
 expect((await accounting(f.s)).temporary).toBe(0)
})
it('rejects correctly hashed traversal, script templates and future schemas',async({onTestFinished})=>{
 const {createHash}=await import('node:crypto')
 const f=await fixture();onTestFinished(f.close)
 const ref=crypto.randomUUID()
 const h=await f.p.create('test','design',{layers:[layer(ref)]})
 const manifest={schemaVersion:1,project:h.document,presets:[],templates:[],assets:[{id:ref,path:null,info:null}]}
 for(const patch of [{project:{...h.document,timeline:{}}},{assets:[{id:ref,path:'../escape',info:null}]},{templates:[{schemaVersion:1,name:'x',width:1,height:1,layers:[],script:'bad'}]},{schemaVersion:2}]){
 const body=Buffer.from(JSON.stringify({...manifest,...patch}))
 const header=Buffer.from('KROMA1'+String(body.length).padStart(10,'0')+createHash('sha256').update(body).digest('hex'))
 await expect(unpack(f.s,source(Buffer.concat([header,body])))).rejects.toThrow()
 }
 expect(await f.p.list()).toHaveLength(1)
})
it('recovers a staged orphan and detects corrupted PNG data',async({onTestFinished})=>{
 const f=await fixture();onTestFinished(f.close)
 const bad=png();bad[43]=0
 await expect(importMedia(f.s,source(bad))).rejects.toThrow()
 const {stage}=await import('../packages/offline/media.ts')
 const orphan=await stage(f.s,source(png()))
 const s=await f.restart()
 expect((await accounting(s)).temporary).toBe(png().length)
 await cleanup(s)
 await expect(s.files.read(orphan.file+'-0')).rejects.toThrow()
})
it('leaves unsupported local heads intact through edit and recovery attempts',async({onTestFinished})=>{
 const f=await fixture();onTestFinished(f.close)
 const h=await f.p.create('legacy')
 const raw=JSON.stringify({...h,document:{...h.document,kind:'video',future:{keep:1}}})
 const k='projects/'+h.id
 await f.s.run(tx=>tx.put(k,raw))
 await expect(f.p.update(h.id,1,{name:'x'})).rejects.toThrow('unsupported_document')
 await expect(new Autosave(f.p).recover(h.id)).rejects.toThrow('unsupported_document')
 expect(await f.s.run(tx=>tx.get(k))).toBe(raw)
 const header=Buffer.alloc(32)
 header.writeUInt32BE(24);header.write('ftypisom',4)
 await expect(importMedia(f.s,source(header))).rejects.toThrow('unsupported')
 expect(await accounting(f.s)).toMatchObject({temporary:0,originals:0})
 const image=await importMedia(f.s,source(png()))
 await f.s.run(tx=>tx.put(k,JSON.stringify({...h,document:{...h.document,timeline:{source:image.id}}})))
 await expect(discard(f.s,image.id,true)).rejects.toThrow('protected')
 expect(await available(f.s,image.id)).toBe(true)
})
