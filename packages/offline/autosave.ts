import {ProjectDocument} from '../contracts/media.ts'
import {encode,read,check} from './storage.ts'
import {key,integrity,type Project} from './workspace.ts'
import {type Projects,current,type State} from './projects.ts'
export class Autosave{
 projects:Projects
 delay:number
 private timers=new Map<string,ReturnType<typeof setTimeout>>()
 errors=new Map<string,unknown>()
 constructor(projects:Projects,delay=350){this.projects=projects;this.delay=delay}
 dirty(id:string){return this.projects.s.run(async tx=>!!await tx.get('journal/'+id))}
 async stage(id:string,expected:number,document:Project,immediate=false){
 const value=ProjectDocument.parse(document)
 await this.projects.s.run(async tx=>{
 const h=await current(tx,id)
 check(h.revision===expected&&!h.deleted,'stale')
 const previous=await read<{expected:number}>(tx,'journal/'+id)
 check(!previous||previous.expected===expected,'unrecovered draft')
 await tx.put('journal/'+id,encode({expected,document:value}))
 })
 this.cancelTimer(id)
 if(immediate)return this.flush(id)
 this.timers.set(id,setTimeout(()=>{void this.flush(id).catch(e=>this.errors.set(id,e))},this.delay))
 }
 cancelTimer(id:string){clearTimeout(this.timers.get(id));this.timers.delete(id)}
 async flush(id:string){
 this.cancelTimer(id)
 const h=await this.projects.s.run(async(tx,w)=>{
 const draft=await read<{expected:number,document:Project}>(tx,'journal/'+id)
 if(!draft)return current(tx,id)
 await tx.del('journal/'+id)
 const result=await this.projects.commit(tx,w,id,draft.expected,state=>{state.document=ProjectDocument.parse(draft.document)})
 return result
 })
 this.errors.delete(id)
 return h
 }
 async recover(id:string){
 const k=key('projects',id)
 await this.projects.s.run(async tx=>{
 try{await current(tx,id)}catch(error){
 if(error instanceof Error&&error.message==='unsupported_document')throw error
 const bad=await tx.get(k)
 check(bad,'missing')
 const info=await read<{revision:number}>(tx,'index/'+id)
 const last=info&&await read<State>(tx,'revision/'+id+'/'+String(info.revision).padStart(16,'0'))
 const backup=last??await read<State>(tx,'backup/'+k)
 check(backup?.id===id,'unrecoverable')
 ProjectDocument.parse(backup.document)
 await tx.put('quarantine/'+id+'/'+this.projects.s.uuid(),bad)
 const hash=await tx.get('hash/'+id)
 check(!hash||hash===integrity(backup.document),'unrecoverable')
 const ack=await tx.get('ack/'+k)
 await tx.put(k,encode({...backup,server:ack?Number(ack):backup.server}))
 }
 })
 return this.flush(id)
 }
}
