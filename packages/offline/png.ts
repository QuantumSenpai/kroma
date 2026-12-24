import {check} from './storage.ts'
// Validate the chunk envelope, including CRC, without inflating pixel data.
const table=Uint32Array.from({length:256},(_,n)=>{
 let v=n
 for(let i=0;i<8;i++)v=(v>>>1)^((v&1)?0xedb88320:0)
 return v
})
export class PngCheck{
 private pos=-8
 private length=0
 private type=''
 private crc=-1
 private expected=0
 private header=false
 private data=false
 private end=false
 feed(chunk:Uint8Array){
 for(const b of chunk){
 check(!this.end,'trailing PNG data')
 const i=this.pos++
 if(i<0)continue
 if(i<4){this.length=this.length*256+b;continue}
 if(i<8)this.type+=String.fromCharCode(b)
 if(i<this.length+8){
 this.crc=(this.crc>>>8)^(table[(this.crc^b)&255]??0)
 continue
 }
 this.expected=this.expected*256+b
 if(i===this.length+11){
 check(((this.crc^-1)>>>0)===this.expected,'PNG checksum')
 check(this.header||this.type==='IHDR','missing header')
 if(this.type==='IHDR'){check(!this.header&&this.length===13,'invalid header');this.header=true}
 if(this.type==='IDAT'&&this.length)this.data=true
 if(this.type==='IEND'){check(this.data&&this.length===0,'invalid end');this.end=true}
 this.crc=-1;this.pos=0;this.length=0;this.type='';this.expected=0
 }
 }
 }
 finish(){check(this.end,'truncated PNG')}
}

export function pngCrc(bytes:Uint8Array){
 let crc=-1
 for(const b of bytes)crc=(crc>>>8)^table[(crc^b)&255]!
 return (crc^-1)>>>0
}
