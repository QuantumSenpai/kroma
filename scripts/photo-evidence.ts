// Test-only output for comparison in independent PNG readers.
import {readFileSync,writeFileSync} from 'node:fs'
import {decodePhoto} from '../packages/offline/photo/decode.ts'
import {renderPhoto} from '../packages/offline/photo/render.ts'
import {testPng} from '../tests/photo-fixture.ts'
import {referenceGrade} from '../tests/photo-probe.ts'
const source=decodePhoto(readFileSync('tests/fixtures/photo/astronaut.png'))
const before=await renderPhoto(source,{version:1},{maxEdge:256})
const after=await renderPhoto(source,{...referenceGrade,geometry:undefined},{maxEdge:256})
const difference={...before,data:before.data.map((value,i)=>i%4===3?255:Math.min(255,4*Math.abs(value-after.data[i]!)))}
for(const [name,image] of Object.entries({before,after,difference}))writeFileSync('docs/verification/photo/'+name+'.png',testPng(image))
