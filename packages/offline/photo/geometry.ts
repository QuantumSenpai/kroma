import {geometry,type Geometry} from '../../contracts/photo.ts'
import {dimensions,type Raster} from './decode.ts'
import {check} from '../storage.ts'

// All calculations use continuous pixel-edge coordinates; texel centres are n + 0.5.
export function mapGeometry(source:Raster,input:Geometry={},maxEdge=8192){
 const g=geometry.parse(input)
 dimensions(source.width,source.height)
 check(source.space==='srgb'&&source.data.length===4*source.width*source.height,'invalid raster')
 const o=source.orientation
 check(Number.isInteger(o)&&o>=1&&o<=8,'invalid orientation')
 check(Number.isInteger(maxEdge)&&maxEdge>=1&&maxEdge<=8192,'invalid preview size')
 const sw=source.width,sh=source.height,ow=o>=5?sh:sw,oh=o>=5?sw:sh
 const crop=g.crop??{x:0,y:0,width:1,height:1}
 let cw=crop.width*ow,ch=crop.height*oh
 const cx=crop.x*ow+cw/2,cy=crop.y*oh+ch/2
 if(crop.ratio){cw=Math.min(cw,ch*crop.ratio);ch=cw/crop.ratio}
 const radians=((g.rotation??0)+(g.straighten??0))*Math.PI/180
 const snap=(n:number)=>Math.abs(n)<1e-12?0:n
 const cos=snap(Math.cos(radians)),sin=snap(Math.sin(radians))
 const fw=Math.max(1,Math.ceil(cw*Math.abs(cos)+ch*Math.abs(sin)-1e-10)),fh=Math.max(1,Math.ceil(cw*Math.abs(sin)+ch*Math.abs(cos)-1e-10))
 const scale=Math.min(1,maxEdge/Math.max(fw,fh)),width=Math.max(1,Math.round(fw*scale)),height=Math.max(1,Math.round(fh*scale))
 dimensions(width,height)
 function sourcePoint(x:number,y:number){
 const dx=x*fw/width-fw/2,dy=y*fh/height-fh/2
 const px=(g.flipX?-1:1)*(cos*dx+sin*dy),py=(g.flipY?-1:1)*(-sin*dx+cos*dy)
 if(Math.abs(px)>cw/2||Math.abs(py)>ch/2)return undefined
 const u=cx+px,v=cy+py
 const sx=o<=4?(o===2||o===3?sw-u:u):(o>=7?sw-v:v)
 const sy=o<=4?(o>=3?sh-v:v):(o===6||o===7?sh-u:u)
 return [sx-.5,sy-.5] as const
 }
 return {width,height,scale,sourcePoint,samplesX:Math.ceil(fw/width),samplesY:Math.ceil(fh/height)}
}
