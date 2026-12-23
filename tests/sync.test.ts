import {expect,it} from 'vitest'
import {fixture} from './fixture.ts'
import {Sync,http} from '../packages/offline/sync.ts'
import {consent} from '../packages/offline/workspace.ts'
import {push} from '../packages/contracts/api.ts'
it('persists retries across restart, honours cancellation and sends ordered revisions',async({onTestFinished})=>{
 const user=crypto.randomUUID()
 const f=await fixture(user);onTestFinished(f.close)
 const h=await f.p.create('abc')
 await f.p.update(h.id,1,{name:'two'})
 await f.s.run(tx=>tx.put('registered','true'))
 const broken=new Sync(f.s,user,async()=>{throw Error('offline')})
 await expect(broken.run()).rejects.toThrow('offline')
 const jobs=(await broken.status()).jobs
 expect(jobs[0]?.attempts).toBe(1)
 expect(jobs[0]?.retryAfter).toBeGreaterThan(Date.now())
 const s=await f.restart()
 const sent:string[]=[]
 const sync=new Sync(s,user,async(_,path,body)=>{
 if(path.startsWith('sync/pull'))return {status:200,data:{items:[],next:'0'}}
 const ops=push.parse(body).operations
 return {status:200,data:{results:ops.map(op=>{
 sent.push(op.operationId)
 return {id:op.id,operationId:op.operationId,revision:op.action==='create'?1:op.baseRevision+1}
 })}}
 })
 await expect(sync.run(AbortSignal.abort())).rejects.toThrow()
 await sync.retry();await sync.run()
 expect(sent).toEqual(jobs.map(j=>j.operationId))
 expect((await sync.status()).state).toBe('synced')
 await consent(s,false)
 await expect(sync.run()).rejects.toThrow('paused')
})
it('isolates rejected operations and allows independent progress',async({onTestFinished})=>{
 const user=crypto.randomUUID()
 const f=await fixture(user);onTestFinished(f.close)
 const bad=await f.p.create('bad')
 await f.p.create('good')
 await f.s.run(tx=>tx.put('registered','true'))
 const sync=new Sync(f.s,user,async(_,path,body)=>{
 if(path.startsWith('sync/pull'))return {status:200,data:{items:[],next:'0'}}
 const ops=push.parse(body).operations
 return ops.some(o=>o.id===bad.id)?{status:400,data:{}}:{status:200,data:{results:ops.map(o=>({id:o.id,operationId:o.operationId,revision:1}))}}
 })
 await sync.run()
 const status=await sync.status()
 expect(status.state).toBe('failed')
 expect(status.jobs.map(j=>j.id)).toEqual([bad.id])
})
it('refuses another account before sending any workspace payload',async()=>{
 const transport=http('https://example.org',crypto.randomUUID(),async()=>'test',async()=>Response.json({id:crypto.randomUUID(),revision:1,deleted:false,document:{schemaVersion:1,displayName:''}}))
 await expect(transport('POST','sync/push',{})).rejects.toThrow('wrong session')
})
it('resumes consent without re-enqueuing a previously scheduled head',async({onTestFinished})=>{
 const user=crypto.randomUUID()
 const f=await fixture(user);onTestFinished(f.close)
 const project=await f.p.create('one')
 const sync=new Sync(f.s,user,async()=>{throw Error('offline')})
 await consent(f.s,false);await consent(f.s,true)
 expect((await sync.status()).jobs).toHaveLength(1)
 await consent(f.s,false)
 await f.p.update(project.id,1,{name:'changed while paused'})
 await consent(f.s,true)
 expect((await sync.status()).jobs.map(j=>j.document?.name)).toEqual(['one','changed while paused'])
})
it('retains opaque changes and advances to static documents without pushing legacy jobs',async({onTestFinished})=>{
 const user=crypto.randomUUID()
 const f=await fixture(user);onTestFinished(f.close)
 const h=await f.p.create('static')
 const legacy={...h.document,kind:'video',extra:{unknown:true}}
 await f.s.run(async tx=>{
 await tx.put('registered','true')
 const [row]=await tx.scan('queue/')
 if(!row)throw Error('missing job')
 await tx.put(row.k,JSON.stringify({...JSON.parse(row.v),document:legacy}))
 })
 const first={resource:'projects',cursor:'1',id:crypto.randomUUID(),revision:1,deleted:false,uploaded:null,document:legacy}
 const newer={...first,cursor:'2',revision:2,document:{...legacy,name:'later'}}
 const second={...first,cursor:'3',id:crypto.randomUUID(),document:h.document}
 const sync=new Sync(f.s,user,async(method,path)=>{
 expect(method).toBe('GET')
 return {status:200,data:{items:path.endsWith('after=0')?[first,newer,second]:[],next:'3'}}
 })
 await sync.run()
 expect((await sync.status()).jobs[0]).toMatchObject({failed:'unsupported_document',document:legacy})
 await expect(f.p.open(first.id)).rejects.toThrow('unsupported_document')
 await expect(f.p.create('overwrite','design',{},first.id)).rejects.toThrow('unsupported_document')
 expect((await f.p.open(second.id)).document).toEqual(h.document)
 for(const row of [first,newer]){
 const raw=await f.s.run(tx=>tx.get(`unsupported/projects/${row.id}/${row.cursor}`))
 expect(JSON.parse(raw??'null')).toEqual(row)
 }
})
