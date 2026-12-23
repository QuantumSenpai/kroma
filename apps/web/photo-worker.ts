import {decodePhoto} from '../../packages/offline/photo/decode.ts'
import {renderPhoto} from '../../packages/offline/photo/render.ts'
import type {PhotoRecipe} from '../../packages/contracts/photo.ts'
export type PhotoRequest={bytes:Uint8Array,recipe:PhotoRecipe,maxEdge?:number,before?:boolean}
// One job per worker. Its owner can terminate the worker during synchronous decoding.
self.onmessage=async({data}:{data:PhotoRequest})=>{
 try{
 const raster=await renderPhoto(decodePhoto(data.bytes),data.recipe,{maxEdge:data.maxEdge,before:data.before})
 self.postMessage({raster},{transfer:[raster.data.buffer]})
 }catch(e){self.postMessage({error:e instanceof Error?e.message:'render failed'})}
}
