import type {Project,Session} from '../workspace.ts'
import {PhotoRecipe} from '../../contracts/photo.ts'
import {active,check,read} from '../storage.ts'
import {stream,type Asset} from '../media.ts'
import {decodePhoto,maxBytes} from './decode.ts'
import {renderPhoto,type RenderOptions} from './render.ts'

export function resetSetting(recipe:PhotoRecipe,section:Exclude<keyof PhotoRecipe,'version'>,field?:string){
 const next=PhotoRecipe.parse(recipe)
 if(field===undefined)delete next[section]
 else{
 const group=next[section]
 check(group&&typeof group==='object'&&!Array.isArray(group)&&Object.hasOwn(group,field),'missing adjustment')
 Reflect.deleteProperty(group,field)
 if(!Object.keys(group).length)delete next[section]
 }
 return next
}
export async function renderLayer(session:Session,doc:Project,layerId:string,options:RenderOptions={}){
 const layer=doc.layers.find(l=>l.id===layerId)
 check(layer?.content.kind==='media','missing media layer')
 const content=layer.content
 const asset=await session.run(tx=>read<Asset>(tx,'asset/'+content.assetId))
 check(asset&&asset.info.mime==='image/png','unsupported or missing photo')
 check(Number.isSafeInteger(asset.info.bytes)&&asset.info.bytes>0&&asset.info.bytes<=maxBytes,'encoded budget')
 const bytes=new Uint8Array(asset.info.bytes)
 let offset=0
 for await(const block of stream(session,asset)){
 active(options.signal);bytes.set(block,offset);offset+=block.length
 }
 check(offset===bytes.length,'truncated source')
 const previous:PhotoRecipe[]=options.before?[]:layer.edits.map(edit=>{
 check(!edit.mask,'unsupported adjustment mask')
 const s=edit.settings
 const recipe:PhotoRecipe={version:1,light:{exposure:s.exposure,contrast:s.contrast/100},colour:{saturation:s.saturation/100}}
 if(s.curve){
 const knots=s.curve.map(({x,y}):[number,number]=>[x,y])
 if(knots[0]![0]>0)knots.unshift([0,knots[0]![1]])
 if(knots.at(-1)![0]<1)knots.push([1,knots.at(-1)![1]])
 recipe.curves={master:knots}
 }
 return recipe
 })
 const source=decodePhoto(bytes,options.signal)
 const result=await renderPhoto(source,content.photo??{version:1},options,previous)
 if(source.pixelsPerMetre)result.pixelsPerMetre=source.pixelsPerMetre
 session.valid();return result
}
