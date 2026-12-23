import {z} from 'zod'
import {changes,cursor as cursorSchema,push,pushed,entity,documents,type Change} from '../contracts/api.ts'
import {id} from '../contracts/media.ts'
import {active,check,encode,read,bytes,LocalError,type Tx} from './storage.ts'
import {key,queueKey,kinds,save,supported,references,enqueue,type Kind,type Session,type Job,type Head,type Workspace} from './workspace.ts'
import type {Asset} from './media.ts'

type ChangeRow=z.infer<typeof Change>
type Transport=(method:'GET'|'POST',path:string,body:unknown,signal?:AbortSignal)=>Promise<{status:number,data:unknown}>
type Packet={job:Job,base:number}
class ResponseError extends Error{
 status:number
 constructor(status:number){super('request failed');this.status=status}
}
const control=(e:unknown)=>e instanceof LocalError&&['locked','cancelled','paused','binding','wrong session'].includes(e.message)
const cursorKey=(owner:string,device:string)=>'cursor/'+owner+'/'+device
export function http(origin:string,owner:string,token:(refresh:boolean)=>Promise<string>,request:typeof fetch=fetch):Transport{
 const url=new URL(origin)
 check(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)),'unsafe origin')
 let verified:string|undefined
 return async(method,path,body,signal)=>{
 for(const refresh of [false,true]){
 const credential=await token(refresh)
 const headers={Authorization:'Bearer '+credential,'Content-Type':'application/json'}
 if(verified!==credential){
 const me=await request(url.origin+'/v1/me',{headers,signal,redirect:'error'})
 if(me.status===401&&!refresh)continue
 if(!me.ok)throw new ResponseError(me.status)
 check(entity('profiles').parse(await me.json()).id===owner,'wrong session')
 verified=credential
 }
 const res=await request(url.origin+'/v1/'+path,{method,headers,body:body===undefined?undefined:encode(body),signal,redirect:'error'})
 if(res.status===401&&!refresh)continue
 return {status:res.status,data:await res.json()}
 }
 throw new ResponseError(401)
 }
}
const resource=(h:Pick<Job,'kind'|'id'>)=>key(h.kind,h.id)
const jobList=async(tx:Tx)=>(await tx.scan('queue/')).map(r=>JSON.parse(r.v) as Job)
async function settle(tx:Tx,job:Job,revision:number){
 const k=resource(job)
 if(await tx.get('inflight/'+k)!==job.operationId)return
 await tx.del('inflight/'+k)
 const deferred=await read<ChangeRow>(tx,'defer/'+k)
 if(deferred&&deferred.revision>revision)await tx.put('conflict/'+k,encode(deferred))
 await tx.del('defer/'+k)
}
async function preserveUnsupported(tx:Tx,c:ChangeRow){
 const k=`unsupported/${c.resource}/${c.id}`
 await tx.put(k,c.cursor)
 await tx.put(`${k}/${c.cursor}`,encode(c))
}
async function replace(tx:Tx,w:Workspace,s:Session,c:ChangeRow){
 const kind=c.resource as Kind
 const k=key(kind,c.id)
 const head=await read<Head>(tx,k)
 if(c.deleted)await tx.put('remoteDeleted/'+k,String(c.revision))
 else await tx.del('remoteDeleted/'+k)
 await tx.del('dirty/'+k)
 if(!head&&c.deleted){await tx.put('tomb/'+k,encode(c.revision));return}
 const document=documents[kind].parse(c.deleted?head?.document:c.document)
 await tx.put('ack/'+k,String(c.revision))
 await save(tx,w,{id:c.id,kind,document,revision:(head?.revision??0)+1,created:head?.created??Date.now(),modified:Date.now(),deleted:c.deleted,server:c.revision},s.uuid,false)
 if(kind==='projects')await tx.del('history/'+c.id)
}
async function mark(tx:Tx,job:Job,reason:string,retry:boolean){
 const existing=await read<Job>(tx,queueKey(job))
 if(!existing)return
 existing.attempts++
 existing.retryAfter=Date.now()+Math.min(60000,Math.ceil(1000*2**(existing.attempts-1)*(1+Math.random()/2)))
 if(!retry||existing.attempts>=5)existing.failed=reason
 await tx.put(queueKey(job),encode(existing))
}
export class Sync{
 s:Session
 transport:Transport
 owner:string
 busy=false
 constructor(s:Session,owner:string,transport:Transport){this.s=s;this.owner=id.parse(owner);this.transport=transport}
 async status(){
 return this.s.run(async(tx,w)=>{
 const jobs=await jobList(tx)
 const conflicts=await tx.scan('conflict/')
 const state=!w.enabled?w.started?'paused':'local only':this.busy?'syncing':conflicts.length?'conflict':jobs.some(j=>j.failed)?'failed':jobs.length?'pending':'synced'
 return {state,jobs,conflicts:conflicts.map(r=>JSON.parse(r.v) as ChangeRow)}
 })
 }
 async retry(){
 await this.s.run(async tx=>{
 for(const j of await jobList(tx))if(!await tx.get('conflict/'+resource(j))){
 j.attempts=0;j.retryAfter=0;delete j.failed;await tx.put(queueKey(j),encode(j))
 }
 })
 }
 private generation=0
 private transaction<T>(work:(tx:Tx,w:Workspace)=>Promise<T>){
 return this.s.run(async(tx,w)=>{
 check(w.enabled&&w.owner===this.owner&&(w.consentGeneration??0)===this.generation,'paused')
 return work(tx,w)
 })
 }
 private async call(path:string,signal?:AbortSignal,body?:unknown){
 active(signal)
 const ensure=()=>this.transaction(async()=>{})
 await ensure()
 let res:Awaited<ReturnType<Transport>>
 try{
 res=await this.transport(body===undefined?'GET':'POST',path,body,signal)
 }finally{
 active(signal)
 await ensure()
 }
 if(res.status!==200)throw new ResponseError(res.status)
 return res.data
 }
 private async register(device:string,platform:string,signal?:AbortSignal){
 if(await this.transaction(tx=>tx.get('registered')))return
 try{
 const response=await this.call('devices',signal,{id:device,document:{schemaVersion:1,name:'Kroma',platform}})
 check(entity('devices').parse(response).id===device,'wrong device')
 }catch(e){
 if(!(e instanceof ResponseError&&e.status===409))throw e
 await this.call('sync/pull?deviceId='+device+'&limit=1',signal)
 }
 await this.transaction(async(tx,w)=>{
 check(w.device===device,'binding')
 await tx.put('registered','true')
 })
 }
 private async describe(job:Job,signal?:AbortSignal){
 if(!job.document)return
 for(const uuid of references(job.document)){
 const meta=await this.transaction(async tx=>({known:await tx.get('known/'+uuid),asset:await read<Asset>(tx,'asset/'+uuid)}))
 if(meta.known){
 if(meta.asset&&meta.known!=='true'){
 const known=documents.media_assets.parse(JSON.parse(meta.known))
 check(known.mime===meta.asset.info.mime&&known.bytes===meta.asset.info.bytes&&known.width===meta.asset.info.width&&known.height===meta.asset.info.height,'asset collision')
 }
 continue
 }
 if(!meta.asset)throw new ResponseError(400)
 const {schemaVersion,bytes,width,height,mime}=meta.asset.info
 const document=documents.media_assets.parse({schemaVersion,bytes,width,height,mime})
 try{entity('media_assets').parse(await this.call('assets',signal,{id:uuid,document}))}
 catch(e){
 if(!(e instanceof ResponseError&&e.status===409))throw e
 const existing=entity('media_assets').parse(await this.call('assets/'+uuid,signal))
 check(encode(existing.document)===encode(document),'asset collision')
 }
 await this.transaction(async tx=>{
 await tx.put('known/'+uuid,'true')
 })
 }
 }
 private async send(device:string,packets:Packet[],signal?:AbortSignal):Promise<void>{
 if(!packets.length)return
 try{
 const payload=push.parse({deviceId:device,operations:packets.map(({job:j,base})=>({
 operationId:j.operationId,id:j.id,resource:j.kind,action:j.document?base?'update':'create':'delete',
 ...(base?{baseRevision:base}:{}),...(j.document?{document:j.document}:{})
 }))})
 if(bytes(encode(payload))>262144)throw new ResponseError(413)
 await this.transaction(async(tx,w)=>{
 for(const {job} of packets){
 check(job.owner===undefined||job.owner===w.owner,'binding')
 check(job.device===undefined||job.device===w.device,'binding')
 await tx.put('inflight/'+resource(job),job.operationId)
 }
 })
 const {results}=pushed.parse(await this.call('sync/push',signal,payload))
 check(results.length===packets.length,'missing receipts')
 await this.transaction(async tx=>{
 for(const [i,{job,base}] of packets.entries()){
 const r=results[i]
 check(r?.id===job.id&&r.operationId===job.operationId&&r.revision===base+1,'invalid receipt')
 await settle(tx,job,r.revision)
 if(!await tx.get(queueKey(job)))continue
 const k=resource(job)
 const head=await read<Head>(tx,k)
 check(head,'missing')
 head.server=r.revision
 await tx.put(k,encode(head))
 await tx.put('ack/'+k,String(r.revision))
 await tx.del(queueKey(job))
 if(await tx.get('pending/'+k)===String(job.seq))await tx.del('pending/'+k)
 if(job.document===null)await tx.put('remoteDeleted/'+k,String(r.revision))
 }
 })
 }catch(e){
 active(signal)
 if(control(e))throw e
 const code=e instanceof ResponseError?e.status:0
 if([400,404,409,413].includes(code))await this.transaction(async tx=>{
 for(const {job} of packets)await settle(tx,job,0)
 })
 if(packets.length>1&&[400,404,409,413].includes(code)){
 const mid=Math.floor(packets.length/2)
 await this.send(device,packets.slice(0,mid),signal)
 await this.send(device,packets.slice(mid),signal)
 return
 }
 await this.transaction(async tx=>{
 for(const {job} of packets)await mark(tx,job,String(code),!code||code>=500||code===429)
 })
 if(!code||code===401||code===429||code>=500)throw e
 }
 }
 private async pull(device:string,signal?:AbortSignal){
 const ck=cursorKey(this.owner,device)
 const stored=await this.transaction(async tx=>{
 const current=await tx.get(ck)
 if(current!==undefined)return current
 const legacy=await tx.get('cursor/'+device)
 if(legacy!==undefined){
 check(cursorSchema.safeParse(legacy).success,'invalid cursor')
 await tx.put(ck,legacy)
 }
 return legacy
 })
 let cursor='0'
 if(stored!==undefined){
 const parsed=cursorSchema.safeParse(stored)
 if(!parsed.success)throw new LocalError('invalid cursor')
 cursor=parsed.data
 }
 for(;;){
 const page=changes.parse(await this.call('sync/pull?limit=10&deviceId='+device+'&after='+cursor,signal))
 if(!page.items.length){
 check(page.next===cursor,'bad cursor')
 return
 }
 let next=cursor
 await this.transaction(async(tx,w)=>{
 check((await tx.get(ck)??'0')===cursor,'stale pull')

 for(const c of page.items){
 check(BigInt(c.cursor)>BigInt(next),'bad cursor')
 next=c.cursor
 if(c.document&&!documents[c.resource].safeParse(c.document).success){
 await preserveUnsupported(tx,c)
 continue
 }
 if(c.resource==='media_assets'){
 if(!c.deleted)await tx.put('known/'+c.id,encode(c.document))
 else await tx.del('known/'+c.id)
 }
 if(!kinds.includes(c.resource as Kind))continue
 const k=key(c.resource as Kind,c.id)
 const head=await read<Head>(tx,k)
 if(head&&head.server>=c.revision)continue
 if((!head&&await tx.get(`unsupported/${k}`))||
 (head&&!await supported(tx,head.kind,head.document))||
 (c.document&&!await supported(tx,c.resource as Kind,documents[c.resource as Kind].parse(c.document)))){
 await preserveUnsupported(tx,c)
 continue
 }
 if(await tx.get('inflight/'+k)){await tx.put('defer/'+k,encode(c));continue}
 if(await tx.get('pending/'+k)||await tx.get('dirty/'+k)||await tx.get('journal/'+c.id)||await tx.get('conflict/'+k)){
 await tx.put('conflict/'+k,encode(c))
 }else await replace(tx,w,this.s,c)
 }
 check(page.next===next,'bad cursor')
 await tx.put(ck,next)
 })
 cursor=next
 }
 }
 async run(signal?:AbortSignal){
 active(signal)
 check(!this.busy,'busy')
 this.busy=true
 try{
 const {device,sequence,platform}=await this.s.run(async(_tx,w)=>{
 check(w.owner===this.owner&&w.enabled,'paused')
 this.generation=w.consentGeneration??0
 return {device:w.device,sequence:w.sequence,platform:w.platform??'web'}
 })
 await this.register(device,platform,signal)
 const blocked=new Set<string>()
 let after=''
 for(;;){
 const page=await this.transaction(async tx=>{
 return tx.scan('queue/',after,20)
 })
 const queue=page.map(row=>JSON.parse(row.v) as Job).filter(j=>j.seq<=sequence)
 if(!queue.length)break
 after=page.at(-1)?.k??after
 for(let i=0;i<queue.length;){
 const packets:Packet[]=[]
 const seen=new Set<string>()
 while(i<queue.length&&packets.length<20){
 const job=queue[i]
 if(!job)break
 const k=resource(job)
 if(seen.has(k))break
 i++
 if(blocked.has(k))continue
 if(job.failed||job.retryAfter>Date.now()){blocked.add(k);continue}
 const base=await this.transaction(async(tx,w)=>{
 if((job.owner!==undefined&&job.owner!==w.owner)||(job.device!==undefined&&job.device!==w.device)){
 await mark(tx,job,'binding',false)
 return
 }
 if(await tx.get('conflict/'+k)||!await tx.get(queueKey(job)))return
 const head=await read<Head>(tx,k)
 if((head&&!await supported(tx,head.kind,head.document))||(job.document&&!await supported(tx,job.kind,job.document))){
 await mark(tx,job,'unsupported_document',false)
 return
 }
 const tomb=await tx.get('remoteDeleted/'+k)
 if(tomb&&head){
 await tx.put('conflict/'+k,encode({id:job.id,resource:job.kind,deleted:true,revision:Number(tomb),document:null,uploaded:null,cursor:'0'}))
 return
 }
 if(!head){await mark(tx,job,'missing_head',false);return}
 const base=job.base===undefined?head.server:job.base
 if(!Number.isSafeInteger(base)||base<0||(job.document===null&&base===0)){
 await mark(tx,job,'invalid_job',false);return
 }
 return base
 })
 if(base===undefined){blocked.add(k);continue}
 try{await this.describe(job,signal)}
 catch(e){
 active(signal)
 if(control(e)||(e instanceof ResponseError&&e.status===401))throw e
 await this.transaction(async tx=>{
 await mark(tx,job,'descriptor',!(e instanceof z.ZodError))
 })
 blocked.add(k);continue
 }
 seen.add(k);packets.push({job,base})
 }
 await this.send(device,packets,signal)
 for(const {job} of packets)if(await this.transaction(tx=>tx.get(queueKey(job))))blocked.add(resource(job))
 }
 }
 await this.pull(device,signal)
 }finally{this.busy=false}
 }
 async resolve(kind:Kind,uuid:string,choice:'local'|'remote'|'both'){
 return this.s.run(async(tx,w)=>{
 check(kinds.includes(kind),'invalid kind')
 check(choice==='local'||choice==='remote'||choice==='both','invalid choice')
 const k=key(kind,uuid)
 const remote=await read<ChangeRow>(tx,'conflict/'+k)
 const h=await read<Head>(tx,k)
 check(w.enabled&&w.owner===this.owner,'paused')
 check(h&&remote&&!await tx.get('journal/'+uuid),'no resolvable conflict')
 check(await supported(tx,kind,h.document)&&(!remote.document||documents[kind].safeParse(remote.document).success),'unsupported_document')
 await tx.put('resolved/'+k+'/'+this.s.uuid(),encode({local:h,remote}))
 for(const j of await jobList(tx))if(resource(j)===k)await tx.del(queueKey(j))
 await tx.del('pending/'+k)
 await tx.del('inflight/'+k)
 await tx.del('defer/'+k)
 await tx.del('dirty/'+k)
 let fork:string|undefined
 if(choice==='local'&&!remote.deleted){
 h.server=remote.revision
 await tx.put(k,encode(h))
 await tx.del('remoteDeleted/'+k)
 await enqueue(tx,w,h,this.s.uuid)
 }else{
 if(!h.deleted&&(choice==='both'||(choice==='local'&&remote.deleted))){
 fork=this.s.uuid()
 const copy={...h,id:fork,revision:1,server:0,deleted:false,modified:Date.now()}
 await save(tx,w,copy,this.s.uuid)
 }
 await replace(tx,w,this.s,remote)
 }
 await tx.del('conflict/'+k)
 return fork
 })
 }
}
