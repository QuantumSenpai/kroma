import {expect,it} from 'vitest'
import {local,signup} from '../packages/test-utils/local.ts'
import {fixture,layer,png,source} from './fixture.ts'
import {createApp} from '../apps/api/app.ts'
import {Sync,http} from '../packages/offline/sync.ts'
import {Projects} from '../packages/offline/projects.ts'
import {importMedia} from '../packages/offline/media.ts'
import {library} from '../packages/offline/workspace.ts'
it('connects independent devices, replays a committed request, forks competing edits and preserves deletion conflicts',async({onTestFinished})=>{
 const {app,close}=createApp(local(),500,()=>{})
 onTestFinished(close)
 const account=await signup()
 const a=await fixture(account.user),b=await fixture(account.user)
 onTestFinished(a.close);onTestFinished(b.close)
 let drop=true,refreshes=0
 const paths:string[]=[]
 const transport=http('http://127.0.0.1',account.user,async refresh=>{
 if(refresh)refreshes++
 return refreshes?account.token:'expired'
 },async(url,init)=>{
 const path=new URL(String(url)).pathname
 paths.push(path)
 const res=await app.request(String(url),init)
 if(drop&&path.endsWith('/push')&&res.ok){drop=false;throw Error('lost response')}
 return res
 })
 const asset=await importMedia(a.s,source(png()))
 const project=await a.p.create('original','photo',{layers:[layer(asset.id)]})
 const first=new Sync(a.s,account.user,transport)
 await expect(first.run()).rejects.toThrow('lost response')
 const s=await a.restart()
 const left=new Sync(s,account.user,transport),right=new Sync(b.s,account.user,transport)
 const p=new Projects(s)
 await left.retry();await left.run()
 expect(refreshes).toBe(1)
 expect(paths.some(path=>path.includes('upload-url'))).toBe(false)
 await right.run()
 const h=await b.p.open(project.id)
 expect(h.server).toBe(1)
 expect(h.document).toEqual(project.document)
 await p.update(h.id,1,{name:'left'})
 await b.p.update(h.id,1,{name:'right'})
 await left.run();await right.run()
 expect((await right.status()).state).toBe('conflict')
 const fork=await right.resolve('projects',h.id,'both')
 if(!fork)throw Error('fork missing')
 await right.run();await left.run()
 expect((await p.open(fork)).document.name).toBe('right')
 expect((await b.p.open(h.id)).document.name).toBe('left')
 const remote=await b.p.open(h.id)
 await b.p.update(h.id,remote.revision,{name:'kept'})
 await p.update(h.id,(await p.open(h.id)).revision,{},true)
 await left.run();await right.run()
 expect((await right.status()).conflicts[0]?.deleted).toBe(true)
 const kept=await right.resolve('projects',h.id,'local')
 expect((await b.p.open(kept??'')).document.name).toBe('kept')
 await right.run()
 const preset={schemaVersion:1,name:'one',edits:[],intensity:1}
 const template={schemaVersion:1,name:'one',layers:[],width:1,height:1}
 for(const [kind,doc] of [['presets',preset],['templates',template]] as const){
 const id=crypto.randomUUID()
 await library(s,kind,id,doc)
 await library(b.s,kind,id,{...doc,name:'two'})
 await left.run();await right.run()
 expect((await right.status()).state).toBe('conflict')
 await right.resolve(kind,id,'remote')
 }
 expect((await right.status()).state).toBe('synced')
},30000)
