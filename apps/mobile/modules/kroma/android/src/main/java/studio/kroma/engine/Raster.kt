package studio.kroma.engine

import android.graphics.*
import org.json.JSONObject
import kotlin.math.*
import java.util.zip.InflaterInputStream

internal val linear = DoubleArray(256) {
  val x = it/255.0
  if(x <= .04045) x/12.92 else ((x+.055)/1.055).pow(2.4)
}
private val encoded = IntArray(65536) {
  val x = it/65535.0
  (255*(if(x<=.0031308) x*12.92 else 1.055*x.pow(1/2.4)-.055)).roundToInt()
}
private fun channel(x: Double) = encoded[(x*65535+.5).toInt().coerceIn(0,65535)]
private fun smooth(x:Double):Double {
  val t=x.coerceIn(0.0,1.0)
  return t*t*(3-2*t)
}
private fun JSONObject?.number(k:String) = this?.optDouble(k,0.0) ?: 0.0

// Same linear-light order as photo/colour.ts. Tabulate the luminance curve once per adjustment.
// Workers never share the temporary pixel buffer with a displayed bitmap.
private val scratch = ThreadLocal<IntArray>()
internal fun clearScratch() {
  scratch.remove()
}
internal fun canUseGpuGrade(recipe: JSONObject?): Boolean {
  if (recipe == null) return true
  return !recipe.has("curves") && !recipe.has("mixer") && !recipe.has("grading")
}
private fun grade(bitmap:Bitmap, recipe:JSONObject?):Bitmap {
  val apply = colors(recipe, false, bitmap.height) ?: return bitmap
  val w=bitmap.width
  val h=bitmap.height
  val count = w * h
  val pixels=if (count <= 800 * 800) {
    scratch.get()?.takeIf { it.size == count } ?: IntArray(count).also { scratch.set(it) }
  } else IntArray(count)
  bitmap.getPixels(pixels,0,w,0,0,w,h)
  apply(pixels,w,0)
  return Bitmap.createBitmap(pixels,w,h,Bitmap.Config.ARGB_8888)
}

// Export follows the reference Float32 boundary and rounds only after sRGB encoding.
private fun srgb(value:Double) = encodedChannel(value.toFloat().toDouble())
internal fun encodedChannel(value:Double):Double {
  val x=value.coerceIn(0.0,1.0)
  return if(x<=.0031308) 12.92*x else 1.055*x.pow(1.0/2.4)-.055
}
// Correct the 16-bit lookup at half-code boundaries without three powers per pixel.
private val thresholds=DoubleArray(255) {
  val x=(it+.5)/255
  if(x<=.04045) x/12.92 else ((x+.055)/1.055).pow(2.4)
}
private fun rounded(value:Double):Int {
  val x=value.toFloat().toDouble()
  val n=channel(x)
  if(n>0 && x<thresholds[n-1]) return n-1
  if(n<255 && x>=thresholds[n]) return n+1
  return n
}
private fun wrap(h: Double) = ((h % 360)+360)%360
private fun hsl(rgb: DoubleArray, hue: Double, saturation: Double, light: Double) {
  val a = saturation * min(light,1-light)
  val h = wrap(hue)/30
  for (i in 0..2) {
    val k = ((12-i*4)+h)%12
    rgb[i] = light-a*(min(k-3,9-k)).coerceIn(-1.0,1.0)
  }
}

// Compile the recipe once per render, outside the pixel loop.
private class Advanced(recipe: JSONObject) {
  private val curves = listOf("master","red","green","blue").map { name ->
    recipe.optJSONObject("curves")?.optJSONArray(name)?.let { knots ->
      DoubleArray(knots.length()*2) { knots.getJSONArray(it/2).getDouble(it%2) }
    }
  }
  private val bands = recipe.optJSONArray("mixer")?.let { m ->
    Array(m.length()) { i ->
      val band=m.getJSONObject(i)
      doubleArrayOf(band.number("centre"),band.number("width"),band.number("hue"),band.number("saturation"),band.number("luminance"))
    }
  }
  private val grading = recipe.optJSONObject("grading")
  private val balance = grading.number("balance")*.2
  private val overlap = .15+.35*(grading?.optDouble("blending",.5) ?: .5)
  private val wheels = listOf("shadows","midtones","highlights").map { name ->
    grading?.optJSONObject(name)?.let { wheel ->
      val tint=DoubleArray(3)
      hsl(tint,wheel.number("hue"),1.0,.5)
      val neutral=.2126*tint[0]+.7152*tint[1]+.0722*tint[2]
      DoubleArray(3) { (tint[it]-neutral)*wheel.number("saturation")*.3+wheel.number("luminance")*.2 }
    }
  }
  private fun curve(x: Double, knots: DoubleArray?): Double {
    if (knots == null) return x
    var i=2
    while (i<knots.size) {
      if (x<=knots[i]) return knots[i-1]+(x-knots[i-2])*(knots[i+1]-knots[i-1])/(knots[i]-knots[i-2])
      i+=2
    }
    return knots.last()
  }
  val rgb=DoubleArray(3)
  fun apply(r: Double,g: Double,b: Double) {
    rgb[0]=r
    rgb[1]=g
    rgb[2]=b
    for(i in 0..2) rgb[i]=curve(curve(encodedChannel(rgb[i]),curves[0]),curves[i+1])
    if (!bands.isNullOrEmpty()) {
      val hi=max(rgb[0],max(rgb[1],rgb[2]))
      val lo=min(rgb[0],min(rgb[1],rgb[2]))
      val d=hi-lo
      if (d>=1e-10) {
        val l=(hi+lo)/2
        val s=d/(1-abs(2*l-1))
        val h=wrap(60*when(hi) {
          rgb[0] -> (rgb[1]-rgb[2])/d
          rgb[1] -> (rgb[2]-rgb[0])/d+2
          else -> (rgb[0]-rgb[1])/d+4
        })
        var dh=0.0
        var ds=0.0
        var dl=0.0
        for (band in bands) {
          val weight=1-smooth(abs(wrap(h-band[0]+180)-180)/band[1])
          dh+=band[2]*weight
          ds+=band[3]*weight
          dl+=band[4]*weight
        }
        hsl(rgb,h+dh,(s*(1+ds)).coerceIn(0.0,1.0),(l+dl*min(l,1-l)).coerceIn(0.0,1.0))
      }
    }
    if (grading != null) {
      val y=(.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]-balance).coerceIn(0.0,1.0)
      val low=1-smooth((y-(.25-overlap/2))/overlap)
      val high=smooth((y-(.75-overlap/2))/overlap)
      for (j in 0..2) {
        val tint=wheels[j] ?: continue
        val weight=when(j) { 0 -> low; 1 -> 1-low-high; else -> high }
        if (weight>0) for (i in 0..2) rgb[i]+=weight*tint[i]
      }
    }
    for (i in 0..2) {
      val x=rgb[i].coerceIn(0.0,1.0)
      rgb[i]=if(x<=.04045) x/12.92 else ((x+.055)/1.055).pow(2.4)
    }
  }
}
internal fun colors(recipe:JSONObject?, exact:Boolean, height:Int): ((IntArray,Int,Int)->Unit)? {
  val advanced=recipe?.takeIf { it.has("curves") || it.has("mixer") || it.has("grading") }?.let { Advanced(it) }
  val l=recipe?.optJSONObject("light")
  val c=recipe?.optJSONObject("colour")
  val d=recipe?.optJSONObject("detail")
  val grain=d.number("grain")*.08*255
  val vignette=d.number("vignette")
  val exponent=2.5-2*(d?.optDouble("falloff",.5) ?: .5)
  if(advanced==null && l==null && c==null && grain==0.0 && vignette==0.0) return null
  val ev=l.number("exposure")
  val contrast=2.0.pow(l.number("contrast"))
  val brightness=l.number("brightness")*.18
  val shadows=l.number("shadows")
  val highlights=l.number("highlights")
  val blacks=l.number("blacks")
  val whites=l.number("whites")
  val gain=2.0.pow(ev)
  val simple=contrast==1.0 && brightness==0.0 && shadows==0.0 && highlights==0.0 && blacks==0.0 && whites==0.0
  if(advanced==null && simple && c==null && grain==0.0 && vignette==0.0) {
    val lut=IntArray(256) { if(exact) (255*srgb(linear[it]*gain)).roundToInt() else channel(linear[it]*gain) }
    return { pixels,_,_ ->
      for(i in pixels.indices) {
        val v = pixels[i]
        pixels[i] = Color.argb(Color.alpha(v),lut[Color.red(v)],lut[Color.green(v)],lut[Color.blue(v)])
      }
    }
  } else {
    val temp=c.number("temperature")*.6
    val tint=c.number("tint")
    val red=2.0.pow(temp+tint*.15)
    val green=2.0.pow(-tint*.3)
    val blue=2.0.pow(-temp+tint*.15)
    val norm=.2126*red+.7152*green+.0722*blue
    val rL=DoubleArray(256){linear[it]*red/norm}
    val gL=DoubleArray(256){linear[it]*green/norm}
    val bL=DoubleArray(256){linear[it]*blue/norm}
    val saturation=if(c?.optBoolean("monochrome")==true)0.0 else 1+c.number("saturation")
    val vibrance=c.number("vibrance")
    val seed=d?.optLong("seed")?.toInt() ?: 0
    fun tone(y:Double):Double {
      val stop=ev+shadows*(1-smooth(y/.42))+highlights*smooth((y-.35)/.65)+blacks*(1-smooth(y/.12))+whites*smooth((y-.72)/.28)
      return max(0.0,.18*(y*2.0.pow(stop)/.18).pow(contrast)+brightness)
    }
    val curve=if(exact || simple) null else DoubleArray(4097) { tone(it/4096.0) }
    return { pixels,w,row ->
      for(i in pixels.indices) {
        val v=pixels[i]
        val r=rL[Color.red(v)]
        val g=gL[Color.green(v)]
        val b=bL[Color.blue(v)]
        val y=.2126*r+.7152*g+.0722*b
        val idx=(y*4096).coerceIn(0.0,4096.0)
        val j=min(4095,idx.toInt())
        val target=if(simple) y*gain else if(curve==null) tone(y) else curve[j]+(curve[j+1]-curve[j])*(idx-j)
        val hi=max(r,max(g,b))
        val muted=if(hi==0.0)1.0 else min(r,min(g,b))/hi
        val factor=if(y==0.0)0.0 else saturation*(1+vibrance*muted*muted)*target/y
        var noise=0.0
        if(grain>0) {
          var x=((i%w xor seed)*0x85ebca6b.toInt()) xor ((row+i/w)*0xc2b2ae35.toInt())
          x=(x xor (x ushr 16))*0x85ebca6b.toInt()
          noise=(((x xor (x ushr 13)).toLong() and 0xffffffffL)/4294967295.0-.5)*grain
        }
        val shade = if (vignette == 0.0) 1.0 else {
          val distance = hypot((i%w+.5)/w*2-1,(row+i/w+.5)/height*2-1)/sqrt(2.0)
          2.0.pow(-2*vignette*smooth(distance.pow(exponent)))
        }
        advanced?.apply(target+(r-y)*factor,target+(g-y)*factor,target+(b-y)*factor)
        fun code(a:Double,index:Int):Int {
          val value=advanced?.rgb?.get(index) ?: (target+(a-y)*factor)
          if (vignette != 0.0) {
            val balanced=if (c != null) value.coerceIn(0.0,1.0) else value
            val x=(balanced.toFloat().toDouble()*shade).coerceIn(0.0,1.0)
            val code=encodedChannel(x)
            return (255*code+noise).roundToInt().coerceIn(0,255)
          }
          if(exact && grain==0.0) return rounded(value)
          val output=if(exact) 255*srgb(value) else channel(value).toDouble()
          return (output+noise).roundToInt().coerceIn(0,255)
        }
        pixels[i]=Color.argb(Color.alpha(v),code(r,0),code(g,1),code(b,2))
      }
    }
  }
}

internal fun transform(bitmap:Bitmap,g:JSONObject?):Bitmap {
  if(g==null)return bitmap
  val crop=g.optJSONObject("crop")
  var w=bitmap.width*(crop?.optDouble("width",1.0)?:1.0)
  var h=bitmap.height*(crop?.optDouble("height",1.0)?:1.0)
  val cx=bitmap.width*crop.number("x")+w/2
  val cy=bitmap.height*crop.number("y")+h/2
  val ratio=crop.number("ratio")
  if(ratio>0){w=min(w,h*ratio);h=w/ratio}
  val rotation=g.number("rotation").toInt()
  val side=rotation%180!=0
  val out=Bitmap.createBitmap(max(1,(if(side)h else w).roundToInt()),max(1,(if(side)w else h).roundToInt()),Bitmap.Config.ARGB_8888)
  Canvas(out).apply {
    translate(width/2f,height/2f)
    rotate(rotation.toFloat())
    scale(if(g.optBoolean("flipX")) -1f else 1f, if(g.optBoolean("flipY")) -1f else 1f)
    drawBitmap(bitmap,-cx.toFloat(),-cy.toFloat(),Paint(Paint.FILTER_BITMAP_FLAG))
  }
  return out
}

internal fun scaled(bitmap:Bitmap,edge:Int):Bitmap {
  val scale=edge.toFloat()/max(bitmap.width,bitmap.height)
  if(scale>=1)return bitmap
  return Bitmap.createScaledBitmap(bitmap,max(1,(bitmap.width*scale).roundToInt()),max(1,(bitmap.height*scale).roundToInt()),true)
}

private lateinit var atlas:ByteArray
internal fun installAtlas(hex:String) {
  if(::atlas.isInitialized)return
  require(hex.length<=1000000)
  val bytes=ByteArray(hex.length/2){hex.substring(2*it,2*it+2).toInt(16).toByte()}
  atlas=InflaterInputStream(bytes.inputStream()).use { it.readBytes() }
}

private fun text(canvas:Canvas,node:JSONObject,paint:Paint) {
  val glyphs=node.getJSONArray("glyphs")
  val scale=node.getDouble("scale").toFloat()
  val color=paint.color
  for(i in 0 until glyphs.length()){
    val g=glyphs.getJSONArray(i)
    val w=g.getInt(1)
    val h=g.getInt(2)
    if(w*h==0)continue
    val x=g.getDouble(3).toFloat()
    val y=g.getDouble(4).toFloat()
    val start=g.getInt(0)
    val data=IntArray(w*h){(color and 0xffffff) or (atlas[start+it].toInt() shl 24)}
    val glyph=Bitmap.createBitmap(data,w,h,Bitmap.Config.ARGB_8888)
    canvas.drawBitmap(glyph,null,RectF(x,y,x+w*scale,y+h*scale),paint)
    glyph.recycle()
  }
}

internal fun render(bitmap:Bitmap,spec:JSONObject,load:((String,Int)->Bitmap)?=null):Bitmap = timed("render") {
  renderInto(bitmap,spec,load,{},null)
}

// Gallery scene export renders the same supported nodes at full canvas resolution.
internal fun renderScene(spec:JSONObject,active:()->Unit,photo:(JSONObject,Canvas,Paint)->Unit):Bitmap = timed("render.scene") {
  renderInto(null,spec,null,active,photo)
}

private fun renderInto(bitmap:Bitmap?,spec:JSONObject,load:((String,Int)->Bitmap)?,active:()->Unit,photo:((JSONObject,Canvas,Paint)->Unit)?):Bitmap {
  val full=photo!=null
  val edge=spec.optInt("edge",800).coerceIn(64,2048)
  val src=bitmap?.let { if (spec.optBoolean("framing") && edge <= 720) it else scaled(it,edge) }
  val recipe=spec.optJSONObject("recipe")
  val nodes=spec.optJSONArray("nodes")
  if(nodes==null) {
    active()
    val base=transform(requireNotNull(src),recipe?.optJSONObject("geometry"))
    val result=grade(base,recipe)
    if(base !== src && base !== result) base.recycle()
    return result
  }
  val w=spec.getInt("width")
  val h=spec.getInt("height")
  val factor=if(full) 1f else edge.toFloat()/max(w,h)
  val out=if(full) Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888)
    else Bitmap.createBitmap(max(1,(w*factor).roundToInt()),max(1,(h*factor).roundToInt()),Bitmap.Config.ARGB_8888)
  val canvas=Canvas(out)
  canvas.scale(out.width.toFloat()/w,out.height.toFloat()/h)
  val paint=Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
  try {
  for(i in 0 until nodes.length()){
    active()
    val n=nodes.getJSONObject(i)
    canvas.save()
    canvas.translate(n.getDouble("x").toFloat(),n.getDouble("y").toFloat())
    val width=n.getInt("width").toFloat()
    val height=n.getInt("height").toFloat()
    if(n.has("rotation")) canvas.rotate(n.getDouble("rotation").toFloat(),width/2,height/2)
    canvas.clipRect(0f,0f,width,height)
    paint.color=Color.parseColor(n.optString("color","#ffffff"))
    paint.alpha=(n.optDouble("opacity",1.0)*255).roundToInt()
    when(n.getString("kind")){
      "rect" -> canvas.drawRect(0f,0f,width,height,paint)
      "text" -> text(canvas,n,paint)
      "texture" -> {
        val seed=n.getInt("seed")
        val scale=n.getDouble("scale")
        val density=n.getDouble("density")*paint.alpha
        val widthPx=max(1,(width*factor).roundToInt())
        val heightPx=max(1,(height*factor).roundToInt())
        val noise=IntArray(widthPx*heightPx){
          if (it and 0x3ffff == 0) active()
          val x=((it%widthPx+.5)/factor/scale).toInt()
          val y=((it/widthPx+.5)/factor/scale).toInt()
          var v=seed xor (x*374761393) xor (y*668265263)
          v=(v xor (v ushr 13))*1274126177
          val alpha=(((v xor (v ushr 16)).toLong() and 0xffffffffL)*density/4294967296.0).roundToInt()
          (alpha shl 24) or 0xffffff
        }
        val grain=Bitmap.createBitmap(noise,widthPx,heightPx,Bitmap.Config.ARGB_8888)
        canvas.drawBitmap(grain,null,RectF(0f,0f,width,height),null)
        grain.recycle()
      }
      "photo" -> {
        active()
        if (photo != null) {
          photo(n,canvas,paint)
          canvas.restore()
          continue
        }
        val params=n.optJSONObject("recipe")
        val input=if(n.has("assetId")) requireNotNull(load)(n.getString("assetId"),edge) else requireNotNull(src)
        val geometry=params?.optJSONObject("geometry")
        val crop=geometry?.optJSONObject("crop")
        // Simple live crops can sample the cached image directly into the clipped cell.
        if (spec.optBoolean("framing") && edge <= 720 && crop!=null && !crop.has("ratio") &&
            geometry.optInt("rotation")==0 && !geometry.optBoolean("flipX") && !geometry.optBoolean("flipY") &&
            colors(params,false,input.height)==null) {
          val dw=width/crop.getDouble("width").toFloat()
          val dh=height/crop.getDouble("height").toFloat()
          val x=-dw*crop.getDouble("x").toFloat()
          val y=-dh*crop.getDouble("y").toFloat()
          canvas.drawBitmap(input,null,RectF(x,y,x+dw,y+dh),paint)
          canvas.restore()
          continue
        }
        val base=transform(input,geometry)
        val layer=grade(base,params)
        if (base !== input && base !== layer) base.recycle()
        active()
        canvas.drawBitmap(layer,null,RectF(0f,0f,width,height),paint)
        if (layer !== input) layer.recycle()
      }
    }
    canvas.restore()
  }
  active()
  return out
  } catch (e: Exception) { out.recycle(); throw e }
}
