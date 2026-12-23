import {stat,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {fixture,layer,png,source} from './fixture.ts'
import {pack,unpack} from '../packages/offline/archive.ts'
import {importMedia} from '../packages/offline/media.ts'
import {Autosave} from '../packages/offline/autosave.ts'
import {check} from '../packages/offline/storage.ts'
import {Sync,http} from '../packages/offline/sync.ts'
import {local,signup} from '../packages/test-utils/local.ts'
import {createApp} from '../apps/api/app.ts'
async function time(name:string,count:number,work:(i:number)=>Promise<unknown>){
 const times=[]
 for(let i=0;i<count;i++){
 const start=performance.now()
 await work(i)
 times.push(performance.now()-start)
 }
 times.sort((a,b)=>a-b)
 console.log(JSON.stringify({name,count,p50:times[Math.ceil(count*.5)-1],p95:times[Math.ceil(count*.95)-1]}))
}
async function offline(){
 const f=await fixture()
 try{
 const l=layer()
 const h=await f.p.create('bench','design',{layers:[l]})
 await time('create through 100',99,i=>f.p.create('project '+i))
 await time('first page 100',30,()=>f.p.list())
 await time('create through 1000',900,i=>f.p.create('more '+i))
 await time('first page 1000',30,()=>f.p.list())
 await time('open',50,()=>f.p.open(h.id))
 await time('10 commands per commit',1000,i=>f.p.edit(h.id,i+1,Array.from({length:10},(_,j)=>({version:1,type:'adjustment.exposure',targetId:l.id,before:j%2,after:1-j%2})),'slider'))
 await time('restore revision',20,i=>f.p.restore(h.id,i+1001,1))
 const a=new Autosave(f.p)
 await time('journal and recovery',20,async i=>{
 await a.stage(h.id,i+1021,h.document);a.cancelTimer(h.id);await a.recover(h.id)
 })
 const image=png(2048)
 const size=image.length
 const importFile=()=>importMedia(f.s,source(image))
 const start=performance.now()
 const asset=await importFile()
 console.log(JSON.stringify({size,firstImportMs:performance.now()-start}))
 await time('repeat stream and dedup',5,importFile)
 const photo=await f.p.create('photo','photo',{layers:[layer(asset.id)]})
 await time('duplicate',20,()=>f.p.duplicate(photo.id))
 await time('embedded backup round trip',5,async()=>{
 const dest=await fixture()
 try{await unpack(dest.s,pack(f.s,photo.id,true))}finally{await dest.close()}
 })
 let database=0,managed=0
 for(const file of await readdir(f.root)){
 const n=(await stat(join(f.root,file))).size
 if(file.startsWith('data.sqlite'))database+=n
 else managed+=n
 }
 console.log(JSON.stringify({database,managed,peakRSSKiB:process.resourceUsage().maxRSS}))
 }finally{await f.close()}
}
async function queue(){
 const live=process.argv.includes('--sync')
 const account=live?await signup():undefined
 const f=await fixture(account?.user??crypto.randomUUID())
 try{
 await time('enqueue and create',1000,i=>f.p.create('job '+i))
 check((await f.s.run(tx=>tx.scan('queue/'))).length===1000,'wrong count')
 if(account){
 const {app,close}=createApp(local(),500,()=>{})
 try{
 const sync=new Sync(f.s,account.user,http('http://localhost',account.user,async()=>account.token,async(url,init)=>app.request(String(url),init)))
 const start=performance.now()
 await sync.run()
 const elapsed=performance.now()-start
 check((await sync.status()).state==='synced','incomplete')
 console.log(JSON.stringify({mutations:1000,elapsed,perSecond:1000000/elapsed,peakRSSKiB:process.resourceUsage().maxRSS}))
 }finally{await close()}
 }
 }finally{await f.close()}
}
if(!process.argv.includes('--sync'))await offline()
await queue()
