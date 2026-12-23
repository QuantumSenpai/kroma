import {DatabaseSync} from 'node:sqlite'
import {access,mkdir,writeFile,readFile,rm,statfs} from 'node:fs/promises'
import {join} from 'node:path'
import {migrate,queries,serial,safeName,type Database,type HostFiles,type Sql} from './storage.ts'
export async function sqlite(path:string):Promise<Database>{
 const db=new DatabaseSync(path)
 const schedule=serial()
 const sql:Sql={
 execute:async(q,...args)=>{db.prepare(q).run(...args)},
 rows:async(q,...args)=>db.prepare(q).all(...args).map(r=>({k:String(r.k),v:String(r.v)}))
 }
 db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL')
 const adapter:Database={
 run:work=>schedule(async()=>{
 db.exec('BEGIN IMMEDIATE')
 try{const result=await work(queries(sql));db.exec('COMMIT');return result}
 catch(e){db.exec('ROLLBACK');throw e}
 }),close:()=>schedule(async()=>db.close())
 }
 try{await adapter.run(()=>migrate(sql,Number(db.prepare('PRAGMA user_version').get()?.user_version)))}
 catch(e){db.close();throw e}
 return adapter
}
export async function directory(root:string):Promise<HostFiles>{
 await mkdir(root,{recursive:true})
 const path=(k:string)=>join(root,safeName(k))
 return {exists:async k=>{
 try{await access(path(k));return true}
 catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e}
 },write:(k,d)=>writeFile(path(k),d,{flag:'wx'}),read:k=>readFile(path(k)),remove:k=>rm(path(k),{force:true}),available:async()=>{const s=await statfs(root);return s.bavail*s.bsize}}
}
