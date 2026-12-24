import {PngCheck} from './png.ts'
import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex} from '@noble/hashes/utils.js'
import {z} from 'zod'
import {id,MediaAsset} from '../contracts/media.ts'
import {active,check,encode,part,read,bytes,type Tx} from './storage.ts'
import type {Session} from './workspace.ts'
export type Source=AsyncIterable<Uint8Array>
export type Extractors=Partial<Record<'thumbnail'|'exif'|'profile'|'raw',(input:Source,signal?:AbortSignal)=>Promise<unknown>>>
export const chunkSize=256*1024
export const descriptor=MediaAsset.extend({bytes:z.int().positive().max(64*1024**3),digest:z.string().regex(/^[a-f0-9]{64}$/)})
export type Descriptor=z.infer<typeof descriptor>
export type Asset={id:string,file:string,count:number,info:Descriptor}
type Stage={file:string,count:number,size:number}
const equal=(x:Uint8Array,start:number,s:string)=>Array.from(s).every((c,i)=>x[start+i]===c.charCodeAt(0))
const u32=(x:Uint8Array,i:number)=>new DataView(x.buffer,x.byteOffset,x.length).getUint32(i)
export function inspect(x:Uint8Array,tail:Uint8Array,size:number){
 check(size>=24,'truncated')
 if(x[0]===137&&equal(x,1,'PNG\r\n\x1a\n')&&equal(x,12,'IHDR')){
 check(size>=57&&u32(x,8)===13&&equal(tail,tail.length-8,'IEND\xaeB\x60\x82'),'bad png')
 return {mime:'image/png',width:u32(x,16),height:u32(x,20)}
 }
 if(x[0]===255&&x[1]===216&&tail.at(-2)===255&&tail.at(-1)===217){
 for(let i=2;i+9<x.length&&x[i]===255;){
 const marker=x[i+1]??0
 const len=(x[i+2]??0)*256+(x[i+3]??0)
 check(len>=2&&i+len+2<=size,'bad jpeg')
 if([192,193,194].includes(marker))return {mime:'image/jpeg',height:u32(x,i+5)>>>16,width:u32(x,i+5)&65535}
 i+=len+2
 }
 }
 if(equal(x,0,'RIFF')&&equal(x,8,'WEBP')&&x.length>=30){
 const view=new DataView(x.buffer,x.byteOffset,x.length)
 check(view.getUint32(4,true)+8===size,'bad webp')
 if(equal(x,12,'VP8 ')&&equal(x,23,'\x9d\x01\x2a'))return {mime:'image/webp',width:view.getUint16(26,true)&16383,height:view.getUint16(28,true)&16383}
 if(equal(x,12,'VP8L')&&x[20]===47){
 const bits=view.getUint32(21,true)
 return {mime:'image/webp',width:1+(bits&16383),height:1+((bits>>>14)&16383)}
 }
 check(equal(x,12,'VP8X'),'bad webp')
 return {mime:'image/webp',width:(view.getUint32(24,true)&0xffffff)+1,height:1+view.getUint16(27,true)+x[29]!*65536}
 }
 throw new Error('unsupported or damaged media')
}
export async function* blocks(input:Source,signal?:AbortSignal){
 let block=new Uint8Array(chunkSize),offset=0
 for await(const data of input){
 for(let i=0;i<data.length;){
 active(signal)
 const count=Math.min(data.length-i,chunkSize-offset)
 block.set(data.subarray(i,i+count),offset);offset+=count;i+=count
 if(offset===block.length){yield block;block=new Uint8Array(chunkSize);offset=0}
 }
 }
 if(offset)yield block.slice(0,offset)
}
export async function removeStage(s:Session,item:Stage){
 for(let i=0;i<item.count;i++){s.valid();await s.files.remove(part(item.file,i))}
 await s.run(tx=>tx.del('stage/'+item.file))
}
export async function stage(s:Session,input:Source,signal?:AbortSignal,max=64*1024**3){
 const available=await s.files.available()
 const temp:Stage={file:await s.reserve(),count:0,size:0}
 const hash=sha256.create()
 let first:Uint8Array|undefined,tail=new Uint8Array(0)
 let png:PngCheck|undefined
 try{
 for await(const chunk of blocks(input,signal)){
 s.valid()
 temp.size+=chunk.length
 check(temp.size<=max,'too large')
 check(available===undefined||temp.size<=available,'quota')
 if(!first&&chunk[0]===137)png=new PngCheck()
 png?.feed(chunk)
 first??=chunk
 tail=chunk.length>=12?chunk.slice(-12):new Uint8Array([...tail,...chunk]).slice(-12)
 hash.update(chunk)
 temp.count++
 await s.run(tx=>tx.put('stage/'+temp.file,encode(temp)))
 const name=part(temp.file,temp.count-1)
 await s.files.write(name,chunk)
 const saved=await s.files.read(name)
 check(saved.length===chunk.length&&saved.every((v,i)=>chunk[i]===v),'incomplete write')
 }
 active(signal)
 check(first,'empty')
 png?.finish()
 const info=descriptor.parse({schemaVersion:1,...inspect(first,tail,temp.size),bytes:temp.size,digest:bytesToHex(hash.digest())})
 return {file:temp.file,count:temp.count,id:s.uuid(),info}
 }catch(e){await removeStage(s,temp).catch(()=>{});throw e}
}
export async function publish(tx:Tx,a:Asset){
 check(!await tx.get('asset/'+a.id),'duplicate asset')
 check(await tx.get('stage/'+a.file),'missing stage')
 await tx.put(`by-file/${a.file}`,a.id)
 await tx.put('asset/'+a.id,encode(a))
 await tx.put('digest/'+a.info.digest,a.id)
 await tx.del('stage/'+a.file)
}
export function stream(s:Session,a:Asset):Source{
 return (async function*(){
 const owned=await s.run(tx=>read<Asset>(tx,'asset/'+id.parse(a.id)))
 check(owned&&owned.file===a.file&&owned.info.digest===a.info.digest,'unowned media')
 const hash=sha256.create()
 for(let i=0;i<owned.count;i++){
 s.valid()
 const block=await s.files.read(part(owned.file,i))
 s.valid()
 hash.update(block)
 yield block
 }
 check(bytesToHex(hash.digest())===owned.info.digest,'damaged')
 })()
}
export async function importMedia(s:Session,input:Source,signal?:AbortSignal,relink?:string){
 const a=await stage(s,input,signal)
 let result:Asset
 try{result=await s.run(async tx=>{
 active(signal)
 const known=await tx.get('digest/'+a.info.digest)
 if(relink){
 const old=await read<Asset>(tx,'asset/'+id.parse(relink))
 const missing=await read<Descriptor|null>(tx,'missing/'+relink)
 const remote=await read<{mime:string,bytes:number,width:number,height:number}|boolean>(tx,'known/'+relink)
 if(old){
 check(descriptor.safeParse(old.info).success,'unsupported_document')
 check(a.info.digest===old.info.digest,'wrong media')
 await tx.del(`by-file/${old.file}`)
 await tx.del('asset/'+relink)
 await tx.put('stage/'+old.file,encode({...old,size:old.info.bytes}))
 }else if(missing)check(missing.digest===a.info.digest,'wrong media')
 else if(remote&&typeof remote==='object')check(remote.mime===a.info.mime&&remote.bytes===a.info.bytes&&remote.width===a.info.width&&remote.height===a.info.height,'wrong media')
 else check(missing===null,'unknown reference')
 await tx.del('missing/'+relink)
 a.id=relink
 }else if(known){
 const existing=await read<Asset>(tx,'asset/'+known)
 check(existing,'missing descriptor')
 return existing
 }
 await publish(tx,a)
 return a
 })
 }catch(e){await removeStage(s,{...a,size:a.info.bytes}).catch(()=>{});throw e}
 if(result.file!==a.file)await removeStage(s,{...a,size:a.info.bytes})
 return result
}
export async function available(s:Session,assetId:string){
 const a=await s.run(tx=>read<Asset>(tx,'asset/'+id.parse(assetId)))
 if(!a)return false
 try{for await(const _ of stream(s,a)){}return true}catch{return false}
}
async function used(tx:Tx){
 const ids=new Set<string>()
 // Treat opaque history as references without interpreting retired document formats.
 for(const prefix of ['projects/','templates/','revision/','journal/','queue/','backup/projects/','backup/templates/','conflict/','resolved/','unsupported/','defer/','quarantine/']){
 for(const row of await tx.scan(prefix)){
 for(const match of row.v.matchAll(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi))ids.add(match[0].toLowerCase())
 }
 }
 return ids
}
export async function discard(s:Session,assetId:string,confirm:boolean){
 const item=await s.run(async tx=>{
 const a=await read<Asset>(tx,'asset/'+id.parse(assetId))
 check(a&&descriptor.safeParse(a.info).success&&confirm&&!(await used(tx)).has(assetId),'protected')
 await tx.put('stage/'+a.file,encode({...a,size:a.info.bytes}))
 await tx.del(`by-file/${a.file}`)
 await tx.del('asset/'+assetId)
 if(await tx.get('digest/'+a.info.digest)===assetId)await tx.del('digest/'+a.info.digest)
 return a
 })
 await removeStage(s,{...item,size:item.info.bytes})
}
export async function cleanup(s:Session,signal?:AbortSignal){
 // Startup only, before accepting imports.
 const items=await s.run(tx=>tx.scan('stage/'))
 for(const row of items){active(signal);await removeStage(s,JSON.parse(row.v))}
}
export async function accounting(s:Session){
 const free=await s.files.available()
 return s.run(async tx=>{
 const totals={originals:0,projects:0,history:0,temporary:0,thumbnail:0,download:0,free,orphans:[] as string[]}
 const refs=await used(tx)
 for(const {k,v} of await tx.scan('')){
 if(k.startsWith('asset/')){
 const asset=JSON.parse(v) as Asset
 totals.originals+=asset.info.bytes
 if(!refs.has(asset.id))totals.orphans.push(asset.id)
 }else if(k.startsWith('stage/'))totals.temporary+=JSON.parse(v).size
 else if(k.startsWith('cache/')){const entry=JSON.parse(v) as Cache;if(isCache(entry))totals[entry.type]+=entry.size}
 else if(/^(history|revision|revhash|commands|snapshot)\//.test(k))totals.history+=bytes(v)
 else totals.projects+=bytes(v)
 }
 for(const row of await tx.scan('backup/'))totals.history+=bytes(row.v)
 return totals
 })
}
type Cache={type:'thumbnail'|'download',size:number,at:number,file:string}
const isCache=(entry:Cache)=>entry.type==='thumbnail'||entry.type==='download'
export async function cache(s:Session,type:Cache['type'],data:Uint8Array){
 check(data.length<=chunkSize,'cache block too large')
 const file=await s.reserve()
 await s.run(tx=>tx.put('stage/'+file,encode({file,size:data.length,count:1})))
 await s.files.write(part(file,0),data)
 await s.run(async tx=>{await tx.put('cache/'+file,encode({file,type,size:data.length,at:Date.now()}));await tx.del('stage/'+file)})
 return file
}
export async function cached(s:Session,file:string){
 await s.run(async tx=>{
 const entry=await read<Cache>(tx,'cache/'+id.parse(file))
 check(entry,'evicted')
 await tx.put('cache/'+file,encode({...entry,at:Date.now()}))
 })
 const data=await s.files.read(part(file,0));s.valid();return data
}
export async function evict(s:Session,limit:number,signal?:AbortSignal){
 const victims=await s.run(async tx=>{
 const entries=(await tx.scan('cache/')).map(r=>JSON.parse(r.v) as Cache).filter(isCache).sort((a,b)=>a.at-b.at)
 let total=entries.reduce((n,e)=>n+e.size,0)
 const list=[]
 for(const e of entries){
 active(signal)
 if(total<=limit)break
 total-=e.size
 await tx.del('cache/'+e.file)
 const item={...e,count:1}
 await tx.put('stage/'+e.file,encode(item))
 list.push(item)
 }
 return list
 })
 for(const item of victims){active(signal);await removeStage(s,item)}
}
