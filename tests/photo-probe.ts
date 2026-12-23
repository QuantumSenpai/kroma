import {decodePhoto} from '../packages/offline/photo/decode.ts'
import {renderPhoto} from '../packages/offline/photo/render.ts'
import type {PhotoRecipe} from '../packages/contracts/photo.ts'
import {check} from '../packages/offline/storage.ts'
export const referenceGrade:PhotoRecipe={version:1,geometry:{rotation:7,flipX:true},light:{exposure:.35,contrast:.1,shadows:.12,highlights:-.22},colour:{temperature:.12,tint:-.04,vibrance:.2},curves:{master:[[0,0],[.3,.32],[1,1]]},mixer:[{centre:12,width:45,hue:-4,saturation:.1,luminance:.04}],grading:{shadows:{hue:220,saturation:.12,luminance:0}},detail:{sharpen:.3,radius:2,clarity:.1,texture:.2,grain:.05,seed:5824,vignette:.2}}
export async function photoProbe(bytes:number[],expected?:number[]){
 const start=performance.now()
 const result=await renderPhoto(decodePhoto(Uint8Array.from(bytes)),referenceGrade,{tileRows:7,maxEdge:64})
 const ms=performance.now()-start
 if(!expected)return {pixels:[...result.data],ms}
 check(expected.length===result.data.length,'platform dimensions')
 const errors=expected.map((sample,i)=>Math.abs(sample-result.data[i]!)).sort((a,b)=>a-b)
 const max=errors.at(-1)!,p95=errors[Math.ceil(.95*errors.length)-1]!
 check(max<=1&&p95<=1,'platform pixel tolerance')
 return {max,p95,ms,samples:errors.length}
}
