import {z} from 'zod'
const unit=z.number().min(0).max(1)
export const crop=z.strictObject({x:unit,y:unit,width:unit.positive(),height:unit.positive(),ratio:z.number().min(1/100).max(100).optional()}).refine(c=>c.x+c.width<=1&&c.y+c.height<=1,'crop outside source')
export const geometry=z.strictObject({crop:crop.optional(),flipX:z.boolean().optional(),flipY:z.boolean().optional(),rotation:z.number().min(-360).max(360).optional(),straighten:z.number().min(-45).max(45).optional()})
export type Geometry=z.infer<typeof geometry>
const signed=z.number().min(-1).max(1)
export const light=z.strictObject({exposure:z.number().min(-5).max(5).optional(),brightness:signed.optional(),contrast:signed.optional(),highlights:signed.optional(),shadows:signed.optional(),whites:signed.optional(),blacks:signed.optional()})
export const colour=z.strictObject({temperature:signed.optional(),tint:signed.optional(),saturation:signed.optional(),vibrance:signed.optional(),monochrome:z.boolean().optional()})
const points=z.array(z.tuple([unit,unit])).min(2).max(32).refine(p=>p[0]?.[0]===0&&p.at(-1)?.[0]===1&&p.every(([x],i)=>i===0||x>p[i-1]![0]),'curve knots')
export const curves=z.strictObject({master:points.optional(),red:points.optional(),green:points.optional(),blue:points.optional()})
export const mixer=z.array(z.strictObject({centre:z.number().min(0).lt(360),width:z.number().min(1).max(180),hue:z.number().min(-180).max(180),saturation:signed,luminance:signed})).max(12)
const wheel=z.strictObject({hue:z.number().min(0).lt(360),saturation:unit,luminance:signed})
export const grading=z.strictObject({shadows:wheel.optional(),midtones:wheel.optional(),highlights:wheel.optional(),balance:signed.optional(),blending:unit.optional()})
export const detail=z.strictObject({sharpen:unit.optional(),radius:z.number().min(.5).max(8).optional(),clarity:signed.optional(),texture:signed.optional(),denoise:unit.optional(),blur:z.number().min(0).max(12).optional(),grain:unit.optional(),seed:z.int().min(0).max(0xffffffff).optional(),vignette:signed.optional(),falloff:unit.optional()})
const triple=z.tuple([unit,unit,unit])
export const Cube=z.strictObject({
 version:z.literal(1),size:z.int().min(2).max(9),
 min:triple,max:triple,intensity:unit,values:z.array(triple).min(8).max(729),
}).refine(c=>c.values.length===c.size**3&&c.min.every((v,i)=>v<c.max[i]!),"invalid LUT domain or grid")
export type Cube=z.infer<typeof Cube>
export const Look=z.strictObject({version:z.literal(1),light:light.optional(),colour:colour.optional(),lut:Cube.optional()})
export const PhotoRecipe=z.strictObject({version:z.literal(1),geometry:geometry.optional(),light:light.optional(),colour:colour.optional(),curves:curves.optional(),mixer:mixer.optional(),grading:grading.optional(),detail:detail.optional(),lut:Cube.optional()})
export type PhotoRecipe=z.infer<typeof PhotoRecipe>
