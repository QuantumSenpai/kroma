import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {crc32,deflateSync} from 'node:zlib'
import {directory,sqlite} from '../packages/offline/node.ts'
import {Workspaces,consent} from '../packages/offline/workspace.ts'
import {Projects} from '../packages/offline/projects.ts'
export async function fixture(owner?:string){
 const root=await mkdtemp(join(tmpdir(),'kroma-'))
 const path=join(root,'data.sqlite')
 const files=await directory(root)
 let db=await sqlite(path)
 const user={id:null as string|null}
 let spaces=new Workspaces(db,files,()=>user.id)
 const wid=await spaces.guest()
 if(owner){user.id=owner;await spaces.claim(wid,true)}
 const s=await spaces.open(wid)
 if(owner)await consent(s,true)
 return {root,path,files,s,user,spaces,wid,p:new Projects(s),restart:async()=>{
 await db.close();db=await sqlite(path);spaces=new Workspaces(db,files,()=>user.id)
 return spaces.open(wid)
 },close:async()=>{await db.close();await rm(root,{recursive:true,force:true})}}
}
export async function* source(bytes:Uint8Array){yield bytes}
export function layer(assetId?:string){
 return {schemaVersion:1 as const,id:crypto.randomUUID(),opacity:1,edits:[],content:assetId?{kind:'media' as const,assetId}:{kind:'text' as const,text:'hello',color:'#000000'}}
}
export function png(side=1) {
	const num = (n: number) => {
		const b = Buffer.alloc(4);
		b.writeUInt32BE(n);
		return b;
	};
	function chunk(name: string, data: Buffer) {
		const bytes = Buffer.concat([Buffer.from(name), data]);
		return Buffer.concat([num(data.length), bytes, num(crc32(bytes))]);
	}
	const pixels=Buffer.alloc(side*(1+3*side))
 let seed=42
 for(let i=0;i<pixels.length;i++){
  if(i%(1+3*side)===0)continue
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  pixels[i]=seed>>>24
 }
 return Buffer.concat([
		Buffer.from("89504e470d0a1a0a", "hex"),
		chunk(
			"IHDR",
			Buffer.concat([num(side), num(side), Buffer.from([8, 2, 0, 0, 0])]),
		),
		chunk("IDAT", deflateSync(pixels)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

