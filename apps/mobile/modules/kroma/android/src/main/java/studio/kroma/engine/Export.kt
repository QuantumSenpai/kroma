package studio.kroma.engine

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import expo.modules.kotlin.AppContext
import org.json.JSONObject
import java.io.DataOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.util.UUID
import java.util.zip.CRC32
import java.util.zip.Deflater
import kotlin.math.*

private fun original(app: AppContext, spec: JSONObject, forCanvas: Boolean = false): Bitmap? {
  val data = verified(app, spec.getString("file"), spec.getInt("size"), spec.getString("digest"))
  // Legacy TIFF orientation and profile handling belong to the CPU reference.
  if (png(data, false) == null) return null
  val header = ByteBuffer.wrap(data)
  val width = header.getInt(16)
  val height = header.getInt(20)
  require(width in 1..8192 && height in 1..8192 && width * height <= 12000000)
  return timed("export.decode") {
    BitmapFactory.decodeByteArray(data, 0, data.size, BitmapFactory.Options().apply {
      inMutable = true
      inScaled = false
      inPremultiplied = forCanvas
      inPreferredConfig = Bitmap.Config.ARGB_8888
    })
  }
}

private fun DataOutputStream.chunk(tag: String, data: ByteArray, count: Int = data.size) {
  val type = tag.toByteArray(Charsets.US_ASCII)
  writeInt(count)
  write(type)
  write(data, 0, count)
  writeInt(CRC32().apply { update(type); update(data, 0, count) }.value.toInt())
}

// Stream lossless sRGB PNG rows using fast deflate. Shared by Export and JPEG/WebP import normalization.
internal fun writePng(
  out: DataOutputStream,
  image: Bitmap,
  apply: ((IntArray, Int, Int) -> Unit)?,
  active: () -> Unit,
  rgbOnly: Boolean = false,
) {
  val w = image.width
  val h = image.height
  val channels = if (rgbOnly) 3 else 4
  out.writeLong(-8552249625308161526L)
  out.chunk("IHDR", ByteBuffer.allocate(13).putInt(w).putInt(h).put(8).put(if (rgbOnly) 2 else 6).array())
  out.chunk("sRGB", byteArrayOf(0))
  val zip = Deflater(Deflater.BEST_SPEED)
  val compressed = ByteArray(65536)
  val rows = ByteArray((channels * w + 1) * 32)
  try {
    stripes(image, apply, active) { pixels, _, n ->
      var offset = 0
      for (y in 0 until n) {
        rows[offset++] = 0
        val rowStart = y * w
        if (rgbOnly) {
          for (x in 0 until w) {
            val v = pixels[rowStart + x]
            rows[offset++] = (v ushr 16).toByte()
            rows[offset++] = (v ushr 8).toByte()
            rows[offset++] = v.toByte()
          }
        } else {
          for (x in 0 until w) {
            val v = pixels[rowStart + x]
            rows[offset++] = (v ushr 16).toByte()
            rows[offset++] = (v ushr 8).toByte()
            rows[offset++] = v.toByte()
            rows[offset++] = (v ushr 24).toByte()
          }
        }
      }
      timed("export.deflate") {
        zip.setInput(rows, 0, offset)
        while (!zip.needsInput()) {
          val count = zip.deflate(compressed)
          if (count > 0) out.chunk("IDAT", compressed, count)
        }
      }
    }
    zip.finish()
    while (!zip.finished()) {
      val n = zip.deflate(compressed)
      if (n > 0) out.chunk("IDAT", compressed, n)
    }
    out.chunk("IEND", byteArrayOf())
  } finally { zip.end() }
}

private inline fun stripes(
  image: Bitmap,
  noinline apply: ((IntArray, Int, Int) -> Unit)?,
  active: () -> Unit,
  consume: (IntArray, Int, Int) -> Unit,
) {
  val w = image.width
  val pixels = IntArray(w * 32)
  for (y in 0 until image.height step 32) {
    active()
    val n = minOf(32, image.height - y)
    val slice = if (n == 32) pixels else IntArray(w * n)
    timed("export.pixels") {
      image.getPixels(slice, 0, w, 0, y, w, n)
      apply?.invoke(slice, w, y)
    }
    consume(slice, y, n)
  }
}

// Use integer texel copies only. Fractional crops require the reference sampler.
private fun transformExact(src: Bitmap, g: JSONObject, active: () -> Unit): Bitmap? {
  val crop = g.optJSONObject("crop")
  val sw = src.width
  val sh = src.height
  val bw = (crop?.optDouble("width", 1.0) ?: 1.0) * sw
  val bh = (crop?.optDouble("height", 1.0) ?: 1.0) * sh
  val ratio = crop?.optDouble("ratio", 0.0) ?: 0.0
  val w = if (ratio > 0) min(bw, bh * ratio) else bw
  val h = if (ratio > 0) w / ratio else bh
  val left = (crop?.optDouble("x", 0.0) ?: 0.0) * sw + (bw - w) / 2
  val top = (crop?.optDouble("y", 0.0) ?: 0.0) * sh + (bh - h) / 2
  if (listOf(w,h,left,top).any { it != floor(it) } || w < 1 || h < 1 ||
      left < 0 || top < 0 || left+w > sw || top+h > sh) return null
  val turns = (g.optInt("rotation") / 90).mod(4)
  val swap = turns % 2 == 1
  val flipX = g.optBoolean("flipX") xor (turns >= 2)
  val flipY = g.optBoolean("flipY") xor (turns == 1 || turns == 2)
  val width = w.toInt()
  val height = h.toInt()
  val out = Bitmap.createBitmap(if (swap) height else width, if (swap) width else height, Bitmap.Config.ARGB_8888)
  out.setPremultiplied(false)
  val input = IntArray(width * 32)
  val output = IntArray(width * 32)
  try {
    for (y in 0 until height step 32) {
      active()
      val n = min(32, height-y)
      src.getPixels(input,0,width,left.toInt(),top.toInt()+y,width,n)
      for (j in 0 until n) for (i in 0 until width) {
        val x = if (flipX) width-1-i else i
        val row = if (flipY) n-1-j else j
        output[if (swap) x*n+row else row*width+x] = input[j*width+i]
      }
      val offset = if (flipY) height-y-n else y
      if (swap) out.setPixels(output,0,n,offset,0,n,width)
      else out.setPixels(output,0,width,0,offset,width,n)
    }
    return out
  } catch (e: Exception) { out.recycle(); throw e }
}

private fun coverResize(src: Bitmap, outW: Int, outH: Int, active: () -> Unit): Bitmap {
  val sw = src.width
  val sh = src.height
  val scale = min(sw.toDouble() / outW, sh.toDouble() / outH)
  val samples = ceil(scale).toInt()
  val out = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
  out.setPremultiplied(false)
  val rows = IntArray(sw * (samples+2))
  val line = IntArray(outW)
  fun code(value: Double) = (255*encodedChannel(value)).roundToInt()
  try {
    for (y in 0 until outH) {
      active()
      val cy = (y - outH * .5) * scale + (sh-1)*.5
      val start = floor(cy).toInt().coerceIn(0,sh-1)
      src.getPixels(rows,0,sw,0,start,sw,min(sh-start,samples+2))
      for (x in 0 until outW) {
        var r=0.0
        var g=0.0
        var b=0.0
        var a=0.0
        for (j in 0 until samples) for (i in 0 until samples) {
          val px = (x + (i+.5)/samples - outW*.5)*scale + (sw-1)*.5
          val py = (y + (j+.5)/samples - outH*.5)*scale + (sh-1)*.5
          val left = floor(px).toInt()
          val top = floor(py).toInt()
          val fx = px-left
          val fy = py-top
          for (dy in 0..1) for (dx in 0..1) {
            val weight = (if (dx==1) fx else 1-fx)*(if (dy==1) fy else 1-fy)
            if (weight == 0.0) continue
            val v = rows[((top+dy).coerceIn(0,sh-1)-start)*sw+(left+dx).coerceIn(0,sw-1)]
            val alpha = weight*(v ushr 24)/255
            a += alpha
            r += alpha*linear[(v ushr 16) and 255]
            g += alpha*linear[(v ushr 8) and 255]
            b += alpha*linear[v and 255]
          }
        }
        val alpha = (255*(a/(samples*samples))).roundToInt().coerceIn(0,255)
        line[x] = if (a == 0.0) 0 else android.graphics.Color.argb(alpha,code(r/a),code(g/a),code(b/a))
      }
      out.setPixels(line,0,outW,0,y,outW,1)
    }
    return out
  } catch (e: Exception) { out.recycle(); throw e }
}

private fun writeGallery(
  file: File,
  image: Bitmap,
  apply: ((IntArray, Int, Int) -> Unit)?,
  active: () -> Unit,
  quality: Int = 95,
): Boolean {
  active()
  check(file.createNewFile())
  file.outputStream().buffered(131072).use { out ->
    if (file.extension == "png") {
      writePng(DataOutputStream(out), image, apply, active)
    } else {
      stripes(image, apply, active) { pixels,y,n ->
        for (v in pixels) if ((v ushr 24) != 255) return false
        if (apply != null) image.setPixels(pixels,0,image.width,0,y,image.width,n)
      }
      active()
      image.setHasAlpha(false)
      val codec = when {
        file.extension == "jpg" -> Bitmap.CompressFormat.JPEG
        Build.VERSION.SDK_INT >= 30 -> Bitmap.CompressFormat.WEBP_LOSSY
        else -> @Suppress("DEPRECATION") Bitmap.CompressFormat.WEBP
      }
      timed("export.codec") { check(image.compress(codec, quality.coerceIn(50, 100), out)) }
    }
    timed("export.flush") { out.flush() }
  }
  active()
  require(file.length() in 1L..50331648L)
  val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeFile(file.path, bounds)
  check(bounds.outWidth == image.width && bounds.outHeight == image.height)
  check(bounds.outMimeType == if (file.extension == "jpg") "image/jpeg" else "image/" + file.extension)
  return true
}

private class ReferenceRequired : Exception()

internal fun exportScene(app: AppContext, spec: JSONObject, id: String, name: String, cancelled: () -> Boolean): Boolean {
  require(UUID.fromString(id).toString() == id)
  require(name.matches(Regex("Kroma-[a-zA-Z0-9-]+[.](png|jpg|webp)")))
  val dir = File(app.cacheDirectory, "kroma-gallery-$id")
  val file = File(dir, name)
  require(dir.isDirectory && dir.canonicalFile == File(app.cacheDirectory.canonicalFile, dir.name))
  fun active() { check(!cancelled()) }
  active()
  val w = spec.getInt("width")
  val h = spec.getInt("height")
  require(w in 1..8192 && h in 1..8192 && w.toLong()*h <= 12000000L)
  val targetW = spec.optInt("targetWidth", w)
  val targetH = spec.optInt("targetHeight", h)
  require(targetW in 1..8192 && targetH in 1..8192 && targetW.toLong()*targetH <= 12000000L)
  val quality = (spec.optDouble("quality", 0.95) * 100).roundToInt().coerceIn(50, 100)
  val sources = spec.getJSONObject("sources")
  var working: Bitmap? = null
  try {
    // Render directly at targetW x targetH so original photos stay crisp and vector text/shapes
    // rasterize at full final output resolution without ever stretching a smaller bitmap.
    working = renderScene(app, spec, targetW, targetH, ::active) { node, canvas, paint ->
      val source = sources.getJSONObject(node.optString("assetId", spec.getString("assetId")))
      val input = original(app, source, forCanvas = true) ?: throw ReferenceRequired()
      var layer = input
      try {
        val recipe = node.optJSONObject("recipe")
        layer = transform(input, recipe?.optJSONObject("geometry"))
        if (layer !== input) input.recycle()
        if (hasSpatialDetail(recipe)) {
          val enhanced = enhanceDetail(layer, recipe, ::active)
          if (enhanced !== layer) {
            if (layer !== input) layer.recycle()
            layer = enhanced
          }
        }
        val apply = colors(recipe, true, layer.height)
        if (apply != null) stripes(layer, apply, ::active) { pixels, y, count ->
          layer.setPixels(pixels, 0, layer.width, 0, y, layer.width, count)
        }
        active()
        canvas.drawBitmap(layer, null, android.graphics.RectF(0f, 0f,
          node.getInt("width").toFloat(), node.getInt("height").toFloat()), paint)
      } finally {
        if (layer !== input) layer.recycle()
        if (!input.isRecycled) input.recycle()
      }
    }
    return writeGallery(file, requireNotNull(working), null, ::active, quality)
  } catch (_: ReferenceRequired) {
    return false
  } finally {
    working?.let { if (!it.isRecycled) it.recycle() }
  }
}

internal fun exportPhoto(app: AppContext, spec: JSONObject, id: String, name: String, cancelled: () -> Boolean): Boolean {
  require(UUID.fromString(id).toString() == id)
  require(name.matches(Regex("Kroma-[a-zA-Z0-9-]+[.](png|jpg|webp)")))
  val dir = File(app.cacheDirectory, "kroma-gallery-$id")
  val file = File(dir, name)
  require(dir.isDirectory && dir.canonicalFile == File(app.cacheDirectory.canonicalFile, dir.name))
  fun active() { check(!cancelled()) }
  active()
  val decoded = original(app, spec) ?: return false
  var working = decoded
  try {
    if (decoded.config != Bitmap.Config.ARGB_8888 || decoded.width != spec.getInt("width") ||
        decoded.height != spec.getInt("height") || spec.has("nodes")) return false
    val recipe = spec.optJSONObject("recipe")
    val geometry = recipe?.optJSONObject("geometry")
    if (geometry != null) {
      working = transformExact(decoded, geometry, ::active) ?: return false
      decoded.recycle()
    }
    if (hasSpatialDetail(recipe)) {
      val enhanced = enhanceDetail(working, recipe, ::active)
      if (enhanced !== working) {
        if (working !== decoded) working.recycle()
        working = enhanced
      }
    }
    val targetW = spec.optInt("targetWidth", working.width)
    val targetH = spec.optInt("targetHeight", working.height)
    require(targetW in 1..8192 && targetH in 1..8192 && targetW*targetH <= 12000000)
    val quality = (spec.optDouble("quality", 0.95) * 100).roundToInt().coerceIn(50, 100)
    var apply = colors(recipe, true, working.height)
    if (working.width != targetW || working.height != targetH) {
      if (min(working.width.toDouble()/targetW, working.height.toDouble()/targetH) > 16) return false
      if (apply != null) stripes(working, apply, ::active) { pixels,y,n ->
        working.setPixels(pixels,0,working.width,0,y,working.width,n)
      }
      apply = null
      val resized = coverResize(working, targetW, targetH, ::active)
      if (working !== decoded) working.recycle()
      working = resized
    }
    return writeGallery(file, working, apply, ::active, quality)
  } finally {
    if (working !== decoded && !working.isRecycled) working.recycle()
    if (!decoded.isRecycled) decoded.recycle()
  }
}
