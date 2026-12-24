import {ZStream,zlibInflateInit,zlibInflate,zlibInflateEnd,Z_NO_FLUSH,Z_OK,Z_STREAM_END} from 'pako'
import {PngCheck} from '../png.ts'
import {active,check} from '../storage.ts'

export type Raster={width:number,height:number,data:Uint8Array,orientation:number,space:'srgb',pixelsPerMetre?:number}
export const maxBytes=48*1024*1024
export function dimensions(w:number,h:number){
 check(Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=8192&&h<=8192&&w*h<=12_000_000,'pixel budget')
}
function orientation(data:Uint8Array){
 const v=new DataView(data.buffer,data.byteOffset,data.length)
 check(v.byteLength>=14,'invalid EXIF')
 const order=v.getUint16(0),little=order===0x4949
 check((little||order===0x4d4d)&&v.getUint16(2,little)===42,'invalid EXIF')
 const ifd=v.getUint32(4,little)
 check(ifd>=8&&ifd+2<=data.length,'invalid EXIF offset')
 const count=v.getUint16(ifd,little)
 check(ifd+6+count*12<=data.length,'truncated EXIF')
 let result=1,found=false
 for(let i=0;i<count;i++){
 const p=ifd+2+i*12
 // Ignore the GPS IFD pointer without reading or copying its contents.
 if(v.getUint16(p,little)===0x8825){
 check(v.getUint16(p+2,little)===4&&v.getUint32(p+4,little)===1,'invalid GPS entry')
 continue
 }
 check(v.getUint16(p,little)===274,'unsupported EXIF metadata')
 check(!found&&v.getUint16(p+2,little)===3&&v.getUint32(p+4,little)===1,'invalid orientation')
 result=v.getUint16(p+8,little);found=true
 check(result>=1&&result<=8,'invalid orientation')
 }
 check(v.getUint32(ifd+2+count*12,little)===0,'unsupported EXIF chain')
 return result
}
function paeth(a:number,b:number,c:number){
 const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c)
 return da<=db&&da<=dc?a:db<=dc?b:c
}
// Decode a bounded RGB/RGBA PNG. Inflate directly into a fixed scanline buffer.
export function decodePhoto(input:Uint8Array,signal?:AbortSignal):Raster{
 active(signal)
 check(input.length<=maxBytes,'encoded budget')
 check([137,80,78,71,13,10,26,10].every((b,i)=>input[i]===b),'unsupported image format')
 const v=new DataView(input.buffer,input.byteOffset,input.byteLength)
 const crc=new PngCheck();crc.feed(input);crc.finish()
 const width=v.getUint32(16),height=v.getUint32(20)
 dimensions(width,height)
 const channels=input[25]===2?3:input[25]===6?4:0
 check(channels&&input[24]===8&&input[26]===0&&input[27]===0&&input[28]===0,'unsupported PNG encoding')
 const stride=width*channels+1
 const stream=new ZStream()
 check(zlibInflateInit(stream)===Z_OK,'inflate unavailable')
 let pixelsPerMetre:number|undefined
 let exif=1,done=false,seenData=false,seenExif=false,seenSpace=false
 try{
 stream.output=new Uint8Array(stride*height+1);stream.avail_out=stream.output.length
 for(let p=8;p<input.length;){
 active(signal)
 const length=v.getUint32(p),tag=String.fromCharCode(...input.subarray(p+4,p+8))
 const data=input.subarray(p+8,p+8+length)
 p+=12+length
 if(tag==='IDAT'){
 seenData=true
 if(!length)continue
 check(!done,'trailing compressed data')
 stream.input=data;stream.next_in=0;stream.avail_in=length
 const status=zlibInflate(stream,Z_NO_FLUSH)
 done=status===Z_STREAM_END
 check((done||status===Z_OK)&&stream.avail_in===0&&stream.avail_out>0,'invalid compressed data')
 }else if(tag==='eXIf'){
 check(!seenExif&&!seenData,'invalid EXIF placement')
 exif=orientation(data);seenExif=true
 }else if(tag==='pHYs'&&!seenData){
 if(length===9&&data[8]===1){
 const density=new DataView(data.buffer,data.byteOffset,length)
 const x=density.getUint32(0)
 if(x>0&&x<=1_000_000&&x===density.getUint32(4))pixelsPerMetre=x
 }
 }else if(tag==='sRGB'){
 check(!seenSpace&&!seenData&&length===1&&data[0]!<=3,'invalid sRGB')
 seenSpace=true
 }else check(['IHDR','IEND','tIME','tEXt'].includes(tag)&&(!seenData||tag==='IEND'),'unsupported PNG chunk '+tag)
 }
 check(done&&stream.total_out===height*stride,'incorrect decoded size')
 const pixels=new Uint8Array(width*height*4),raw=stream.output
 for(let y=0;y<height;y++){
 active(signal)
 const start=y*stride+1,filter=raw[start-1]!
 check(filter<=4,'invalid PNG filter')
 for(let j=0;j<stride-1;j++){
 const i=start+j,a=j>=channels?raw[i-channels]!:0,b=y?raw[i-stride]!:0,c=y&&j>=channels?raw[i-stride-channels]!:0
 const predictor=filter===0?0:filter===1?a:filter===2?b:filter===3?(a+b)>>>1:paeth(a,b,c)
 raw[i]=raw[i]!+predictor
 }
 if(channels===4)pixels.set(raw.subarray(start,start+width*4),y*width*4)
 else for(let x=0;x<width;x++){
 const i=start+x*3,o=(y*width+x)*4
 pixels[o]=raw[i]!;pixels[o+1]=raw[i+1]!;pixels[o+2]=raw[i+2]!;pixels[o+3]=255
 }
 }
 return {width,height,orientation:exif,data:pixels,space:'srgb',...(pixelsPerMetre?{pixelsPerMetre}:{})}
 }finally{zlibInflateEnd(stream)}
}
