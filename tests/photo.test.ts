import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {deflateSync,inflateSync,crc32} from 'node:zlib'
import {expect,it} from 'vitest'
import {chart,chunk,testPng} from './photo-fixture.ts'
import {decodePhoto,dimensions} from '../packages/offline/photo/decode.ts'
import {renderPhoto} from '../packages/offline/photo/render.ts'
import {resetSetting,renderLayer} from '../packages/offline/photo/project.ts'
import {curve,mix,luminance,balance,illuminate,linear,encoded,grade} from '../packages/offline/photo/colour.ts'
import {PhotoRecipe} from '../packages/contracts/photo.ts'
import {fixture,layer,source} from './fixture.ts'
import {importMedia} from '../packages/offline/media.ts'
import {Projects} from '../packages/offline/projects.ts'
import {Autosave} from '../packages/offline/autosave.ts'
import {pack,unpack} from '../packages/offline/archive.ts'
import {referenceGrade} from './photo-probe.ts'

const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex')
const photo=readFileSync('tests/fixtures/photo/astronaut.png')
const ramp=chart(256,3,(x,y)=>[x,y===0?x:255-x,x,y===2?0:255])
const at=(data:Uint8Array,x:number,y:number,width:number)=>[...data.subarray((y*width+x)*4,(y*width+x)*4+4)]
it('matches independently decoded NASA RGB samples and the complete transparent neutral ramp',async()=>{
 const original=decodePhoto(photo)
 expect(hash(original.data)).toBe('0df3c62c654dd5432e753a8d273e73ad3fb7d5826848b395afaead620b89bdd0')
 const landscape=decodePhoto(readFileSync("tests/fixtures/photo/chelsea.png"))
 expect(hash(landscape.data)).toBe("64fe24103e06b43e8610a29557ae4ffb479e8ed4d420c82d7a144f4c688270f7")
 for(const src of [original,landscape,ramp]){
 const out=await renderPhoto(src,{version:1,light:{exposure:0},colour:{},curves:{},grading:{},detail:{}})
 expect(hash(out.data)).toBe(hash(src.data))
 }
})
it('permutes all eight TIFF orientations exactly once',async()=>{
 const src=chart(3,2,(x,y)=>[1+y*3+x,12,0,255])
 const expected=['123456','321654','654321','456123','142536','415263','635241','362514']
 for(let o=1;o<=8;o++){
 const exif=Buffer.from('49492a0008000000010012010300010000000100000000000000','hex');exif[18]=o
 const out=await renderPhoto(decodePhoto(testPng(src,[chunk('eXIf',exif)])),{version:1})
 expect([out.width,out.height]).toEqual(o>=5?[2,3]:[3,2])
 expect(out.data.filter((_,i)=>i%4===0).join('')).toBe(expected[o-1])
 expect((await renderPhoto(out,{version:1})).data).toEqual(out.data)
 }
})
it('resolves crop ratios, flips and rotations around pixel centres',async()=>{
 const s=chart(6,4,(x,y)=>[x+1,10+y,0,255])
 const g=await renderPhoto(s,{version:1,geometry:{crop:{x:0,y:0,width:1,height:1,ratio:1},flipX:true,flipY:true,rotation:90}})
 expect([g.width,g.height]).toEqual([4,4]);expect(at(g.data,0,0,4)).toEqual([5,10,0,255])
 const crop=await renderPhoto(s,{version:1,geometry:{crop:{x:.5,y:.5,width:.5,height:.5}}})
 expect(at(crop.data,0,0,3)).toEqual([4,12,0,255])
 const rotated=await renderPhoto(s,{version:1,geometry:{rotation:33,straighten:-33}})
 expect(rotated.data).toEqual(s.data)
 const tilted=await renderPhoto(s,{version:1,geometry:{straighten:32}})
 expect(tilted.data[3]).toBe(0)
})
it('rejects corrupt, truncated, profile-tagged, animated and oversized inputs before rendering',()=>{
 const small=chart(2,1,()=>[1,2,3,4])
 for(const name of ['iCCP','cICP','cHRM','gAMA','acTL','tRNS'])expect(()=>decodePhoto(testPng(small,[chunk(name,Buffer.alloc(4))]))).toThrow('unsupported PNG')
 const bytes=testPng(small),bad=Buffer.from(bytes);bad[30]=bad[30]!^1
 for(const b of [bad,bytes.subarray(0,34),Buffer.from([255,216]),testPng(small,[],deflateSync(Buffer.alloc(1000)))])expect(()=>decodePhoto(b)).toThrow()
 for(const [w,h] of [[6000,4000],[8000,6000],[0,1]])expect(()=>dimensions(w!,h!)).toThrow('budget')
})
it('obeys linear exposure, contrast pivot, highlights, shadows, white balance and clipping',async()=>{
 const p:[number,number,number]=[.18,.18,.18];illuminate(p,{contrast:1});expect(p[0]).toBeCloseTo(.18,12)
 illuminate(p,{exposure:1});expect(p[0]).toBeCloseTo(.36,12)
 balance(p,{temperature:.5,tint:.2});expect(luminance(p)).toBeCloseTo(.36,12);expect(p[0]).toBeGreaterThan(p[2])
 const white=await renderPhoto(ramp,{version:1,light:{exposure:5}})
 expect(at(white.data,254,0,256)).toEqual([255,255,255,255])
 for(const control of ['shadows','blacks','highlights','whites'] as const){
 const low:[number,number,number]=[.01,.01,.01],hi:[number,number,number]=[.99,.99,.99]
 illuminate(low,{[control]:.5});illuminate(hi,{[control]:.5})
 if(control==='shadows'||control==='blacks'){expect(low[0]).toBeGreaterThan(.01);expect(hi[0]).toBeCloseTo(.99)}
 else{expect(hi[0]).toBeGreaterThan(.99);expect(low[0]).toBeCloseTo(.01)}
 }
})
it('isolates channels, validates knots, wraps hue and isolates grade bands',async()=>{
 expect(curve(.25,[[0,0],[.5,.8],[1,1]])).toBe(.4)
 expect(()=>PhotoRecipe.parse({version:1,curves:{red:[[.2,0],[1,1]]}})).toThrow()
 const skin=chart(1,1,()=>[191,142,123,255])
 const out=await renderPhoto(skin,{version:1,curves:{green:[[0,0],[.5,.7],[1,1]]}})
 expect(out.data[0]).toBe(191);expect(out.data[2]).toBe(123);expect(out.data[1]).toBeGreaterThan(142)
 const band={centre:359,width:30,hue:120,saturation:0,luminance:0}
 expect(mix([1,0,0],[band])[1]).toBeCloseTo(1)
 expect(mix([.4,.4,.4],[band])).toEqual([.4,.4,.4])
 for(const [region,x] of [['shadows',.05],['midtones',.5],['highlights',.95]] as const){
 for(const target of ['shadows','midtones','highlights'] as const){
 const rgb:[number,number,number]=[x,x,x];grade(rgb,{[target]:{hue:0,saturation:.3,luminance:0}})
 expect(rgb[0]>rgb[1]).toBe(region===target)
 }}
})
it('matches tiled edges, keeps alpha and bounds sharpening halo amplitude',async()=>{
 const s=chart(64,65,(x,y)=>[x<32?120:160,y<32?120:160,120,128])
 const p:PhotoRecipe={version:1,detail:{blur:3,clarity:.8,texture:.5,sharpen:1,radius:3,grain:.2,seed:42}}
 const a=await renderPhoto(s,p,{tileRows:3}),b=await renderPhoto(s,p,{tileRows:65})
 expect(a.data).toEqual(b.data)
 expect(a.data.filter((_,i)=>i%4===3).every(v=>v===128)).toBe(true)
 expect(hash((await renderPhoto(s,{...p,detail:{...p.detail,seed:43}})).data)).not.toBe(hash(a.data))
 const sharp=await renderPhoto(s,{version:1,detail:{sharpen:1,radius:3}})
 expect(Math.abs(linear(at(sharp.data,31,31,64)[0]!/255)-linear(120/255))).toBeLessThan(.05)
 const blur=await renderPhoto(s,{version:1,detail:{blur:3}})
 expect(at(blur.data,29,10,64)[0]).toBeGreaterThan(120);expect(at(blur.data,28,10,64)[0]).toBe(120)
 const vig=await renderPhoto(s,{version:1,detail:{vignette:1}})
 expect(vig.data[0]).toBeLessThan(at(vig.data,30,31,64)[0]!)
})
it('previews linear-light area averages without introducing hidden transparent colour',async()=>{
 const s=chart(256,16,(x)=>[x,x,x,255]),p=await renderPhoto(s,{version:1},{maxEdge:64})
 for(let x=0;x<64;x++){
 const target=Math.round(255*encoded([0,1,2,3].reduce((sum,i)=>sum+linear((4*x+i)/255),0)/4))
 expect(Math.abs(p.data[x*4]!-target)).toBeLessThanOrEqual(2)
 }
 const edge=chart(2,2,x=>x?[255,0,0,255]:[0,255,0,0])
 expect([...(await renderPhoto(edge,{version:1},{maxEdge:1})).data]).toEqual([255,0,0,128])
 await expect(renderPhoto(s,{version:1},{signal:AbortSignal.abort()})).rejects.toThrow()
})
it('keeps settings and original bytes through grouped edit, undo, redo, cold recovery, restore and archive',async({onTestFinished})=>{
 const f=await fixture();onTestFinished(f.close)
 const asset=await importMedia(f.s,source(photo)),l=layer(asset.id)
 const h=await f.p.create('portrait','photo',{layers:[l]})
 await f.p.setPhoto(h.id,1,l.id,{version:1,light:{exposure:.2}},'slider')
 await f.p.setPhoto(h.id,2,l.id,referenceGrade,'slider')
 await f.p.snapshot(h.id,'grade')
 const undo=await f.p.step(h.id,3,'undo')
 expect(undo.document.layers[0]?.content).toEqual(l.content)
 const redo=await f.p.step(h.id,4,'redo')
 const expected=await renderLayer(f.s,redo.document,l.id,{maxEdge:64})
 const before=await renderLayer(f.s,redo.document,l.id,{before:true})
 expect(hash(before.data)).toBe(hash(decodePhoto(photo).data))
 const cleared=await f.p.setPhoto(h.id,5,l.id,null)
 const autosave=new Autosave(f.p);await autosave.stage(h.id,cleared.revision,redo.document);autosave.cancelTimer(h.id)
 const s=await f.restart(),projects=new Projects(s),fresh=await new Autosave(projects).recover(h.id)
 const restored=await projects.restore(h.id,fresh.revision,3)
 expect((await renderLayer(s,restored.document,l.id,{maxEdge:64})).data).toEqual(expected.data)
 const dest=await fixture();onTestFinished(dest.close)
 const copied=await unpack(dest.s,pack(s,h.id,true))
 expect((await renderLayer(dest.s,copied.state.document,l.id,{maxEdge:64})).data).toEqual(expected.data)
 expect(asset.info.digest).toBe(hash(photo))
 expect(resetSetting(referenceGrade,'light','contrast').light?.contrast).toBeUndefined()
 expect(resetSetting(referenceGrade,'colour').colour).toBeUndefined()
 expect(()=>resetSetting(referenceGrade,'mixer','hue')).toThrow('missing adjustment')
})
function independentDecodePng(buf:Buffer){
 let pos=8,w=0,h=0,ct=0,bd=0
 const idats:Buffer[]=[]
 while(pos<buf.length){
 const len=buf.readUInt32BE(pos)
 const type=buf.subarray(pos+4,pos+8).toString('ascii')
 const data=buf.subarray(pos+8,pos+8+len)
 const expected=buf.readUInt32BE(pos+8+len)
 expect(crc32(buf.subarray(pos+4,pos+8+len))).toBe(expected)
 if(type==='IHDR'){w=data.readUInt32BE(0);h=data.readUInt32BE(4);bd=data[8]!;ct=data[9]!}
 else if(type==='IDAT')idats.push(data)
 else if(type==='IEND')break
 pos+=12+len
 }
 const raw=inflateSync(Buffer.concat(idats)),ch=ct===6?4:3,stride=w*ch+1
 const out=new Uint8Array(w*h*4)
 const paeth=(a:number,b:number,c:number)=>{const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);return da<=db&&da<=dc?a:db<=dc?b:c}
 for(let y=0;y<h;y++){
 const f=raw[y*stride]!,row=raw.subarray(y*stride+1,(y+1)*stride)
 for(let j=0;j<row.length;j++){
 const a=j>=ch?row[j-ch]!:0,b=y>0?raw[(y-1)*stride+1+j]!:0,c=y>0&&j>=ch?raw[(y-1)*stride+1+j-ch]!:0
 row[j]=(row[j]!+(f===0?0:f===1?a:f===2?b:f===3?(a+b)>>1:paeth(a,b,c)))&255
 }
 for(let x=0;x<w;x++){
 const o=(y*w+x)*4,i=x*ch
 out[o]=row[i]!;out[o+1]=row[i+1]!;out[o+2]=row[i+2]!;out[o+3]=ch===4?row[i+3]!:255
 }
 }
 return {width:w,height:h,bd,ct,data:out}
}
it('independently decodes evidence PNGs and measures real-photo preview agreement',async()=>{
 const astro=decodePhoto(photo)
 const neutral=await renderPhoto(astro,{version:1,light:{exposure:0,brightness:0,contrast:0,highlights:0,shadows:0,whites:0,blacks:0},colour:{temperature:0,tint:0,saturation:0,vibrance:0,monochrome:false}})
 expect(hash(neutral.data)).toBe(hash(astro.data))
 const beforeRef=await renderPhoto(astro,{version:1},{maxEdge:256})
 const afterRef=await renderPhoto(astro,{...referenceGrade,geometry:undefined},{maxEdge:256})
 const beforePng=independentDecodePng(readFileSync('docs/verification/photo/before.png'))
 const afterPng=independentDecodePng(readFileSync('docs/verification/photo/after.png'))
 const diffPng=independentDecodePng(readFileSync('docs/verification/photo/difference.png'))
 expect([beforePng.width,beforePng.height,beforePng.bd,beforePng.ct]).toEqual([256,256,8,6])
 expect(hash(beforePng.data)).toBe(hash(beforeRef.data))
 expect(hash(afterPng.data)).toBe(hash(afterRef.data))
 expect(hash(beforePng.data)).not.toBe(hash(afterPng.data))
 for(let i=0;i<diffPng.data.length;i++){
 const expected=i%4===3?255:Math.min(255,4*Math.abs(beforePng.data[i]!-afterPng.data[i]!))
 expect(diffPng.data[i]).toBe(expected)
 }
 const neutralErrs:number[]=[]
 for(let y=0;y<256;y++)for(let x=0;x<256;x++)for(let c=0;c<3;c++){
 const avg=[0,1,2,3].reduce((sum,k)=>sum+linear(astro.data[((2*y+(k>>1))*512+(2*x+(k&1)))*4+c]!/255),0)/4
 neutralErrs.push(Math.abs(beforeRef.data[(y*256+x)*4+c]!-Math.round(255*encoded(avg))))
 }
 neutralErrs.sort((a,b)=>a-b)
 expect(neutralErrs.at(-1)!).toBeLessThanOrEqual(2)
 expect(neutralErrs[Math.ceil(.95*neutralErrs.length)-1]!).toBe(0)
})
it('verifies monochrome, saturation, vibrance, clarity, texture, grain and vignette falloff',async()=>{
 const swatch=chart(2,1,x=>x?[230,40,40,255]:[140,120,115,255])
 const mono=await renderPhoto(swatch,{version:1,colour:{monochrome:true}})
 expect(mono.data[0]).toBe(mono.data[1]);expect(mono.data[1]).toBe(mono.data[2])
 const expectedY=luminance([linear(140/255),linear(120/255),linear(115/255)])
 expect(Math.abs(mono.data[0]!-Math.round(255*encoded(expectedY)))).toBeLessThanOrEqual(1)
 const desat=await renderPhoto(swatch,{version:1,colour:{saturation:-1}})
 expect(desat.data[0]).toBe(desat.data[1]);expect(desat.data[4]).toBe(desat.data[5])
 const vib=await renderPhoto(swatch,{version:1,colour:{vibrance:1}})
 const lowDelta=(vib.data[0]!-vib.data[2]!)-(swatch.data[0]!-swatch.data[2]!)
 const highDelta=(vib.data[4]!-vib.data[5]!)-(swatch.data[4]!-swatch.data[5]!)
 expect(lowDelta).toBeGreaterThan(0);expect(highDelta).toBeGreaterThanOrEqual(0)
 const edge=chart(64,64,x=>x<32?[100,100,100,255]:[180,180,180,255])
 const clar=await renderPhoto(edge,{version:1,detail:{clarity:1}})
 const tex=await renderPhoto(edge,{version:1,detail:{texture:1}})
 expect(at(clar.data,32,32,64)[0]).toBeGreaterThan(180)
 expect(at(tex.data,32,32,64)[0]).toBeGreaterThan(180)
 expect(at(clar.data,0,0,64)[0]).toBe(100)
 expect(at(tex.data,0,0,64)[0]).toBe(100)
 const gray=chart(65,65,()=>[128,128,128,255])
 const grainedA=await renderPhoto(gray,{version:1,detail:{grain:.5,seed:77}})
 const grainedB=await renderPhoto(gray,{version:1,detail:{grain:.5,seed:77}})
 expect(hash(grainedA.data)).toBe(hash(grainedB.data))
 expect(hash(grainedA.data)).not.toBe(hash(gray.data))
 const darkVig=await renderPhoto(gray,{version:1,detail:{vignette:1,falloff:.5}})
 const lightVig=await renderPhoto(gray,{version:1,detail:{vignette:-1,falloff:.5}})
 expect(at(darkVig.data,32,32,65)[0]).toBe(128)
 expect(at(darkVig.data,0,0,65)[0]).toBeLessThan(128)
 expect(at(lightVig.data,0,0,65)[0]).toBeGreaterThan(128)
})
it('accepts big-endian EXIF, split IDAT and allowed ancillary chunks, rejects oversized bytes',async()=>{
 const src=chart(3,2,(x,y)=>[1+y*3+x,20,30,255])
 const beExif=Buffer.from('4d4d002a00000008000101120003000000010006000000000000','hex')
 const rotated=await renderPhoto(decodePhoto(testPng(src,[chunk('eXIf',beExif)])),{version:1})
 expect([rotated.width,rotated.height]).toEqual([2,3])
 expect(rotated.data.filter((_,i)=>i%4===0).join('')).toBe('415263')
 const raw=Buffer.alloc((src.width*4+1)*src.height)
 for(let y=0;y<src.height;y++)raw.set(src.data.subarray(y*src.width*4,(y+1)*src.width*4),y*(src.width*4+1)+1)
 const deflated=deflateSync(raw),half=Math.floor(deflated.length/2)
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(src.width);ihdr.writeUInt32BE(src.height,4);ihdr[8]=8;ihdr[9]=6
 const splitPng=Buffer.concat([
 Buffer.from('89504e470d0a1a0a','hex'),
 chunk('IHDR',ihdr),
 chunk('sRGB',Buffer.from([0])),
 chunk('pHYs',Buffer.alloc(9)),
 chunk('tEXt',Buffer.from('Software\0Kroma')),
 chunk('IDAT',deflated.subarray(0,half)),
 chunk('IDAT',deflated.subarray(half)),
 chunk('IEND',Buffer.alloc(0)),
 ])
 expect(decodePhoto(splitPng).data).toEqual(src.data)
 expect(()=>decodePhoto(new Uint8Array(48*1024*1024+1))).toThrow('encoded budget')
})
it('cancels mid-render and handles legacy edits, masked rejection, non-PNG and gesture grouping',async({onTestFinished})=>{
 const astro=decodePhoto(photo)
 const stop=new AbortController()
 await expect(renderPhoto(astro,{version:1,detail:{blur:6}},{tileRows:16,signal:stop.signal,yieldControl:async()=>{stop.abort(Error('mid-stop'))}})).rejects.toThrow('cancelled')
 const f=await fixture();onTestFinished(f.close)
 const pngAsset=await importMedia(f.s,source(photo))
 const jpegAsset=await importMedia(f.s,source(Buffer.from([0xff,0xd8,0xff,0xc0,0,17,8,0,1,0,1,3,1,0x22,0,2,0x11,1,3,0x11,1,0xff,0xfe,0,2,0xff,0xd9])))
 const legacyEdit={schemaVersion:1 as const,kind:'adjust' as const,settings:{schemaVersion:1 as const,exposure:.3,contrast:20,saturation:-15,curve:[{schemaVersion:1 as const,x:.2,y:.15},{schemaVersion:1 as const,x:.8,y:.9}]}}
 const l={...layer(pngAsset.id),edits:[legacyEdit]}
 const h=await f.p.create('legacy','photo',{layers:[l]})
 const legacyOut=await renderLayer(f.s,h.document,l.id,{maxEdge:64})
 const equiv=await renderPhoto(astro,{version:1,light:{exposure:.3,contrast:.2},colour:{saturation:-.15},curves:{master:[[0,.15],[.2,.15],[.8,.9],[1,.9]]}},{maxEdge:64})
 expect(legacyOut.data).toEqual(equiv.data)
 const masked={...h.document,layers:[{...l,edits:[{...legacyEdit,mask:{schemaVersion:1 as const,kind:'linear' as const,start:{schemaVersion:1 as const,x:0,y:0},end:{schemaVersion:1 as const,x:1,y:1},feather:.5}}]}]}
 await expect(renderLayer(f.s,masked,l.id)).rejects.toThrow('unsupported adjustment mask')
 const jpegLayer=layer(jpegAsset.id)
 const jh=await f.p.create('jpeg','photo',{layers:[jpegLayer]})
 await expect(renderLayer(f.s,jh.document,jpegLayer.id)).rejects.toThrow('unsupported or missing photo')
 const g1=await f.p.setPhoto(h.id,1,l.id,{version:1,light:{exposure:.1}},'drag-a')
 const g2=await f.p.setPhoto(h.id,g1.revision,l.id,{version:1,light:{exposure:.4}},'drag-a')
 const g3=await f.p.setPhoto(h.id,g2.revision,l.id,{version:1,light:{exposure:.6}},'drag-b')
 const u1=await f.p.step(h.id,g3.revision,'undo')
 expect(u1.document.layers[0]?.content.kind==='media'&&u1.document.layers[0].content.photo?.light?.exposure).toBe(.4)
 const u2=await f.p.step(h.id,u1.revision,'undo')
 expect(u2.document.layers[0]?.content.kind==='media'&&u2.document.layers[0].content.photo).toBeUndefined()
})
