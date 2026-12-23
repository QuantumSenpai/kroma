import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {dimensions} from '../packages/offline/photo/decode.ts'
import {renderPhoto} from '../packages/offline/photo/render.ts'
import {chart} from './photo-fixture.ts'
const sizes=[[1920,1080],[3840,2160],[4000,3000],[6000,4000],[8000,6000]] as const
const index=process.argv[2]
if(index===undefined){
 for(const i of sizes.keys()){
 const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),String(i)],{stdio:'inherit'})
 if(child.status!==0)throw Error('benchmark child failed')
 }
}else{
 const [w,h]=sizes[Number(index)]!
 try{dimensions(w,h)}catch{
 console.log(JSON.stringify({w,h,skipped:'pixel budget; no raster allocation'}));process.exit(0)
 }
 const src=chart(w,h,(x,y)=>[x%256,y%256,(x+y)%256,255])
 const times:number[]=[]
 for(let i=0;i<6;i++){
 const start=performance.now()
 const out=await renderPhoto(src,{version:1,light:{exposure:.4},detail:{sharpen:.3,radius:2}})
 if(out.width!==w||out.height!==h)throw Error('incorrect output')
 times.push(performance.now()-start)
 }
 const cold=times.shift();times.sort((a,b)=>a-b)
 console.log(JSON.stringify({backend:'Node CPU',w,h,cold,warm:times.length,p50:times[2],p95:times[4],peakRSSKiB:process.resourceUsage().maxRSS}))
}
