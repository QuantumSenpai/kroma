import {applyCube} from './lut.ts'
import {PhotoRecipe} from '../../contracts/photo.ts'
import {active,check} from '../storage.ts'
import {mapGeometry} from './geometry.ts'
import {dimensions,type Raster} from './decode.ts'
import {type RGB,linear,encoded,clip,luminance,smooth,balance,chroma,illuminate,applyCurves,mix,grade} from './colour.ts'

const lut=Float64Array.from({length:256},(_,i)=>linear(i/255))
const bound=(x:number,max:number)=>Math.min(max,Math.max(0,x))
type Mapping=ReturnType<typeof mapGeometry>
export function sample(src:Raster,map:Pick<Mapping,'samplesX'|'samplesY'|'sourcePoint'>,x:number,y:number){
 const rgb:RGB=[0,0,0]
 if(map.samplesX===1&&map.samplesY===1){
 const p=map.sourcePoint(x+.5,y+.5)
 if(p&&Number.isInteger(p[0])&&Number.isInteger(p[1])){
 const index=4*(p[1]*src.width+p[0])
 for(let c=0;c<3;c++)rgb[c]=lut[src.data[index+c]!]!
 return {rgb,alpha:src.data[index+3]!/255}
 }
 }
 let alpha=0
 for(let j=0;j<map.samplesY;j++)for(let i=0;i<map.samplesX;i++){
 const p=map.sourcePoint(x+(i+.5)/map.samplesX,y+(j+.5)/map.samplesY)
 if(!p)continue
 const [u,v]=p,left=Math.floor(u),top=Math.floor(v),fx=u-left,fy=v-top
 for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){
 const weight=(dx?fx:1-fx)*(dy?fy:1-fy)
 if(!weight)continue
 const index=4*(bound(top+dy,src.height-1)*src.width+bound(left+dx,src.width-1))
 const a=weight*src.data[index+3]!/255
 alpha+=a
 for(let c=0;c<3;c++)rgb[c]=rgb[c]!+a*lut[src.data[index+c]!]!
 }
 }
 if(alpha)for(let c=0;c<3;c++)rgb[c]=rgb[c]!/alpha
 return {rgb,alpha:alpha/(map.samplesX*map.samplesY)}
}
function adjust(rgb:RGB,p:PhotoRecipe){
 if(p.colour)balance(rgb,p.colour)
 if(p.light)illuminate(rgb,p.light)
 if(p.colour)chroma(rgb,p.colour)
 if(p.curves||p.mixer?.length||p.grading||p.lut?.intensity){
 for(let c=0;c<3;c++)rgb[c]=encoded(clip(rgb[c]!))
 if(p.curves)applyCurves(rgb,p.curves)
 if(p.mixer?.length)rgb=mix(rgb,p.mixer)
 if(p.grading)grade(rgb,p.grading)
 if(p.lut?.intensity)applyCube(rgb,p.lut)
 for(let c=0;c<3;c++)rgb[c]=linear(rgb[c]!)
 }
 return rgb
}
function noise(x:number,y:number,seed:number){
 let h=Math.imul(x^seed,0x85ebca6b)^Math.imul(y,0xc2b2ae35)
 h=Math.imul(h^(h>>>16),0x85ebca6b)
 return ((h^(h>>>13))>>>0)/0xffffffff-.5
}
// Two separable running sums over premultiplied samples; vertical reads include the stripe halo.
function localMean(base:Float32Array,width:number,height:number,r:number,start:number,rows:number){
 const stride=width*4,tmp=new Float32Array(base.length),mean=new Float32Array(rows*stride)
 for(let y=0;y<height;y++)for(let c=0;c<4;c++){
 const value=(x:number)=>{const k=(y*width+bound(x,width-1))*4;return c===3?base[k+3]!:base[k+c]!*base[k+3]!}
 let sum=0
 for(let x=-r;x<=r;x++)sum+=value(x)
 for(let x=0;x<width;x++){tmp[y*stride+x*4+c]=sum;sum+=value(x+r+1)-value(x-r)}
 }
 for(let x=0;x<stride;x++){
 const value=(y:number)=>tmp[bound(y,height-1)*stride+x]!
 let sum=0
 for(let y=start-r;y<=start+r;y++)sum+=value(y)
 for(let y=0;y<rows;y++){mean[y*stride+x]=sum;sum+=value(start+y+r+1)-value(start+y-r)}
 }
 return mean
}

export type RenderOptions={nodeSize?:{width:number,height:number},maxEdge?:number,tileRows?:number,signal?:AbortSignal,before?:boolean,yieldControl?:()=>Promise<void>}
export async function renderPhoto(src:Raster,input:PhotoRecipe,opts:RenderOptions={},prior:PhotoRecipe[]=[]):Promise<Raster>{
 active(opts.signal)
 const p=PhotoRecipe.parse(opts.before?{version:1}:input),map=mapGeometry(src,p.geometry,opts.maxEdge)
 check(prior.length<=64,'too many adjustments')
 const stack=opts.before?[]:prior.map(recipe=>PhotoRecipe.parse(recipe))
 const d=p.detail??{}
 const rows=opts.tileRows??32
 check(Number.isInteger(rows)&&rows>=1&&rows<=128,'invalid stripe size')
 const radius=(v:number)=>Math.max(1,Math.round(v*map.scale))
 const denoise=d.denoise??0
 const bands=[
 {r:radius(d.radius??1),amount:d.sharpen??0,limit:.045},
 {r:radius(3),amount:d.texture??0,limit:.025},
 {r:radius(12),amount:d.clarity??0,limit:.065},
 {r:radius(d.blur??0),amount:d.blur?1:0,limit:0}
 ].filter(b=>b.amount!==0)
 // An axis-aligned scene layer only reads these texels. Neighbourhood filters need the full grid.
 const node=opts.nodeSize
 const sparse=node&&!bands.length&&!denoise&&node.width<=map.width&&node.height<=map.height&&(node.width<map.width||node.height<map.height)
 const {width,height}=sparse?node:map
 if(sparse) dimensions(width,height)
 const column=(x:number)=>sparse?Math.floor((x+.5)*map.width/width):x
 const row=(y:number)=>sparse?Math.floor((y+.5)*map.height/height):y
 const halo=Math.max(denoise?1:0,...bands.map(b=>b.r))
 const bytes=src.data.byteLength+4*width*height+width*16*(2*(rows+2*halo)+3*rows)
 check(bytes<=192*1024**2,'render memory budget')
 const out=new Uint8Array(width*height*4)
 const neutral=!stack.length&&!p.light&&!p.colour&&!p.curves&&!p.mixer&&!p.grading&&!p.detail&&!p.lut?.intensity
 const idle=opts.yieldControl??(()=>new Promise<void>(resolve=>setTimeout(resolve,0)))
 let last=Date.now()
 for(let y0=0;y0<height;y0+=rows){
 if(Date.now()-last>=12){await idle();last=Date.now()}
 active(opts.signal)
 const n=Math.min(rows,height-y0),top=Math.max(0,y0-halo),bottom=Math.min(height,y0+n+halo)
 if(!sparse&&neutral&&!p.geometry&&src.orientation===1&&width===src.width&&height===src.height){
 out.set(src.data.subarray(y0*width*4,(y0+n)*width*4),y0*width*4);continue
 }
 const base=new Float32Array((bottom-top)*width*4)
 for(let y=top;y<bottom;y++)for(let x=0;x<width;x++){
 const {rgb,alpha}=sample(src,map,column(x),row(y)),i=((y-top)*width+x)*4
 let pixel=rgb
 for(const earlier of stack)pixel=adjust(pixel,earlier)
 base.set(adjust(pixel,p),i);base[i+3]=alpha
 }
 const start=y0-top
 const result=base.slice(start*width*4,(start+n)*width*4)
 if(denoise>0){
  // Deterministic 3x3 edge-preserving bilateral denoise in linear light before sharpening.
  const sigma=0.04+denoise*0.14
  const inv2Sigma2=0.5/(sigma*sigma)
  const bh=bottom-top
  for(let ry=0;ry<n;ry++){
   const y=start+ry
   for(let x=0;x<width;x++){
    const ci=(y*width+x)*4
    const ca=base[ci+3]!
    if(ca<=0)continue
    const cr=base[ci]!,cg=base[ci+1]!,cb=base[ci+2]!
    const cy=luminance([cr,cg,cb])
    let sr=0,sg=0,sb=0,sw=0
    for(let dy=-1;dy<=1;dy++){
     const ny=bound(y+dy,bh-1)
     for(let dx=-1;dx<=1;dx++){
      const nx=bound(x+dx,width-1)
      const ni=(ny*width+nx)*4
      const na=base[ni+3]!
      if(na<=0)continue
      const nr=base[ni]!,ng=base[ni+1]!,nb=base[ni+2]!
      const nyL=luminance([nr,ng,nb])
      const diff=nyL-cy
      const w=na*Math.exp(-(diff*diff)*inv2Sigma2)*(dx===0&&dy===0?1.5:1)
      sr+=nr*w;sg+=ng*w;sb+=nb*w;sw+=w
     }
    }
    if(sw>0){
     const ri=(ry*width+x)*4
     result[ri]=cr+(sr/sw-cr)*denoise
     result[ri+1]=cg+(sg/sw-cg)*denoise
     result[ri+2]=cb+(sb/sw-cb)*denoise
    }
   }
  }
 }
 for(const band of bands){
 const mean=localMean(base,width,bottom-top,band.r,start,n)
 for(let i=0;i<result.length;i+=4){
 const weight=mean[i+3]!
 if(weight<=0)continue
 const j=start*width*4+i
 const diff:RGB=[0,0,0]
 for(let c=0;c<3;c++)diff[c]=base[j+c]!-mean[i+c]!/weight
 const delta=band.amount*Math.min(band.limit,Math.max(-band.limit,luminance(diff)))
 for(let c=0;c<3;c++)result[i+c]=band.limit?result[i+c]!+delta:result[i+c]!-diff[c]!
 }
 }
 for(let y=0;y<n;y++)for(let x=0;x<width;x++){
 const i=(y*width+x)*4,j=((y0+y)*width+x)*4
 const distance=d.vignette?Math.hypot((column(x)+.5)/map.width*2-1,(row(y+y0)+.5)/map.height*2-1)/Math.SQRT2:0
 const gain=2**(-(d.vignette??0)*2*smooth(distance**(2.5-2*(d.falloff??.5))))
 const grain=d.grain?noise(Math.floor(column(x)/map.scale),Math.floor(row(y+y0)/map.scale),d.seed??0)*d.grain*.08:0
 for(let c=0;c<3;c++)out[j+c]=Math.round(255*clip(encoded(clip(result[i+c]!*gain))+grain))
 out[j+3]=Math.round(255*clip(result[i+3]!))
 }
 }
 return {width,height,orientation:1,data:out,space:'srgb'}
}
