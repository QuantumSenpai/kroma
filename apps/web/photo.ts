import type {PhotoRequest} from './photo-worker.ts'
import type {Raster} from '../../packages/offline/photo/decode.ts'
export async function processPhoto(request:PhotoRequest,signal?:AbortSignal):Promise<Raster>{
 signal?.throwIfAborted()
 const worker=new Worker(new URL('./photo-worker.ts',import.meta.url),{type:'module'})
 let abort:()=>void=()=>{}
 try{
 return await new Promise<Raster>((resolve,reject)=>{
 abort=()=>reject(signal?.reason??Error('cancelled'))
 signal?.addEventListener('abort',abort,{once:true})
 worker.onerror=e=>reject(Error(e.message||'worker error'))
 worker.onmessage=e=>e.data.error?reject(Error(e.data.error)):resolve(e.data.raster)
 worker.postMessage(request)
 })
 }finally{signal?.removeEventListener('abort',abort);worker.terminate()}
}
