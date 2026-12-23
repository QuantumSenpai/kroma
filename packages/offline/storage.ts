import {id} from '../contracts/media.ts'
export class LocalError extends Error{
 constructor(message:string){super(message);this.name='LocalError'}
}
export function check(condition:unknown,message:string):asserts condition{
 if(!condition)throw new LocalError(message)
}
export function active(signal?:AbortSignal){if(signal?.aborted)throw new LocalError('cancelled')}
export type Pair={k:string,v:string}
export interface Tx{
 get(k:string):Promise<string|undefined>
 put(k:string,v:string):Promise<void>
 del(k:string):Promise<void>
 scan(prefix:string,after?:string,limit?:number):Promise<Pair[]>
}
export interface Database{
 run<T>(work:(tx:Tx)=>Promise<T>):Promise<T>
 close():Promise<void>
}
export interface Files{
 write(key:string,data:Uint8Array):Promise<void>
 read(key:string):Promise<Uint8Array>
 remove(key:string):Promise<void>
 available():Promise<number|undefined>
}
export interface HostFiles extends Files{
 exists(key:string):Promise<boolean>
}
export const part=(file:string,index:number)=>{
 check(Number.isSafeInteger(index)&&index>=0,'invalid part')
 return id.parse(file)+'-'+index
}
export function safeName(key:string){
 check(/^[0-9a-f-]{36}-[0-9]+$/.test(key),'unsafe name')
 return key
}
export const encode=(value:unknown)=>JSON.stringify(value)
export const bytes=(s:string)=>new TextEncoder().encode(s).length
export async function read<T>(tx:Tx,k:string):Promise<T|undefined>{
 const raw=await tx.get(k)
 return raw===undefined?undefined:JSON.parse(raw)
}
export function scope(tx:Tx,p:string):Tx{
 return {get:k=>tx.get(p+k),put:(k,v)=>tx.put(p+k,v),del:k=>tx.del(p+k),scan:async(k,after='',limit)=>(await tx.scan(p+k,p+after,limit)).map(({k,v})=>({k:k.slice(p.length),v}))}
}
export interface Sql{
 execute(sql:string,...args:(number|string)[]):Promise<void>
 rows(sql:string,...args:(number|string)[]):Promise<Pair[]>
}
export async function migrate(db:Sql,version:number){
 check(version<=2,'newer database')
 if(version<1)await db.execute('CREATE TABLE records (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID')
 if(version<2){
 await db.execute('CREATE TABLE IF NOT EXISTS checkpoints (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID')
 const conflicts=await db.rows("SELECT r.k,r.v FROM records r JOIN checkpoints c ON c.k=r.k WHERE r.k GLOB '*/backup/*' AND c.v<>r.v LIMIT 1")
 check(conflicts.length===0,'conflicting backup')
 await db.execute("INSERT OR IGNORE INTO checkpoints SELECT k,v FROM records WHERE k GLOB '*/backup/*'")
 await db.execute("DELETE FROM records WHERE k GLOB '*/backup/*' AND EXISTS (SELECT 1 FROM checkpoints WHERE checkpoints.k=records.k AND checkpoints.v=records.v)")
 await db.execute('PRAGMA user_version=2')
 }
}
export function queries(db:Sql):Tx{
 const table=(k:string)=>k.includes('/backup/')?'checkpoints':'records'
 return {
 get:async k=>(await db.rows('SELECT k,v FROM '+table(k)+' WHERE k=?',k))[0]?.v,
 put:(k,v)=>db.execute('INSERT OR REPLACE INTO '+table(k)+'(k,v) VALUES(?,?)',k,v),
 del:k=>db.execute('DELETE FROM '+table(k)+' WHERE k=?',k),
 scan:(k,after='',limit=2147483647)=>db.rows('SELECT k,v FROM '+table(k)+' WHERE k>=? AND k<? AND k>? ORDER BY k LIMIT ?',k,k+'\uffff',after,limit)
 }
}
export function serial(){
 let tail=Promise.resolve()
 return <T>(work:()=>Promise<T>)=>{
 const result=tail.then(work)
 tail=result.then(()=>{},()=>{})
 return result
 }
}
