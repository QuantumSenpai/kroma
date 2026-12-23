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

for(const mode of ['reject','resume-reject','resume-success'])it('preserves the outbox across consent changes during push '+mode,async({onTestFinished})=>{
 const owner=crypto.randomUUID()
 const f=await fixture(owner);onTestFinished(f.close)
 await f.p.create('pending')
 await f.s.run(tx=>tx.put('registered','true'))
 const sync=new Sync(f.s,owner,async(_,path,body)=>{
 expect(path).toBe('sync/push')
 const [op]=push.parse(body).operations
 if(!op)throw Error('missing operation')
 await consent(f.s,false)
 if(mode.startsWith('resume'))await consent(f.s,true)
 if(mode.endsWith('reject'))throw Error('offline')
 return {status:200,data:{results:[{id:op.id,operationId:op.operationId,revision:1}]}}
 })
 const before=(await sync.status()).jobs
 const error=await sync.run().catch(e=>e)
 expect((await sync.status()).jobs).toEqual(before)
 expect(error?.message).toBe('paused')
})

it('resumes legacy jobs and cursors and rolls back a malformed page',async({onTestFinished})=>{
 const owner=crypto.randomUUID()
 const f=await fixture(owner);onTestFinished(f.close)
 const h=await f.p.create('legacy')
 const device=await f.s.run(async(tx,w)=>{
 const [row]=await tx.scan('queue/')
 if(!row)throw Error('missing job')
 const j=JSON.parse(row.v)
 delete j.base;delete j.device;delete j.owner
 await tx.put(row.k,JSON.stringify(j))
 await tx.put('cursor/'+w.device,'7')
 await tx.put('registered','true')
 return w.device
 })
 const peer=crypto.randomUUID()
 const sync=new Sync(await f.restart(),owner,async(_,path,body)=>{
 if(path==='sync/push'){
 const [op]=push.parse(body).operations
 if(!op)throw Error('missing operation')
 expect(op.action).toBe('create')
 return {status:200,data:{results:[{operationId:op.operationId,id:h.id,revision:1}]}}
 }
 expect(path.endsWith('after=7')).toBe(true)
 return {status:200,data:{next:'9',items:[{resource:'projects',id:peer,cursor:'8',revision:1,deleted:false,document:h.document,uploaded:null}]}}
 })
 await expect(sync.run()).rejects.toThrow('bad cursor')
 expect(await sync.s.run(tx=>tx.get('projects/'+peer))).toBeUndefined()
 expect(await sync.s.run(tx=>tx.get('cursor/'+owner+'/'+device))).toBe('7')
 expect((await sync.status()).jobs).toEqual([])
})

for(const next of [null,crypto.randomUUID()])it('locks a pending push after identity change '+(next?'switch':'logout'),async({onTestFinished})=>{
 const owner=crypto.randomUUID()
 const f=await fixture(owner);onTestFinished(f.close)
 await f.p.create('local')
 await f.s.run(tx=>tx.put('registered','true'))
 const sync=new Sync(f.s,owner,async()=>{f.user.id=next;throw Error('offline')})
 const jobs=(await sync.status()).jobs
 await expect(sync.run()).rejects.toThrow('locked')
 f.user.id=owner
 const reopened=new Sync(await f.spaces.open(f.wid),owner,sync.transport)
 expect((await reopened.status()).jobs).toEqual(jobs)
})

it('bounds backoff, pauses after five failures and permits explicit retry',async({onTestFinished})=>{
 const owner=crypto.randomUUID()
 const f=await fixture(owner);onTestFinished(f.close)
 await f.p.create('backoff')
 await f.s.run(tx=>tx.put('registered','true'))
 let pushes=0
 const sync=new Sync(f.s,owner,async(_,path)=>{
 if(path.startsWith('sync/pull'))return {status:200,data:{next:'0',items:[]}}
 pushes++;throw Error('offline')
 })
 for(let attempt=1;attempt<=5;attempt++){
 const start=Date.now()
 await expect(sync.run()).rejects.toThrow('offline')
 const [job]=(await sync.status()).jobs
 expect(job?.attempts).toBe(attempt)
 expect(job?.retryAfter).toBeGreaterThanOrEqual(start+1000*2**(attempt-1))
 expect(job?.retryAfter).toBeLessThanOrEqual(Date.now()+60000)
 await f.s.run(async tx=>{
 const [row]=await tx.scan('queue/')
 if(!row)throw Error('missing job')
 await tx.put(row.k,JSON.stringify({...job,retryAfter:0}))
 })
 }
 await sync.run()
 expect(pushes).toBe(5)
 expect((await sync.status()).state).toBe('failed')
 await sync.retry()
 expect((await sync.status()).jobs[0]).toMatchObject({attempts:0,retryAfter:0})
})

it('rolls back head, revision, sequence and job on interrupted enqueue',async({onTestFinished})=>{
 const f=await fixture(crypto.randomUUID());onTestFinished(f.close)
 const sequence=await f.s.run(async(_,w)=>w.sequence)
 const original=f.s.run
 f.s.run=work=>original((tx,w)=>work({...tx,put:async(k,v)=>{
 await tx.put(k,v)
 if(k.startsWith('pending/'))throw Error('interrupted')
 }},w))
 await expect(f.p.create('interrupted')).rejects.toThrow('interrupted')
 f.s.run=original
 const s=await f.restart()
 await s.run(async(tx,w)=>{
 expect(w.sequence).toBe(sequence)
 for(const prefix of ['projects/','queue/','revision/','pending/'])expect(await tx.scan(prefix)).toEqual([])
 })
})

it('refuses mismatched job bindings before transport',async({onTestFinished})=>{
 const owner=crypto.randomUUID()
 const f=await fixture(owner);onTestFinished(f.close)
 await f.p.create('owner mismatch')
 await f.p.create('device mismatch')
 await f.s.run(async tx=>{
 await tx.put('registered','true')
 for(const [i,row] of (await tx.scan('queue/')).entries()){
 await tx.put(row.k,JSON.stringify({...JSON.parse(row.v),[i?'device':'owner']:crypto.randomUUID()}))
 }
 })
 const sync=new Sync(f.s,owner,async(method)=>{
 expect(method).toBe('GET')
 return {status:200,data:{items:[],next:'0'}}
 })
 await sync.run()
 expect((await sync.status()).jobs.map(j=>j.failed)).toEqual(['binding','binding'])
})

it('protects a dirty deleted branch and resolves both without resurrecting it',async({onTestFinished})=>{
 const owner=crypto.randomUUID()
 const f=await fixture(owner);onTestFinished(f.close)
 const h=await f.p.create('local')
 const k='projects/'+h.id
 let incoming=false
 const change={resource:'projects',id:h.id,cursor:'2',revision:2,deleted:false,document:{...h.document,name:'remote'},uploaded:null}
 const sync=new Sync(f.s,owner,async(_,path,body)=>{
 if(path.startsWith('sync/pull')){
 const items=incoming&&path.endsWith('after=0')?[change]:[]
 return {status:200,data:{items,next:incoming?'2':'0'}}
 }
 const [op]=push.parse(body).operations
 if(!op)throw Error('missing operation')
 return {status:200,data:{results:[{id:h.id,operationId:op.operationId,revision:1}]}}
 })
 await f.s.run(tx=>tx.put('registered','true'))
 await sync.run()
 await consent(f.s,false)
 await f.p.update(h.id,1,{},true)
 // A durable dirty branch may predate explicit job manifests.
 await f.s.run(async(_,w)=>{w.enabled=true})
 incoming=true
 await sync.run()
 expect((await f.p.open(h.id)).deleted).toBe(true)
 expect((await sync.status()).conflicts).toEqual([change])
 await f.s.run(async tx=>{
 await tx.put('remoteDeleted/'+k,'1')
 await tx.put('inflight/'+k,crypto.randomUUID())
 await tx.put('defer/'+k,JSON.stringify(change))
 })
 expect(await sync.resolve('projects',h.id,'both')).toBeUndefined()
 expect((await f.p.open(h.id)).document.name).toBe('remote')
 await f.s.run(async tx=>{
 for(const prefix of ['remoteDeleted','inflight','dirty','defer','conflict'])expect(await tx.get(prefix+'/'+k)).toBeUndefined()
 const [saved]=await tx.scan('resolved/'+k+'/')
 expect(JSON.parse(saved?.v??'null')).toMatchObject({local:{deleted:true,document:{name:'local'}},remote:change})
 })
})

it('refuses invalid stored cursors and cursor movement on empty pages',async({onTestFinished})=>{
 const owner=crypto.randomUUID()
 const f=await fixture(owner);onTestFinished(f.close)
 const ck=await f.s.run(async(tx,w)=>{
 const k='cursor/'+owner+'/'+w.device
 await tx.put('registered','true')
 await tx.put(k,'invalid')
 return k
 })
 let calls=0
 const sync=new Sync(f.s,owner,async()=>{calls++;return {status:200,data:{items:[],next:'8'}}})
 await expect(sync.run()).rejects.toThrow('invalid cursor')
 expect(calls).toBe(0)
 await f.s.run(tx=>tx.put(ck,'7'))
 await expect(sync.run()).rejects.toThrow('bad cursor')
 expect(await f.s.run(tx=>tx.get(ck))).toBe('7')
})
