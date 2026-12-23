import type {z} from 'zod'
import type {light} from '../../contracts/photo.ts'
export type RGB=[number,number,number]
export const clip=(x:number)=>Math.min(1,Math.max(0,x))
export const linear=(x:number)=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4
export const encoded=(x:number)=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055
export const luminance=([r,g,b]:RGB)=>.2126*r+.7152*g+.0722*b
export const smooth=(x:number)=>{const t=clip(x);return t*t*(3-2*t)}
export function illuminate(rgb:RGB,l:z.infer<typeof light>){
 const y=luminance(rgb),v=clip(y)
 const stops=(l.exposure??0)+(l.shadows??0)*(1-smooth(v/.42))+(l.highlights??0)*smooth((v-.35)/.65)+(l.blacks??0)*(1-smooth(v/.12))+(l.whites??0)*smooth((v-.72)/.28)
 const lit=y*2**stops
 const target=.18*(lit/.18)**(2**(l.contrast??0))+(l.brightness??0)*.18
 for(let c=0;c<3;c++)rgb[c]=y>1e-12?rgb[c]!*Math.max(0,target)/y:Math.max(0,target)
}
import type {colour} from '../../contracts/photo.ts'
export function balance(rgb:RGB,c:z.infer<typeof colour>){
 const temp=c.temperature??0,tint=c.tint??0
 const gains:RGB=[2**(temp*.6+tint*.15),2**(-tint*.3),2**(-temp*.6+tint*.15)]
 const norm=luminance(gains)
 for(let i=0;i<3;i++)rgb[i]=rgb[i]!*gains[i]!/norm
}
export function chroma(rgb:RGB,c:z.infer<typeof colour>){
 const y=luminance(rgb),max=Math.max(...rgb)
 const saturation=max>0?(max-Math.min(...rgb))/max:0
 const gain=c.monochrome?0:(1+(c.saturation??0))*(1+(c.vibrance??0)*(1-saturation)**2)
 for(let i=0;i<3;i++)rgb[i]=clip(y+(rgb[i]!-y)*gain)
}
import type {curves,mixer} from '../../contracts/photo.ts'
type Knots=[number,number][]
export function curve(x:number,knots?:Knots){
 if(!knots)return x
 for(let i=1;i<knots.length;i++){
 const [x1,y1]=knots[i]!,[x0,y0]=knots[i-1]!
 if(x<=x1)return y0+(y1-y0)*(x-x0)/(x1-x0)
 }
 return knots.at(-1)![1]
}
const wrap=(h:number)=>((h%360)+360)%360
export function fromHsl(h:number,s:number,l:number):RGB{
 const a=s*Math.min(l,1-l)
 const component=(n:number)=>{const k=(n+wrap(h)/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1))}
 return [component(0),component(8),component(4)]
}
export function mix(rgb:RGB,bands:z.infer<typeof mixer>){
 const [r,g,b]=rgb,hi=Math.max(...rgb),lo=Math.min(...rgb),d=hi-lo
 if(d<1e-10)return rgb
 const l=(hi+lo)/2,s=d/(1-Math.abs(2*l-1))
 const h=wrap(60*(hi===r?(g-b)/d:hi===g?(b-r)/d+2:(r-g)/d+4))
 let dh=0,ds=0,dl=0
 for(const band of bands){
 const dist=Math.abs(wrap(h-band.centre+180)-180),weight=1-smooth(dist/band.width)
 dh+=band.hue*weight;ds+=band.saturation*weight;dl+=band.luminance*weight
 }
 return fromHsl(h+dh,clip(s*(1+ds)),clip(l+dl*Math.min(l,1-l)))
}
export function applyCurves(rgb:RGB,c:z.infer<typeof curves>){
 const channels=[c.red,c.green,c.blue]
 for(let i=0;i<3;i++)rgb[i]=curve(curve(rgb[i]!,c.master),channels[i])
}
import type {grading} from '../../contracts/photo.ts'
export function grade(rgb:RGB,g:z.infer<typeof grading>){
 const y=clip(luminance(rgb)-(g.balance??0)*.2),overlap=.15+.35*(g.blending??.5)
 const low=1-smooth((y-(.25-overlap/2))/overlap),high=smooth((y-(.75-overlap/2))/overlap)
 for(const [wheel,weight] of [[g.shadows,low],[g.midtones,1-low-high],[g.highlights,high]] as const){
 if(!wheel||weight<=0)continue
 const tint=fromHsl(wheel.hue,1,.5),neutral=luminance(tint)
 for(let i=0;i<3;i++)rgb[i]=rgb[i]!+weight*((tint[i]!-neutral)*wheel.saturation*.3+wheel.luminance*.2)
 }
 for(let i=0;i<3;i++)rgb[i]=clip(rgb[i]!)
}
