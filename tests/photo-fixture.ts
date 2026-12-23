// Test-only lossless encoder, independent of the production decoder.
import {deflateSync,crc32} from 'node:zlib'
import type {Raster} from '../packages/offline/photo/decode.ts'
export function chart(width:number,height:number,pixel:(x:number,y:number)=>number[]):Raster{
 const data=new Uint8Array(width*height*4)
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set(pixel(x,y),(y*width+x)*4)
 return {width,height,data,orientation:1,space:'srgb'}
}
export function chunk(name:string,data:Uint8Array){
 const header=Buffer.alloc(8),check=Buffer.alloc(4)
 header.writeUInt32BE(data.length);header.write(name,4)
 check.writeUInt32BE(crc32(data,crc32(header.subarray(4))))
 return Buffer.concat([header,data,check])
}
export function testPng(src:Raster,extra:Buffer[]=[],compressed?:Buffer){
 const header=Buffer.alloc(13)
 header.writeUInt32BE(src.width);header.writeUInt32BE(src.height,4);header[8]=8;header[9]=6
 const raw=Buffer.alloc((src.width*4+1)*src.height)
 for(let y=0;y<src.height;y++)raw.set(src.data.subarray(y*src.width*4,(y+1)*src.width*4),y*(src.width*4+1)+1)
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),...extra,chunk('IDAT',compressed??deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
