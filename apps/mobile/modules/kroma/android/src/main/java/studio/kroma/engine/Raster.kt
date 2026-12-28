package studio.kroma.engine

import android.graphics.*
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import expo.modules.kotlin.AppContext
import org.json.JSONObject
import java.io.File
import java.util.zip.InflaterInputStream
import kotlin.math.*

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

// Bounded Typeface cache for bundled OFL 1.1 assets, Android scalable system faces and local private imports.
private object Fonts {
  private val lock = Any()
  private val cache = object : LinkedHashMap<String, Typeface>(32, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Typeface>?) = size > 32
  }
  private val safeFontId = Regex("^[a-z0-9-]+(\\.(ttf|otf))?$")

  fun clear() {
    synchronized(lock) { cache.clear() }
  }

  private fun asset(app: AppContext?, path: String): Typeface? {
    val assets = app?.reactContext?.assets ?: return null
    return runCatching { Typeface.createFromAsset(assets, path) }.getOrNull()
  }

  private fun styled(base: Typeface, weight: Int, italic: Boolean): Typeface {
    return if (Build.VERSION.SDK_INT >= 28) {
      Typeface.create(base, weight.coerceIn(100, 900), italic)
    } else {
      val style = when {
        weight >= 600 && italic -> Typeface.BOLD_ITALIC
        weight >= 600 -> Typeface.BOLD
        italic -> Typeface.ITALIC
        else -> Typeface.NORMAL
      }
      Typeface.create(base, style)
    }
  }

  fun resolve(app: AppContext?, fontId: String, customFile: String?, weight: Int, italic: Boolean): Typeface {
    val key = "$fontId|${customFile ?: ""}|$weight|$italic"
    synchronized(lock) { cache[key]?.let { return it } }
    val face: Typeface = when (fontId) {
      "custom" -> {
        val loaded = if (customFile != null && safeFontId.matches(customFile) && app != null) {
          val dir = File(app.persistentFilesDirectory, "kroma-fonts")
          val candidates = if (customFile.endsWith(".ttf") || customFile.endsWith(".otf")) {
            listOf(File(dir, customFile))
          } else {
            listOf(File(dir, "$customFile.ttf"), File(dir, "$customFile.otf"))
          }
          val file = candidates.firstOrNull { it.isFile }
          if (file != null) runCatching { Typeface.createFromFile(file) }.getOrNull() else null
        } else null
        val base = loaded ?: asset(app, "fonts/Geist-Regular.ttf") ?: Typeface.SANS_SERIF
        if (weight != 400 || italic) styled(base, weight, italic) else base
      }
      "pixel" -> {
        val base = asset(app, "fonts/GeistPixel-Regular.ttf") ?: Typeface.MONOSPACE
        if (italic || weight >= 600) styled(base, weight, italic) else base
      }
      "geist-light" -> {
        val base = asset(app, "fonts/Geist-Light.ttf") ?: Typeface.SANS_SERIF
        if (italic || weight != 300) styled(base, weight, italic) else base
      }
      "geist-medium" -> {
        val base = asset(app, "fonts/Geist-Medium.ttf") ?: Typeface.SANS_SERIF
        if (italic || weight != 500) styled(base, weight, italic) else base
      }
      "geist-black", "sans-black", "display" -> {
        val base = asset(app, "fonts/Geist-Black.ttf") ?: Typeface.SANS_SERIF
        if (italic || weight != 900) styled(base, weight, italic) else base
      }
      "sans-condensed", "bebasneue" -> {
        styled(Typeface.create("sans-serif-condensed", Typeface.NORMAL), max(weight, 700), italic)
      }
      "instrument-regular", "serif", "dmserifdisplay" -> {
        val path = if (italic) "fonts/InstrumentSerif-Italic.ttf" else "fonts/InstrumentSerif-Regular.ttf"
        val base = asset(app, path) ?: Typeface.SERIF
        if (weight >= 600) styled(base, weight, italic) else base
      }
      "serif-classic" -> styled(Typeface.SERIF, weight, italic)
      "mono" -> {
        val path = if (weight >= 600) "fonts/IBMPlexMono-Bold.ttf" else "fonts/IBMPlexMono-Regular.ttf"
        val base = asset(app, path) ?: Typeface.MONOSPACE
        if (italic) styled(base, weight, true) else base
      }
      "mono-bold" -> {
        val base = asset(app, "fonts/IBMPlexMono-Bold.ttf") ?: Typeface.MONOSPACE
        if (italic) styled(base, max(weight, 700), true) else base
      }
      "cursive", "signature" -> styled(Typeface.create("cursive", Typeface.NORMAL), weight, italic)
      else -> {
        val path = when {
          italic && weight >= 600 -> "fonts/Geist-BoldItalic.ttf"
          italic -> "fonts/Geist-Italic.ttf"
          weight >= 850 -> "fonts/Geist-Black.ttf"
          weight >= 700 -> "fonts/Geist-Bold.ttf"
          weight >= 600 -> "fonts/Geist-SemiBold.ttf"
          weight >= 500 -> "fonts/Geist-Medium.ttf"
          weight <= 320 -> "fonts/Geist-Light.ttf"
          else -> "fonts/Geist-Regular.ttf"
        }
        val base = asset(app, path) ?: Typeface.SANS_SERIF
        if (italic && path == "fonts/Geist-Regular.ttf") styled(base, weight, true) else base
      }
    }
    synchronized(lock) { cache[key] = face }
    return face
  }
}

internal fun clearFonts() = Fonts.clear()

// Same linear-light order as photo/colour.ts. Tabulate the luminance curve once per adjustment.
// Workers never share the temporary pixel buffer with a displayed bitmap.
private val scratch = ThreadLocal<IntArray>()
internal fun clearScratch() {
  scratch.remove()
}

internal fun hasSpatialDetail(recipe: JSONObject?): Boolean {
  val d = recipe?.optJSONObject("detail") ?: return false
  return d.number("denoise") > 0.0 ||
    d.number("sharpen") != 0.0 ||
    d.number("clarity") != 0.0 ||
    d.number("texture") != 0.0
}

internal fun canUseGpuGrade(recipe: JSONObject?): Boolean {
  if (recipe == null) return true
  return !recipe.has("curves") &&
    !recipe.has("mixer") &&
    !recipe.has("grading") &&
    !hasSpatialDetail(recipe)
}

// Separable box blur on a single linear-light float plane (horizontal + vertical passes).
private fun boxBlur(src: FloatArray, tmp: FloatArray, dst: FloatArray, w: Int, h: Int, r: Int, active: () -> Unit) {
  val span = (2 * r + 1).toFloat()
  for (y in 0 until h) {
    if ((y and 31) == 0) active()
    val row = y * w
    var acc = 0f
    for (k in -r..r) acc += src[row + k.coerceIn(0, w - 1)]
    for (x in 0 until w) {
      tmp[row + x] = acc / span
      val outX = (x - r).coerceIn(0, w - 1)
      val inX = (x + r + 1).coerceIn(0, w - 1)
      acc += src[row + inX] - src[row + outX]
    }
  }
  for (x in 0 until w) {
    if ((x and 63) == 0) active()
    var acc = 0f
    for (k in -r..r) acc += tmp[k.coerceIn(0, h - 1) * w + x]
    for (y in 0 until h) {
      dst[y * w + x] = acc / span
      val outY = (y - r).coerceIn(0, h - 1)
      val inY = (y + r + 1).coerceIn(0, h - 1)
      acc += tmp[inY * w + x] - tmp[outY * w + x]
    }
  }
}

// Deterministic non-generative local enhancement (linear-light edge-preserving denoise + bounded unsharp bands).
internal fun enhanceDetail(bitmap: Bitmap, recipe: JSONObject?, active: () -> Unit): Bitmap {
  if (!hasSpatialDetail(recipe)) return bitmap
  val w = bitmap.width
  val h = bitmap.height
  val radius = (min(w, h) / 64).coerceIn(4, 12)
  // Each blur sample can also depend on one neighbouring denoise row.
  val halo = radius + 1
  val rows = max(32, 262144 / w)
  val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
  out.setPremultiplied(bitmap.isPremultiplied)
  try {
    for (y in 0 until h step rows) {
      active()
      val top = max(0, y - halo)
      val end = min(h, y + rows)
      val height = min(h, end + halo) - top
      val pixels = IntArray(w * height)
      bitmap.getPixels(pixels, 0, w, 0, top, w, height)
      enhanceRows(pixels, w, height, radius, recipe!!, active)
      out.setPixels(pixels, (y - top) * w, w, 0, y, w, end - y)
    }
    return out
  } catch (e: Exception) {
    out.recycle()
    throw e
  }
}

private fun enhanceRows(pixels: IntArray, w: Int, h: Int, radius: Int, recipe: JSONObject, active: () -> Unit) {
  val d = recipe.getJSONObject("detail")
  val denoise = d.number("denoise").coerceIn(0.0, 1.0).toFloat()
  val sharpen = d.number("sharpen").coerceIn(0.0, 1.0).toFloat()
  val texture = d.number("texture").coerceIn(-1.0, 1.0).toFloat()
  val clarity = d.number("clarity").coerceIn(-1.0, 1.0).toFloat()
  val count = pixels.size
  var rPlane = FloatArray(count)
  var gPlane = FloatArray(count)
  var bPlane = FloatArray(count)
  for (i in 0 until count) {
    val v = pixels[i]
    rPlane[i] = linear[(v ushr 16) and 255].toFloat()
    gPlane[i] = linear[(v ushr 8) and 255].toFloat()
    bPlane[i] = linear[v and 255].toFloat()
  }

  if (denoise > 0f) {
    val nr = FloatArray(count)
    val ng = FloatArray(count)
    val nb = FloatArray(count)
    val sigma = 0.06f + 0.14f * denoise
    val inv2Sigma2 = 1f / (2f * sigma * sigma)
    for (y in 0 until h) {
      if ((y and 15) == 0) active()
      for (x in 0 until w) {
        val c = y * w + x
        val cr = rPlane[c]; val cg = gPlane[c]; val cb = bPlane[c]
        var sr = 0f; var sg = 0f; var sb = 0f; var sw = 0f
        for (dy in -1..1) {
          val ny = (y + dy).coerceIn(0, h - 1) * w
          for (dx in -1..1) {
            val k = ny + (x + dx).coerceIn(0, w - 1)
            val dr = rPlane[k] - cr; val dg = gPlane[k] - cg; val db = bPlane[k] - cb
            val dist2 = dr * dr + dg * dg + db * db
            val spatial = if (dx == 0 && dy == 0) 1f else if (dx == 0 || dy == 0) 0.5f else 0.25f
            val weight = spatial * exp((-dist2 * inv2Sigma2).toDouble()).toFloat()
            sr += rPlane[k] * weight; sg += gPlane[k] * weight; sb += bPlane[k] * weight
            sw += weight
          }
        }
        val inv = 1f / sw
        nr[c] = cr + (sr * inv - cr) * denoise
        ng[c] = cg + (sg * inv - cg) * denoise
        nb[c] = cb + (sb * inv - cb) * denoise
      }
    }
    rPlane = nr; gPlane = ng; bPlane = nb
  }

  if (sharpen != 0f || texture != 0f || clarity != 0f) {
    val luma = FloatArray(count) { 0.2126f * rPlane[it] + 0.7152f * gPlane[it] + 0.0722f * bPlane[it] }
    val tmp = FloatArray(count)
    val blur = FloatArray(count)
    val delta = FloatArray(count)

    fun addBand(radius: Int, amount: Float, midtoneOnly: Boolean) {
      if (amount == 0f) return
      boxBlur(luma, tmp, blur, w, h, radius, active)
      for (i in 0 until count) {
        val diff = (luma[i] - blur[i]).coerceIn(-0.25f, 0.25f)
        val mask = if (midtoneOnly) {
          val y = luma[i].coerceIn(0f, 1f)
          4f * y * (1f - y)
        } else 1f
        delta[i] += diff * amount * mask
      }
    }

    addBand(1, sharpen * 0.75f, false)
    addBand(3, texture * 0.45f, false)
    addBand(radius, clarity * 0.4f, true)

    for (i in 0 until count) {
      val dY = delta[i]
      if (dY == 0f) continue
      rPlane[i] = (rPlane[i] + dY).coerceIn(0f, 1f)
      gPlane[i] = (gPlane[i] + dY).coerceIn(0f, 1f)
      bPlane[i] = (bPlane[i] + dY).coerceIn(0f, 1f)
    }
  }

  for (i in 0 until count) {
    val alpha = pixels[i] ushr 24
    pixels[i] = Color.argb(
      alpha,
      channel(rPlane[i].toDouble()),
      channel(gPlane[i].toDouble()),
      channel(bPlane[i].toDouble()),
    )
  }
}

private fun grade(bitmap:Bitmap, recipe:JSONObject?, active: () -> Unit = {}):Bitmap {
  val enhanced = enhanceDetail(bitmap, recipe, active)
  val apply = colors(recipe, false, enhanced.height)
  if (apply == null) return enhanced
  val w=enhanced.width
  val h=enhanced.height
  val count = w * h
  val pixels=if (count <= 800 * 800) {
    scratch.get()?.takeIf { it.size == count } ?: IntArray(count).also { scratch.set(it) }
  } else IntArray(count)
  enhanced.getPixels(pixels,0,w,0,0,w,h)
  if (enhanced !== bitmap) enhanced.recycle()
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

private fun parseColorSafe(hex: String?, fallback: Int = Color.WHITE): Int {
  if (hex.isNullOrEmpty()) return fallback
  return runCatching { Color.parseColor(hex) }.getOrDefault(fallback)
}

private fun legacyGlyphText(canvas:Canvas,node:JSONObject,paint:Paint) {
  if (!::atlas.isInitialized || !node.has("glyphs")) return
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

private fun buildStaticLayout(text: String, paint: TextPaint, width: Int, align: Layout.Alignment, lineHeight: Float): StaticLayout {
  return StaticLayout.Builder.obtain(text, 0, text.length, paint, max(1, width))
    .setAlignment(align)
    .setLineSpacing(0f, lineHeight)
    .setIncludePad(false)
    .build()
}

// Vector typography renderer: crisp outlines at any preview zoom or 4K export resolution,
// with unclipped shadows, fit-to-text backgrounds, strokes, underline and full Unicode support.
private fun drawVectorText(canvas: Canvas, app: AppContext?, node: JSONObject, width: Float, paint: Paint) {
  val fontId = node.optString("font", "sans")
  val bg = node.optJSONObject("background")?.takeIf { it.optBoolean("enabled", true) }
  val shadow = node.optJSONObject("shadow")?.takeIf { it.optBoolean("enabled", true) }
  val stroke = node.optJSONObject("stroke")?.takeIf { it.optBoolean("enabled", true) && it.optDouble("width", 0.0) > 0.0 }
  if (!node.has("text") || (fontId == "signature" && node.has("glyphs") && bg == null && shadow == null && stroke == null)) {
    legacyGlyphText(canvas, node, paint)
    return
  }
  val rawText = node.optString("text", "")
  if (rawText.isEmpty()) return
  val transformed = when (node.optString("transform", "none")) {
    "uppercase" -> rawText.uppercase()
    "lowercase" -> rawText.lowercase()
    else -> rawText
  }
  val size = node.optDouble("size", 48.0).toFloat().coerceIn(8f, 512f)
  val defaultWeight = if (fontId == "display" || fontId == "geist-black" || fontId == "sans-black" || fontId == "bebasneue") 800 else 400
  val weight = when (val raw = node.opt("weight")) {
    is Number -> raw.toInt().coerceIn(100, 900)
    is String -> when (raw) {
      "light" -> 300
      "normal" -> 400
      "medium" -> 500
      "semibold" -> 600
      "bold" -> 700
      "black" -> 900
      else -> defaultWeight
    }
    else -> defaultWeight
  }
  val italic = node.optBoolean("italic", false)
  val underline = node.optBoolean("underline", false)
  val tracking = node.optDouble("tracking", 0.0).toFloat()
  val lineHeight = node.optDouble("lineHeight", 1.15).toFloat().coerceIn(0.6f, 3f)
  val align = when (node.optString("align", "left")) {
    "center" -> Layout.Alignment.ALIGN_CENTER
    "right" -> Layout.Alignment.ALIGN_OPPOSITE
    else -> Layout.Alignment.ALIGN_NORMAL
  }
  val baseAlpha = (node.optDouble("opacity", 1.0) * 255.0).roundToInt().coerceIn(0, 255)
  val fillColor = parseColorSafe(node.optString("color", "#ffffff"), Color.WHITE)
  val customFont = if (node.has("customFont") && !node.isNull("customFont")) node.optString("customFont") else null

  val tp = TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG or Paint.LINEAR_TEXT_FLAG).apply {
    textSize = size
    typeface = Fonts.resolve(app, fontId, customFont, weight, italic)
    if (tracking != 0f && size > 0f) letterSpacing = tracking / size
    isUnderlineText = underline
    color = fillColor
    alpha = baseAlpha
  }

  val layout = buildStaticLayout(transformed, tp, max(1, width.roundToInt()), align, lineHeight)

  // 1. Optional fit-to-text rounded background behind shadow & text.
  if (bg != null) {
    var minL = Float.MAX_VALUE
    var maxR = 0f
    for (line in 0 until layout.lineCount) {
      minL = min(minL, layout.getLineLeft(line))
      maxR = max(maxR, layout.getLineRight(line))
    }
    if (minL < maxR) {
      val padX = bg.optDouble("paddingX", 16.0).toFloat()
      val padY = bg.optDouble("paddingY", 10.0).toFloat()
      val rad = bg.optDouble("radius", 8.0).toFloat().coerceAtLeast(0f)
      val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        color = parseColorSafe(bg.optString("color", "#000000"), Color.BLACK)
        alpha = (bg.optDouble("opacity", 0.72) * baseAlpha).roundToInt().coerceIn(0, 255)
      }
      canvas.drawRoundRect(RectF(minL - padX, -padY, maxR + padX, layout.height + padY), rad, rad, bgPaint)
    }
  }

  // 2. Optional drop shadow (unclipped, rendered via BlurMaskFilter for reliable software & export fidelity).
  if (shadow != null) {
    val sx = shadow.optDouble("offsetX", 0.0).toFloat()
    val sy = shadow.optDouble("offsetY", 6.0).toFloat()
    val blur = shadow.optDouble("blur", 12.0).toFloat().coerceAtLeast(0f)
    val shadowPaint = TextPaint(tp).apply {
      color = parseColorSafe(shadow.optString("color", "#000000"), Color.BLACK)
      alpha = (shadow.optDouble("opacity", 0.55) * baseAlpha).roundToInt().coerceIn(0, 255)
      if (blur > 0.25f) maskFilter = BlurMaskFilter(blur, BlurMaskFilter.Blur.NORMAL)
    }
    val shadowLayout = buildStaticLayout(transformed, shadowPaint, max(1, width.roundToInt()), align, lineHeight)
    canvas.save()
    canvas.translate(sx, sy)
    shadowLayout.draw(canvas)
    canvas.restore()
  }

  // 3. Optional outer stroke drawn behind fill so letterforms stay crisp.
  if (stroke != null) {
    val sw = stroke.optDouble("width", 2.0).toFloat().coerceAtLeast(0.5f)
    val strokePaint = TextPaint(tp).apply {
      style = Paint.Style.STROKE
      strokeWidth = sw * 2f
      strokeJoin = Paint.Join.ROUND
      strokeCap = Paint.Cap.ROUND
      color = parseColorSafe(stroke.optString("color", "#000000"), Color.BLACK)
      alpha = (stroke.optDouble("opacity", 1.0) * baseAlpha).roundToInt().coerceIn(0, 255)
    }
    val strokeLayout = buildStaticLayout(transformed, strokePaint, max(1, width.roundToInt()), align, lineHeight)
    strokeLayout.draw(canvas)
  }

  // 4. Crisp text fill.
  layout.draw(canvas)
}

private fun shapePath(kind: String, width: Float, height: Float, radius: Float): Path {
  val path = Path()
  when (kind) {
    "rounded" -> {
      val r = radius.coerceIn(0f, min(width, height) / 2f)
      path.addRoundRect(RectF(0f, 0f, width, height), r, r, Path.Direction.CW)
    }
    "ellipse" -> path.addOval(RectF(0f, 0f, width, height), Path.Direction.CW)
    "triangle" -> {
      path.moveTo(width / 2f, 0f)
      path.lineTo(width, height)
      path.lineTo(0f, height)
      path.close()
    }
    "line" -> {
      val thickness = max(2f, min(height, width * 0.08f))
      val top = (height - thickness) / 2f
      path.addRoundRect(RectF(0f, top, width, top + thickness), thickness / 2f, thickness / 2f, Path.Direction.CW)
    }
    "arrow" -> {
      val headW = min(width * 0.42f, height * 0.85f)
      val shaftH = max(2f, height * 0.28f)
      val shaftTop = (height - shaftH) / 2f
      val shaftEnd = max(0f, width - headW)
      path.moveTo(0f, shaftTop)
      path.lineTo(shaftEnd, shaftTop)
      path.lineTo(shaftEnd, 0f)
      path.lineTo(width, height / 2f)
      path.lineTo(shaftEnd, height)
      path.lineTo(shaftEnd, shaftTop + shaftH)
      path.lineTo(0f, shaftTop + shaftH)
      path.close()
    }
    else -> path.addRect(0f, 0f, width, height, Path.Direction.CW)
  }
  return path
}

private fun drawShape(canvas: Canvas, node: JSONObject, kind: String, width: Float, height: Float) {
  val baseAlpha = (node.optDouble("opacity", 1.0) * 255.0).roundToInt().coerceIn(0, 255)
  val fillOpacity = node.optDouble("fillOpacity", 1.0).coerceIn(0.0, 1.0)
  val radius = node.optDouble("radius", if (kind == "rounded") min(width, height) * 0.16 else 0.0).toFloat()
  val strokeWidth = node.optDouble("strokeWidth", 0.0).toFloat().coerceAtLeast(0f)
  val strokeColorHex = if (node.has("strokeColor") && !node.isNull("strokeColor")) node.optString("strokeColor") else null
  val shadow = node.optJSONObject("shadow")?.takeIf { it.optBoolean("enabled", true) }
  val path = shapePath(kind, width, height, radius)

  if (shadow != null) {
    val sx = shadow.optDouble("offsetX", 0.0).toFloat()
    val sy = shadow.optDouble("offsetY", 6.0).toFloat()
    val blur = shadow.optDouble("blur", 12.0).toFloat().coerceAtLeast(0f)
    val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = if (fillOpacity > 0.0) Paint.Style.FILL else Paint.Style.STROKE
      if (fillOpacity <= 0.0) this.strokeWidth = max(2f, strokeWidth)
      color = parseColorSafe(shadow.optString("color", "#000000"), Color.BLACK)
      alpha = (shadow.optDouble("opacity", 0.5) * baseAlpha).roundToInt().coerceIn(0, 255)
      if (blur > 0.25f) maskFilter = BlurMaskFilter(blur, BlurMaskFilter.Blur.NORMAL)
    }
    canvas.save()
    canvas.translate(sx, sy)
    canvas.drawPath(path, shadowPaint)
    canvas.restore()
  }

  if (fillOpacity > 0.0) {
    val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      color = parseColorSafe(node.optString("color", "#ffffff"), Color.WHITE)
      alpha = (fillOpacity * baseAlpha).roundToInt().coerceIn(0, 255)
    }
    canvas.drawPath(path, fillPaint)
  }

  if (strokeWidth > 0f && !strokeColorHex.isNullOrEmpty()) {
    val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      this.strokeWidth = strokeWidth
      strokeJoin = Paint.Join.ROUND
      color = parseColorSafe(strokeColorHex, Color.WHITE)
      alpha = baseAlpha
    }
    canvas.drawPath(path, strokePaint)
  }
}

internal fun render(app: AppContext?, bitmap:Bitmap,spec:JSONObject,load:((String,Int)->Bitmap)?=null):Bitmap = timed("render") {
  renderInto(app, bitmap, spec, 0, 0, load, {}, null)
}

// Gallery scene export renders all supported nodes directly at target output resolution (up to 4K / 12 MP).
internal fun renderScene(
  app: AppContext,
  spec: JSONObject,
  targetW: Int,
  targetH: Int,
  active: () -> Unit,
  photo: (JSONObject, Canvas, Paint) -> Unit,
): Bitmap = timed("render.scene") {
  renderInto(app, null, spec, targetW, targetH, null, active, photo)
}

private fun renderInto(
  app: AppContext?,
  bitmap: Bitmap?,
  spec: JSONObject,
  targetW: Int,
  targetH: Int,
  load: ((String, Int) -> Bitmap)?,
  active: () -> Unit,
  photo: ((JSONObject, Canvas, Paint) -> Unit)?,
): Bitmap {
  val full = photo != null
  val edge = spec.optInt("edge", 800).coerceIn(64, 2048)
  val src = bitmap?.let { if (spec.optBoolean("framing") && edge <= 720) it else scaled(it, edge) }
  val recipe = spec.optJSONObject("recipe")
  val nodes = spec.optJSONArray("nodes")
  if (nodes == null) {
    active()
    val base = transform(requireNotNull(src), recipe?.optJSONObject("geometry"))
    val result = grade(base, recipe, active)
    if (base !== src && base !== result) base.recycle()
    return result
  }
  val w = spec.getInt("width")
  val h = spec.getInt("height")
  val outW = if (full && targetW > 0) targetW else if (full) w else max(1, (w * edge.toFloat() / max(w, h)).roundToInt())
  val outH = if (full && targetH > 0) targetH else if (full) h else max(1, (h * edge.toFloat() / max(w, h)).roundToInt())
  val factor = max(outW.toFloat() / w, outH.toFloat() / h)
  val tx = (outW - w * factor) / 2f
  val ty = (outH - h * factor) / 2f
  val out = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(out)
  canvas.translate(tx, ty)
  canvas.scale(factor, factor)
  val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
  try {
    for (i in 0 until nodes.length()) {
      active()
      val n = nodes.getJSONObject(i)
      val kind = n.getString("kind")
      canvas.save()
      canvas.translate(n.getDouble("x").toFloat(), n.getDouble("y").toFloat())
      val width = n.getInt("width").toFloat()
      val height = n.getInt("height").toFloat()
      if (n.has("rotation")) canvas.rotate(n.getDouble("rotation").toFloat(), width / 2f, height / 2f)
      paint.color = parseColorSafe(n.optString("color", "#ffffff"), Color.WHITE)
      paint.alpha = (n.optDouble("opacity", 1.0) * 255).roundToInt().coerceIn(0, 255)
      when (kind) {
        "rect", "rounded", "ellipse", "triangle", "line", "arrow" -> {
          drawShape(canvas, n, kind, width, height)
        }
        "text" -> {
          drawVectorText(canvas, app, n, width, paint)
        }
        "texture" -> {
          canvas.clipRect(0f, 0f, width, height)
          val seed = n.getInt("seed")
          val scale = n.getDouble("scale")
          val density = n.getDouble("density") * paint.alpha
          val widthPx = max(1, (width * factor).roundToInt())
          val heightPx = max(1, (height * factor).roundToInt())
          val noise = IntArray(widthPx * heightPx) {
            if (it and 0x3ffff == 0) active()
            val x = ((it % widthPx + .5) / factor / scale).toInt()
            val y = ((it / widthPx + .5) / factor / scale).toInt()
            var v = seed xor (x * 374761393) xor (y * 668265263)
            v = (v xor (v ushr 13)) * 1274126177
            val alpha = (((v xor (v ushr 16)).toLong() and 0xffffffffL) * density / 4294967296.0).roundToInt()
            (alpha shl 24) or 0xffffff
          }
          val grain = Bitmap.createBitmap(noise, widthPx, heightPx, Bitmap.Config.ARGB_8888)
          canvas.drawBitmap(grain, null, RectF(0f, 0f, width, height), null)
          grain.recycle()
        }
        "photo" -> {
          canvas.clipRect(0f, 0f, width, height)
          active()
          if (photo != null) {
            photo(n, canvas, paint)
            canvas.restore()
            continue
          }
          val params = n.optJSONObject("recipe")
          val input = if (n.has("assetId")) requireNotNull(load)(n.getString("assetId"), edge) else requireNotNull(src)
          val geometry = params?.optJSONObject("geometry")
          val crop = geometry?.optJSONObject("crop")
          // Simple live crops can sample the cached image directly into the clipped cell.
          if (spec.optBoolean("framing") && edge <= 720 && crop != null && !crop.has("ratio") &&
            geometry.optInt("rotation") == 0 && !geometry.optBoolean("flipX") && !geometry.optBoolean("flipY") &&
            colors(params, false, input.height) == null && !hasSpatialDetail(params)
          ) {
            val dw = width / crop.getDouble("width").toFloat()
            val dh = height / crop.getDouble("height").toFloat()
            val x = -dw * crop.getDouble("x").toFloat()
            val y = -dh * crop.getDouble("y").toFloat()
            canvas.drawBitmap(input, null, RectF(x, y, x + dw, y + dh), paint)
            canvas.restore()
            continue
          }
          val base = transform(input, geometry)
          val layer = grade(base, params, active)
          if (base !== input && base !== layer) base.recycle()
          active()
          canvas.drawBitmap(layer, null, RectF(0f, 0f, width, height), paint)
          if (layer !== input) layer.recycle()
        }
      }
      canvas.restore()
    }
    active()
    return out
  } catch (e: Exception) {
    out.recycle()
    throw e
  }
}
