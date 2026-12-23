import {z} from 'zod'
import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'
import {ProjectDocument,Template,Preset,id} from '../contracts/media.ts'
import {check,active,read,encode} from './storage.ts'
import {references,save,pad,key,type Head,type Session} from './workspace.ts'
import {current,newState} from './projects.ts'
import {descriptor,stage,publish,stream,removeStage,type Asset,type Source} from './media.ts'

const manifest=z.strictObject({
 schemaVersion:z.literal(1),project:ProjectDocument,
 snapshots:z.array(z.strictObject({name:z.string().min(1).max(120),document:ProjectDocument})).max(100).default([]),
 assets:z.array(z.strictObject({id,path:z.string().nullable(),info:descriptor.nullable()})).max(1024),
 presets:z.array(Preset).max(100),templates:z.array(Template).max(100)
})
type Limits={bytes?:number,manifest?:number,signal?:AbortSignal}
const ascii=new TextEncoder()
export async function* pack(s:Session,uuid:string,embed=false,limits:Limits & {snapshots?:boolean,presets?:string[],templates?:string[]}={}){
 const {project,assets,snapshots,templates,presets}=await s.run(async tx=>{
 const project=(await current(tx,uuid)).document
 const snapshots=[]
 const presets=[],templates=[]
 if(limits.snapshots)for(const row of await tx.scan('snapshot/'+uuid+'/', '',101)){
 const {name,revision}=JSON.parse(row.v)
 const state=await read<Head>(tx,'revision/'+uuid+'/'+pad(revision))
 check(state,'missing revision')
 snapshots.push({name,document:ProjectDocument.parse(state.document)})
 }
 for(const kind of ['presets','templates'] as const){
 const ids=z.array(id).max(100).parse(limits[kind]??[])
 for(const uuid of ids){
 const entry=await read<Head>(tx,key(kind,uuid))
 check(entry&&!entry.deleted,'missing library item')
 if(kind==='presets')presets.push(Preset.parse(entry.document))
 else templates.push(Template.parse(entry.document))
 }
 }
 const assets=[]
 for(const ref of new Set([project,...templates,...snapshots.map(h=>h.document)].flatMap(references))){
 const a=await read<Asset>(tx,'asset/'+ref)
 const info=a?.info??await read(tx,'missing/'+ref)??null
 assets.push({ref,a,info})
 }
 return {project,assets,snapshots,templates,presets}
 })
 const value=manifest.parse({schemaVersion:1,project,assets:assets.map(({ref,a,info})=>({id:ref,path:embed&&a?'assets/'+ref:null,info})),presets,templates,snapshots})
 const json=ascii.encode(encode(value))
 check(json.length<=(limits.manifest??2**20),'manifest limit')
 const header=ascii.encode('KROMA1'+String(json.length).padStart(10,'0')+bytesToHex(sha256(json)))
 const total=json.length+header.length+(embed?assets.reduce((n,{a})=>n+(a?.info.bytes??0),0):0)
 check(total<=(limits.bytes??8*1024**3),'archive limit')
 active(limits.signal)
 s.valid()
 yield header;yield json
 if(embed)for(const {a} of assets)if(a)for await(const block of stream(s,a)){active(limits.signal);yield block}
}
function reader(input:Source,signal?:AbortSignal){
 const iterator=input[Symbol.asyncIterator]()
 let buffer:Uint8Array=new Uint8Array()
 async function more(){
 while(!buffer.length){
 active(signal)
 const part=await iterator.next()
 if(part.done)return false
 buffer=part.value
 }
 return true
 }
 async function* take(n:number){
 while(n>0){
 active(signal)
 check(await more(),'truncated')
 const count=Math.min(n,buffer.length)
 const out=buffer.subarray(0,count)
 buffer=buffer.subarray(count);n-=count
 yield out
 }
 }
 return {take,more,close:()=>iterator.return?.(),text:async(n:number)=>{
 const data=new Uint8Array(n)
 let offset=0
 for await(const part of take(n)){data.set(part,offset);offset+=part.length}
 return new TextDecoder('utf-8',{fatal:true}).decode(data)
 }}
}
export async function unpack(s:Session,input:Source,limits:Limits={}){
 const r=reader(input,limits.signal)
 const staged:Asset[]=[]
 try{
 const header=await r.text(80)
 check(/^KROMA1\d{10}[0-9a-f]{64}$/.test(header),'bad header')
 const n=Number(header.slice(6,16))
 check(n<=(limits.manifest??2**20)&&n<=16*1024**2,'manifest limit')
 check(n+80<=(limits.bytes??8*1024**3),'archive limit')
 const json=await r.text(n)
 check(bytesToHex(sha256(ascii.encode(json)))===header.slice(16),'checksum')
 const parsed=manifest.safeParse(JSON.parse(json))
 check(parsed.success,'unsupported or invalid archive')
 const m=parsed.data
 const refs=new Set([m.project,...m.templates,...m.snapshots.map(h=>h.document)].flatMap(references))
 const missing:string[]=[]
 let total=80+n
 for(const item of m.assets){
 check(refs.delete(item.id)&&(!item.path||item.path==='assets/'+item.id),'invalid reference')
 if(item.path!==null){
 check(item.path==='assets/'+item.id&&item.info,'invalid name')
 total+=item.info.bytes
 }
 }
 check(!refs.size&&total<=(limits.bytes??8*1024**3),'archive limit or missing descriptor')
 for(const item of m.assets)if(item.path&&item.info){
 const a=await stage(s,r.take(item.info.bytes),limits.signal,item.info.bytes)
 staged.push(a)
 check(encode(a.info)===encode(item.info),'asset mismatch')
 a.id=item.id
 }
 check(!await r.more(),'unexpected content')
 const state=newState(s.uuid(),m.project)
 await s.run(async(tx,w)=>{
 check(!await tx.get('projects/'+state.id),'duplicate')
 for(const item of m.assets){
 const existing=await read<Asset>(tx,'asset/'+item.id)
 if(existing)check(existing.info.digest===item.info?.digest,'asset collision')
 const asset=staged.find(a=>a.id===item.id)
 const pending=await read<{digest:string}>(tx,'missing/'+item.id)
 check(!pending||pending.digest===item.info?.digest,'descriptor collision')
 if(asset&&!existing){await publish(tx,asset);await tx.del('missing/'+item.id)}
 if(!asset&&!existing){
 missing.push(item.id)
 await tx.put('missing/'+item.id,encode(item.info))
 }
 }
 for(const kind of ['templates','presets'] as const)for(const doc of m[kind]){
 const uuid=s.uuid()
 check(!await tx.get(kind+'/'+uuid),'duplicate')
 await save(tx,w,{...state,id:uuid,kind,document:doc},s.uuid)
 }
 active(limits.signal)
 for(const snapshot of m.snapshots){
 await tx.put('revision/'+state.id+'/'+pad(state.revision),encode({...state,document:snapshot.document}))
 await tx.put('snapshot/'+state.id+'/'+s.uuid(),encode({name:snapshot.name,revision:state.revision++}))
 }
 await save(tx,w,state,s.uuid)
 })
 return {state,missing}
 }finally{
 await r.close()?.catch(()=>{})
 for(const a of staged){
 const temp=await s.run(tx=>tx.get('stage/'+a.file)).catch(()=>undefined)
 if(temp)await removeStage(s,{...a,size:a.info.bytes}).catch(()=>{})
 }
 }
}
