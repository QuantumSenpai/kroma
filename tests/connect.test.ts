import {createServer} from 'node:http'
import {once} from 'node:events'
import {expect,it} from 'vitest'
import {local,signup} from '../packages/test-utils/local.ts'
import {fixture,layer,png,source} from './fixture.ts'
import {createApp} from '../apps/api/app.ts'
import {Sync,http} from '../packages/offline/sync.ts'
import {Projects} from '../packages/offline/projects.ts'
import {importMedia,stream} from '../packages/offline/media.ts'
import {library} from '../packages/offline/workspace.ts'
it('connects independent devices, replays a committed request, forks competing edits and preserves deletion conflicts',async({onTestFinished})=>{
 const {app,close}=createApp(local(),500,()=>{})
 onTestFinished(close)
 const account=await signup()
 const a=await fixture(account.user),b=await fixture(account.user)
 onTestFinished(a.close);onTestFinished(b.close)
 let drop=true,refreshes=0
 const paths:string[]=[]
 const server=createServer(async(req,res)=>{
 try {
 const path=req.url??'/'
 paths.push(path)
 const chunks=await Array.fromAsync(req)
 const response=await app.request(path,{
 method:req.method??'GET',
 headers:{Authorization:req.headers.authorization??'','Content-Type':'application/json'},
 ...(chunks.length?{body:Buffer.concat(chunks).toString('utf8')}:{})
 })
 if(drop && path.endsWith('/push') && response.ok){
 drop=false
 req.socket.destroy()
 return
 }
 res.writeHead(response.status,{'Content-Type':'application/json'})
 res.end(await response.text())
 }catch{res.destroy()}
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 onTestFinished(()=>new Promise<void>((resolve,reject)=>{
 server.close(e=>e?reject(e):resolve())
 server.closeAllConnections()
 }))
 const address=server.address()
 if(!address||typeof address==='string')throw Error('missing loopback port')
 const transport=http('http://127.0.0.1:'+address.port,account.user,async refresh=>{
 if(refresh)refreshes++
 return refreshes?account.token:'expired'
 })
 const asset=await importMedia(a.s,source(png()))
 const media=layer(asset.id)
 const project=await a.p.create('original','photo',{layers:[{...media,content:{kind:'media',assetId:asset.id,photo:{version:1,light:{exposure:.5}}}}]})
 const first=new Sync(a.s,account.user,transport)
 await expect(first.run()).rejects.toThrow('fetch failed')
 expect(drop).toBe(false)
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
 await p.restore(h.id,(await p.open(h.id)).revision,1)
 await left.run()
 expect((await left.status()).conflicts[0]?.deleted).toBe(true)
 const restored=await left.resolve('projects',h.id,'both')
 expect((await p.open(restored??'')).document.name).toBe('original')
 await left.run()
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
 expect(paths.filter(path=>/upload-url|download-url|complete/.test(path))).toEqual([])
 const chunks=await Array.fromAsync(stream(s,asset))
 expect(Buffer.concat(chunks)).toEqual(png())
 const device=await b.s.run(async(_,w)=>w.device)
 const revoked=await app.request('/v1/devices/'+device,{method:'DELETE',headers:{Authorization:'Bearer '+account.token,'Content-Type':'application/json'},body:JSON.stringify({baseRevision:1})})
 expect(revoked.ok).toBe(true)
 const pending=await b.p.create('revoked offline edit')
 await expect(right.run()).rejects.toThrow()
 expect((await right.status()).jobs.map(j=>j.id)).toContain(pending.id)
 expect((await b.p.open(pending.id)).document.name).toBe('revoked offline edit')
},30000)
