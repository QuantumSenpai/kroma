import {z} from 'zod'
import {id,ProjectDocument} from '../contracts/media.ts'
import {check,encode,read,type Tx} from './storage.ts'
import {key,pad,save,supported,integrity,type Project,type Session,type Head,type Workspace} from './workspace.ts'
export type State=Head & {document:Project}
type Summary=Pick<State,'id'|'modified'|'revision'|'deleted'> & {name:string,kind:string,archived:boolean,favourite:boolean}
type History={past:number[],future:number[],group?:string,at?:number}
const head=(uuid:string)=>key('projects',uuid)
const rev=(uuid:string,n:number)=>'revision/'+id.parse(uuid)+'/'+pad(n)
export const Command=z.strictObject({version:z.literal(1),type:z.enum(['adjustment.exposure','layer.opacity']),targetId:id,before:z.number(),after:z.number()})
export type Command=z.infer<typeof Command>
export function replay(base:Project,commands:Command[]){
 const doc=ProjectDocument.parse(base)
 for(const input of commands){
 const c=Command.parse(input)
 const layer=doc.layers.find(l=>l.id===c.targetId)
 check(layer,'missing layer')
 if(c.type==='layer.opacity'){
 check(layer.opacity===c.before&&c.after>=0&&c.after<=1,'invalid opacity')
 layer.opacity=c.after
 }else{
 let edit=layer.edits.find(e=>!e.mask)
 if(!edit){edit={schemaVersion:1,kind:'adjust',settings:{schemaVersion:1,exposure:0,contrast:0,saturation:0}};layer.edits.push(edit)}
 check(edit.settings.exposure===c.before&&Math.abs(c.after)<=5,'invalid exposure')
 edit.settings.exposure=c.after
 }
 }
 return ProjectDocument.parse(doc)
}
export function newState(uuid:string,input:unknown):State{
 const document=ProjectDocument.parse(input)
 const now=Date.now()
 return {id:id.parse(uuid),kind:'projects',document,revision:1,server:0,created:now,modified:now,deleted:false}
}
export async function current(tx:Tx,uuid:string){
 const h=await read<State>(tx,head(uuid))
 if(!h)check(!await tx.get(`unsupported/${head(uuid)}`),'unsupported_document')
 check(h&&h.id===uuid&&h.kind==='projects'&&Number.isSafeInteger(h.revision)&&h.revision>0,'missing or corrupt')
 check(await supported(tx,'projects',h.document),'unsupported_document')
 const hash=await tx.get('hash/'+uuid)
 check(!hash||hash===integrity(h.document),'corrupt')
 return h
}
export class Projects{
 s:Session
 limit:number
 constructor(s:Session,limit=100){this.s=s;this.limit=z.int().min(1).max(10000).parse(limit)}
 create(name:string,kind:NonNullable<Project['kind']>='design',options:Partial<Project>={},uuid=this.s.uuid()){
 const canvas=options.canvas??{width:1080,height:1080,colour:'srgb'}
 const h=newState(uuid,{schemaVersion:1,layers:[],canvas,export:{schemaVersion:1,width:canvas.width,height:canvas.height,format:'png',range:'SDR',metadata:'strip'},...options,name,kind})
 return this.s.run(async(tx,w)=>{
 check(!await tx.get(head(uuid))&&!await tx.get('tomb/'+head(uuid)),'duplicate')
 await save(tx,w,h,this.s.uuid)
 return h
 })
 }
 async open(uuid:string){
 const h=await this.s.run(tx=>current(tx,uuid))
 return {...h,workspaceId:this.s.id,aspect:h.document.canvas?h.document.canvas.width/h.document.canvas.height:1}
 }
 async duplicate(uuid:string){
 const {document}=await this.open(uuid)
 return this.create((document.name.slice(0,114)+' copy'),document.kind,{...document,archived:false})
 }
 list(options:{search?:string,kind?:Project['kind'],archived?:boolean,deleted?:boolean,favourite?:boolean,sort?:'name'|'recent',offset?:number,limit?:number}={}){
 return this.s.run(async tx=>{
 const start=z.int().nonnegative().parse(options.offset??0)
 const limit=z.int().positive().max(200).parse(options.limit??30)
 if(!options.search&&!options.kind&&!options.deleted&&options.archived===undefined&&options.favourite===undefined&&options.sort!=='name'){
 return (await tx.scan('recent/','',start+limit)).slice(start).map(r=>JSON.parse(r.v) as Summary)
 }
 const rows=(await tx.scan('index/')).map(r=>JSON.parse(r.v) as Summary)
 return rows.filter(r=>r.deleted===(options.deleted??false)&&(!options.kind||options.kind===r.kind)&&(options.archived===undefined||options.archived===r.archived)&&(options.favourite===undefined||options.favourite===r.favourite)&&r.name.toLowerCase().includes(options.search?.toLowerCase()??'')).sort((a,b)=>(options.sort==='name'?a.name.localeCompare(b.name):b.modified-a.modified)||a.id.localeCompare(b.id)).slice(start,start+limit)
 })
 }
 revisions(uuid:string,after=0,limit=20){
 return this.s.run(async tx=>(await tx.scan('revision/'+id.parse(uuid)+'/',rev(uuid,after),Math.min(limit,100))).map(r=>JSON.parse(r.v) as State))
 }
 async commit(tx:Tx,w:Workspace,uuid:string,expected:number,change:(h:State)=>void,group?:string,move?:'past'|'future'){
 const h=await current(tx,uuid)
 check(h.revision===expected,'stale')
 check(!await tx.get('journal/'+uuid),'flush draft first')
 const hk='history/'+uuid
 const history=await read<History>(tx,hk)??{past:[],future:[]}
 if(move){
 const target=history[move].pop()
 check(target,'history end')
 const old=await read<State>(tx,rev(uuid,target))
 check(old,'missing revision')
 history[move==='past'?'future':'past'].push(expected)
 h.document=old.document;h.deleted=old.deleted
 }else{
 change(h)
 if(!group||history.group!==group||Date.now()-(history.at??0)>500)history.past.push(expected)
 history.past=history.past.slice(-this.limit)
 history.future=[]
 }
 history.group=group;history.at=Date.now()
 h.document=ProjectDocument.parse(h.document)
 h.revision++;h.modified=Date.now()
 await tx.put(hk,encode(history))
 await save(tx,w,h,this.s.uuid)
 return h
 }
 update(uuid:string,expected:number,patch:Partial<Project>,deleted?:boolean){
 return this.s.run((tx,w)=>this.commit(tx,w,uuid,expected,h=>{
 check(!h.deleted||deleted===false,'deleted')
 h.document=ProjectDocument.parse({...h.document,...patch})
 if(deleted!==undefined)h.deleted=deleted
 }))
 }
 edit(uuid:string,expected:number,commands:Command[],group?:string){
 return this.s.run(async(tx,w)=>{
 const h=await this.commit(tx,w,uuid,expected,state=>{check(!state.deleted,'deleted');state.document=replay(state.document,commands)},group)
 await tx.put('commands/'+uuid+'/'+pad(h.revision),encode(commands))
 return h
 })
 }
 step(uuid:string,expected:number,direction:'undo'|'redo'){
 return this.s.run((tx,w)=>this.commit(tx,w,uuid,expected,()=>{},undefined,direction==='undo'?'past':'future'))
 }
 snapshot(uuid:string,name:string){
 return this.s.run(async tx=>{
 const h=await current(tx,uuid)
 await tx.put('snapshot/'+uuid+'/'+this.s.uuid(),encode({name:z.string().min(1).max(120).parse(name),revision:h.revision}))
 return h.revision
 })
 }
 snapshots(uuid:string){return this.s.run(async tx=>(await tx.scan('snapshot/'+id.parse(uuid)+'/')).map(r=>JSON.parse(r.v) as {name:string,revision:number}))}
 restore(uuid:string,expected:number,revision:number){
 return this.s.run(async(tx,w)=>{
 const old=await read<State>(tx,rev(uuid,revision))
 check(old,'missing revision')
 return this.commit(tx,w,uuid,expected,h=>{h.document=old.document;h.deleted=false})
 })
 }
 purge(uuid:string,confirm:boolean){
 return this.s.run(async (tx,w)=>{
 const h=await current(tx,uuid)
 check(confirm&&h.deleted&&!await tx.get('journal/'+uuid)&&!await tx.get('conflict/'+head(uuid)),'protected')
 check(!await tx.get('pending/'+head(uuid))&&!(w.started&&await tx.get('dirty/'+head(uuid))),'pending')
 for(const p of ['revision','commands','snapshot'])for(const r of await tx.scan(p+'/'+uuid+'/'))await tx.del(r.k)
 for(const k of ['hash/'+uuid,'dirty/'+head(uuid),head(uuid),'backup/'+head(uuid),'index/'+uuid,'history/'+uuid])await tx.del(k)
 })
 }
}
