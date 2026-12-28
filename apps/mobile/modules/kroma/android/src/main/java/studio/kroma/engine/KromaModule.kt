package studio.kroma.engine

import android.app.Activity
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.Intent
import android.graphics.*
import android.net.Uri
import android.os.*
import android.provider.OpenableColumns
import android.util.LruCache
import android.view.HapticFeedbackConstants
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView
import expo.modules.kotlin.viewevent.EventDispatcher
import org.json.JSONObject
import java.io.*
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors
import java.util.zip.CRC32
import kotlin.math.*

internal inline fun <T> timed(label: String, block: () -> T): T {
  Trace.beginSection("Kroma.$label")
  try { return block() } finally { Trace.endSection() }
}

private const val PART = 262144
private const val LIMIT = 48 * 1024 * 1024
private const val FONT_LIMIT = 12 * 1024 * 1024
private const val FONT_PICK_REQUEST = 0x4B46
private const val MAX_PREVIEW_EDGE = 2048
private const val INTERACTIVE_EDGE = 480

private fun directory(app: AppContext) = File(app.persistentFilesDirectory, "kroma-studio")
private fun fontDirectory(app: AppContext) = File(app.persistentFilesDirectory, "kroma-fonts").apply { mkdirs() }
private fun chunk(app: AppContext, file: String, index: Int): File {
  require(UUID.fromString(file).toString() == file && index in 0 until LIMIT / PART)
  return File(directory(app), "$file-$index")
}
private fun digest(data: ByteArray) = timed("hash") {
  MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }
}
internal fun verified(app: AppContext, file: String, size: Int, hash: String, reuse: ByteArray? = null): ByteArray = timed("readback") {
  require(size in 1..LIMIT)
  val bytes = reuse ?: ByteArray(size)
  for (pos in 0 until size step PART) {
    val count = min(PART, size - pos)
    DataInputStream(chunk(app, file, pos / PART).inputStream()).use {
      it.readFully(bytes, pos, count)
      require(it.read() == -1)
    }
  }
  require(digest(bytes) == hash)
  bytes
}

private fun input(app: AppContext, uri: String): File = timed("source") {
  val u = Uri.parse(uri)
  require(u.scheme == "file")
  val file = File(requireNotNull(u.path)).canonicalFile
  require(file.path.startsWith(app.cacheDirectory.canonicalPath + "/") && file.length() in 1L..(128L * 1024 * 1024))
  file
}

private fun isValidSfnt(bytes: ByteArray): Pair<Boolean, String> {
  if (bytes.size < 12) return Pair(false, "ttf")
  val b0 = bytes[0].toInt() and 0xff
  val b1 = bytes[1].toInt() and 0xff
  val b2 = bytes[2].toInt() and 0xff
  val b3 = bytes[3].toInt() and 0xff
  if (b0 == 0 && b1 == 1 && b2 == 0 && b3 == 0) return Pair(true, "ttf")
  val tag = String(bytes, 0, 4, Charsets.US_ASCII)
  if (tag == "OTTO") return Pair(true, "otf")
  if (tag == "true" || tag == "typ1") return Pair(true, "ttf")
  return Pair(false, "ttf")
}

// Parse SFNT `name` table for family (nameID 16/1) and style (nameID 17/2).
private fun sfntNames(bytes: ByteArray): Pair<String?, String?> {
  return runCatching {
    val buf = ByteBuffer.wrap(bytes)
    val numTables = buf.getShort(4).toInt() and 0xffff
    var nameOffset = -1
    var nameLength = 0
    for (i in 0 until numTables) {
      val off = 12 + i * 16
      if (off + 16 > bytes.size) break
      val tag = String(bytes, off, 4, Charsets.US_ASCII)
      if (tag == "name") {
        nameOffset = buf.getInt(off + 8)
        nameLength = buf.getInt(off + 12)
        break
      }
    }
    if (nameOffset < 0 || nameOffset + 6 > bytes.size) return Pair(null, null)
    val count = buf.getShort(nameOffset + 2).toInt() and 0xffff
    val storageOffset = nameOffset + (buf.getShort(nameOffset + 4).toInt() and 0xffff)
    var family: String? = null
    var style: String? = null
    for (i in 0 until count) {
      val rec = nameOffset + 6 + i * 12
      if (rec + 12 > bytes.size) break
      val platformId = buf.getShort(rec).toInt() and 0xffff
      val nameId = buf.getShort(rec + 6).toInt() and 0xffff
      val len = buf.getShort(rec + 8).toInt() and 0xffff
      val strOff = storageOffset + (buf.getShort(rec + 10).toInt() and 0xffff)
      if (nameId !in listOf(1, 2, 16, 17) || strOff + len > bytes.size || len <= 0 || strOff > nameOffset + nameLength) continue
      val decoded = when (platformId) {
        3, 0 -> String(bytes, strOff, len, Charsets.UTF_16BE)
        1 -> String(bytes, strOff, len, Charsets.ISO_8859_1)
        else -> continue
      }.trim().replace(Regex("[\\r\\n\\t]+"), " ").take(64)
      if (decoded.isEmpty()) continue
      if (nameId == 16 || (nameId == 1 && family == null)) family = decoded
      if (nameId == 17 || (nameId == 2 && style == null)) style = decoded
    }
    Pair(family, style)
  }.getOrDefault(Pair(null, null))
}

private fun decode(source: ImageDecoder.Source, edge: Int): Bitmap = timed("decode") {
  ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
    timed("bounds") {
      val w = info.size.width
      val h = info.size.height
      require(w in 1..32768 && h in 1..32768 && w.toLong()*h <= 210000000L)
      require(info.mimeType in listOf("image/png", "image/jpeg", "image/webp", "image/heif", "image/heic", "image/avif", "image/bmp", "image/gif") && !info.isAnimated)
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
      val scale = min(edge.toDouble()/max(w,h), sqrt(12000000.0/(w.toLong()*h)))
      if (scale < 1) {
        decoder.setTargetSize(max(1,(w*scale).toInt()),max(1,(h*scale).toInt()))
      }
    }
  }
}

// Only accept the same plain sRGB pixel formats that the full CPU export can read.
internal fun png(bytes: ByteArray, converted: Boolean): ByteArray? {
  val view = ByteBuffer.wrap(bytes)
  require(bytes.size in 57..LIMIT && view.long == -8552249625308161526L)
  require(bytes[24].toInt() == 8 && bytes[25].toInt() in listOf(2, 6) && bytes[28].toInt() == 0)
  var skip = -1
  var end = -1
  var data = false
  var srgb = false
  while (view.hasRemaining()) {
    val pos = view.position()
    val n = view.int
    require(n in 0..(view.remaining() - 8))
    val tag = String(bytes, pos + 4, 4, Charsets.US_ASCII)
    view.position(pos + 8 + n)
    require(CRC32().apply { update(bytes, pos + 4, n + 4) }.value.toInt() == view.int)
    when (tag) {
      "IHDR" -> require(pos == 8 && n == 13)
      "sRGB" -> { require(!srgb && !data && n == 1 && bytes[pos + 8].toInt() in 0..3); srgb = true }
      "sBIT" -> {
        require(converted && !data && skip < 0 && n == (if (bytes[25].toInt() == 6) 4 else 3))
        require((0 until n).all { bytes[pos + 8 + it].toInt() == 8 })
        skip = pos
        end = view.position()
      }
      "eXIf" -> return null // Delegate orientation and strict TIFF validation to the reference decoder.
      "IDAT" -> data = true
      "IEND" -> {
        require(data && n == 0 && !view.hasRemaining())
        if (skip < 0) return bytes
        bytes.copyInto(bytes, skip, end)
        return bytes.copyOf(bytes.size - (end - skip))
      }
      "pHYs", "tEXt", "tIME" -> require(!data)
      else -> error("unsupported PNG")
    }
  }
  error("truncated")
}

private object Frames {
  val worker = Executors.newSingleThreadExecutor()
  val thumbs = Executors.newSingleThreadExecutor()
  private val editorBudget = (Runtime.getRuntime().maxMemory() / 10L)
    .coerceIn(16L * 1024 * 1024, 28L * 1024 * 1024).toInt()
  val cache = object : LruCache<String, Bitmap>(editorBudget) {
    override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
  }
  val thumbCache = object : LruCache<String, Bitmap>(8 * 1024 * 1024) {
    override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
  }
  @Volatile var epoch = 0
  @Volatile var backgrounded = false

  @Synchronized fun clear() {
    epoch++
    cache.evictAll()
    thumbCache.evictAll()
    clearFonts()
    worker.execute { clearScratch() }
  }
  @Synchronized fun trim(level: Int) {
    if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND || level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
      clear()
    } else if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
      cache.trimToSize(cache.maxSize() / 4)
      thumbCache.trimToSize(thumbCache.maxSize() / 2)
    } else if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
      cache.trimToSize(cache.maxSize() / 2)
      thumbCache.trimToSize(thumbCache.maxSize() / 2)
    }
  }
  @Synchronized fun retain(version: Int, key: String, image: Bitmap, isThumb: Boolean = false) {
    if (version != epoch) return
    if (isThumb) thumbCache.put(key, image) else cache.put(key, image)
  }
  fun load(app: AppContext, spec: JSONObject, requested: Int = spec.optInt("edge", 800)): Bitmap {
    val edge = requested.coerceIn(96, MAX_PREVIEW_EDGE)
    val isThumb = spec.optBoolean("small") || edge <= 420
    val baseKey = spec.getString("key")
    val key = "$baseKey/$edge"
    val epochAtStart = epoch
    (if (isThumb) thumbCache.get(key) else cache.get(key))?.let { return it }
    if (isThumb) cache.get(key)?.let { return it }
    // Downscale from an already-cached larger bitmap instead of re-reading and hashing disk chunks.
    val larger = if (edge < 800) {
      cache.get("$baseKey/800")
        ?: cache.get("$baseKey/1200")
        ?: cache.get("$baseKey/1600")
        ?: cache.get("$baseKey/2048")
    } else if (edge < 1600) {
      cache.get("$baseKey/1600") ?: cache.get("$baseKey/2048")
    } else null
    val result = if (larger != null) scaled(larger, edge) else if (spec.has("uri")) {
      decode(ImageDecoder.createSource(input(app, spec.getString("uri"))), edge)
    } else {
      val bytes = verified(app, spec.getString("file"), spec.getInt("size"), spec.getString("digest"))
      decode(ImageDecoder.createSource(ByteBuffer.wrap(bytes)), edge)
    }
    retain(epochAtStart, key, result, isThumb)
    return result
  }
}

// Single-pass linear-light AGSL shader matching packages/offline/photo/colour.ts.
private const val GRADE_AGSL = """
uniform shader uImage;
uniform float2 uOrigin;
uniform float2 uSize;
uniform float uExposure;
uniform float uContrast;
uniform float uBrightness;
uniform float uShadows;
uniform float uHighlights;
uniform float uBlacks;
uniform float uWhites;
uniform float3 uWb;
uniform float uSaturation;
uniform float uVibrance;
uniform float uHasColour;
uniform float uGrain;
uniform float uGrainSeed;
uniform float uVignette;
uniform float uVignetteExp;

float toLinearCh(float x) {
  return x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4);
}
float toSrgbCh(float x) {
  float c = clamp(x, 0.0, 1.0);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}
float smoothUnit(float x) {
  float t = clamp(x, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

half4 main(float2 fragCoord) {
  half4 texel = uImage.eval(fragCoord);
  float a = float(texel.a);
  float3 srgb = a > 0.0001 ? clamp(float3(texel.rgb) / a, 0.0, 1.0) : float3(0.0);
  float3 lin = float3(toLinearCh(srgb.r), toLinearCh(srgb.g), toLinearCh(srgb.b)) * uWb;
  float y = dot(lin, float3(0.2126, 0.7152, 0.0722));
  float yc = clamp(y, 0.0, 1.0);
  float stops = uExposure
    + uShadows * (1.0 - smoothUnit(yc / 0.42))
    + uHighlights * smoothUnit((yc - 0.35) / 0.65)
    + uBlacks * (1.0 - smoothUnit(yc / 0.12))
    + uWhites * smoothUnit((yc - 0.72) / 0.28);
  float lit = y * exp2(stops);
  float target = max(0.0, 0.18 * pow(max(lit, 0.0) / 0.18, uContrast) + uBrightness);
  float hi = max(lin.r, max(lin.g, lin.b));
  float lo = min(lin.r, min(lin.g, lin.b));
  float muted = hi > 0.0 ? lo / hi : 1.0;
  float factor = y > 1e-6 ? uSaturation * (1.0 + uVibrance * muted * muted) * target / y : 0.0;
  float3 outLin = float3(target) + (lin - float3(y)) * factor;
  if (uVignette != 0.0) {
    if (uHasColour > 0.5) outLin = clamp(outLin, 0.0, 1.0);
    float2 uv = (fragCoord - uOrigin) / max(uSize, float2(1.0));
    float dist = length(uv * 2.0 - 1.0) * 0.70710678;
    float shade = exp2(-2.0 * uVignette * smoothUnit(pow(max(dist, 0.0), uVignetteExp)));
    outLin *= shade;
  }
  float3 outSrgb = float3(toSrgbCh(outLin.r), toSrgbCh(outLin.g), toSrgbCh(outLin.b));
  if (uGrain > 0.0) {
    float2 p = floor(fragCoord - uOrigin);
    float h = fract(sin(dot(p, float2(12.9898, 78.233)) + uGrainSeed * 0.017) * 43758.5453);
    outSrgb += (h - 0.5) * uGrain;
  }
  return half4(clamp(outSrgb, 0.0, 1.0) * a, a);
}
"""

@RequiresApi(33)
private class GpuGrade {
  val shader = RuntimeShader(GRADE_AGSL)
  private var boundBitmap: Bitmap? = null
  private var bitmapShader: BitmapShader? = null
  private val matrix = Matrix()
  private val srcRect = RectF()

  fun configure(bitmap: Bitmap, dstRect: RectF, recipe: JSONObject?): Boolean {
    if (!canUseGpuGrade(recipe)) return false
    if (boundBitmap !== bitmap) {
      boundBitmap = bitmap
      bitmapShader = BitmapShader(bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
    }
    val bs = bitmapShader ?: return false
    srcRect.set(0f, 0f, bitmap.width.toFloat(), bitmap.height.toFloat())
    matrix.setRectToRect(srcRect, dstRect, Matrix.ScaleToFit.FILL)
    bs.setLocalMatrix(matrix)
    shader.setInputShader("uImage", bs)
    shader.setFloatUniform("uOrigin", dstRect.left, dstRect.top)
    shader.setFloatUniform("uSize", max(1f, dstRect.width()), max(1f, dstRect.height()))

    val l = recipe?.optJSONObject("light")
    val c = recipe?.optJSONObject("colour")
    val d = recipe?.optJSONObject("detail")
    val ev = (l?.optDouble("exposure", 0.0) ?: 0.0).toFloat()
    val contrast = 2.0.pow(l?.optDouble("contrast", 0.0) ?: 0.0).toFloat()
    val brightness = ((l?.optDouble("brightness", 0.0) ?: 0.0) * 0.18).toFloat()
    val shadows = (l?.optDouble("shadows", 0.0) ?: 0.0).toFloat()
    val highlights = (l?.optDouble("highlights", 0.0) ?: 0.0).toFloat()
    val blacks = (l?.optDouble("blacks", 0.0) ?: 0.0).toFloat()
    val whites = (l?.optDouble("whites", 0.0) ?: 0.0).toFloat()

    val temp = (c?.optDouble("temperature", 0.0) ?: 0.0) * 0.6
    val tint = c?.optDouble("tint", 0.0) ?: 0.0
    val red = 2.0.pow(temp + tint * 0.15)
    val green = 2.0.pow(-tint * 0.3)
    val blue = 2.0.pow(-temp + tint * 0.15)
    val norm = 0.2126 * red + 0.7152 * green + 0.0722 * blue
    val saturation = if (c?.optBoolean("monochrome") == true) 0f else (1.0 + (c?.optDouble("saturation", 0.0) ?: 0.0)).toFloat()
    val vibrance = (c?.optDouble("vibrance", 0.0) ?: 0.0).toFloat()
    val grain = ((d?.optDouble("grain", 0.0) ?: 0.0) * 0.08).toFloat()
    val seed = ((d?.optLong("seed", 0L) ?: 0L) and 0xffffL).toFloat()
    val vignette = (d?.optDouble("vignette", 0.0) ?: 0.0).toFloat()
    val falloff = d?.optDouble("falloff", 0.5) ?: 0.5
    val vignetteExp = (2.5 - 2.0 * falloff).toFloat()

    shader.setFloatUniform("uExposure", ev)
    shader.setFloatUniform("uContrast", contrast)
    shader.setFloatUniform("uBrightness", brightness)
    shader.setFloatUniform("uShadows", shadows)
    shader.setFloatUniform("uHighlights", highlights)
    shader.setFloatUniform("uBlacks", blacks)
    shader.setFloatUniform("uWhites", whites)
    shader.setFloatUniform("uWb", (red / norm).toFloat(), (green / norm).toFloat(), (blue / norm).toFloat())
    shader.setFloatUniform("uSaturation", saturation)
    shader.setFloatUniform("uVibrance", vibrance)
    shader.setFloatUniform("uHasColour", if (c != null) 1f else 0f)
    shader.setFloatUniform("uGrain", grain)
    shader.setFloatUniform("uGrainSeed", seed)
    shader.setFloatUniform("uVignette", vignette)
    shader.setFloatUniform("uVignetteExp", vignetteExp)
    return true
  }

  fun clear() {
    boundBitmap = null
    bitmapShader = null
  }
}

class KromaModule : Module() {
  @Volatile private var cancelled = ""
  @Volatile private var fontPromise: Promise? = null
  private val memory = object : ComponentCallbacks2 {
    override fun onLowMemory() = Frames.clear()
    override fun onTrimMemory(level: Int) = Frames.trim(level)
    override fun onConfigurationChanged(config: android.content.res.Configuration) {}
  }

  private fun finishFontImport(uri: Uri, promise: Promise) {
    Frames.worker.execute {
      var tempFile: File? = null
      try {
        val ctx = requireNotNull(appContext.reactContext)
        val out = ByteArrayOutputStream()
        ctx.contentResolver.openInputStream(uri)?.use { stream ->
          val buf = ByteArray(16384)
          var total = 0
          while (true) {
            val n = stream.read(buf)
            if (n < 0) break
            total += n
            require(total <= FONT_LIMIT) { "Font file exceeds 12 MB limit" }
            out.write(buf, 0, n)
          }
        } ?: error("Cannot open selected font")
        val bytes = out.toByteArray()
        val (valid, ext) = isValidSfnt(bytes)
        require(valid) { "Select a valid TTF or OTF font file" }

        val dir = fontDirectory(appContext)
        val id = UUID.randomUUID().toString()
        val fileName = "$id.$ext"
        val tf = File.createTempFile("kroma-font-", ".$ext", appContext.cacheDirectory)
        tempFile = tf
        tf.writeBytes(bytes)
        // Verify Android can parse the font before retaining it locally.
        Typeface.createFromFile(tf)

        val (sfntFamily, sfntStyle) = sfntNames(bytes)
        var displayName: String? = null
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
          if (cursor.moveToFirst()) displayName = cursor.getString(0)
        }
        val fallbackName = (displayName ?: "Imported Font")
          .replace(Regex("\\.(ttf|otf)$", RegexOption.IGNORE_CASE), "")
          .replace(Regex("[_-]+"), " ")
          .trim()
          .take(48)
          .ifEmpty { "Imported Font" }
        val hash = digest(bytes)
        val dst = File(dir, fileName)
        dst.writeBytes(bytes)
        promise.resolve(
          mapOf(
            "id" to id,
            "name" to (sfntFamily ?: fallbackName),
            "style" to (sfntStyle ?: "Regular"),
            "file" to fileName,
            "digest" to hash,
          )
        )
      } catch (e: Exception) {
        promise.reject("FONT_IMPORT", e.message ?: "Could not import font", e)
      } finally {
        tempFile?.delete()
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KromaEngine")
    OnCreate { appContext.reactContext?.registerComponentCallbacks(memory) }
    OnDestroy {
      appContext.reactContext?.unregisterComponentCallbacks(memory)
      fontPromise?.resolve(null)
      fontPromise = null
      Frames.clear()
    }
    OnActivityEntersBackground {
      Frames.backgrounded = true
      Frames.trim(ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN)
    }
    OnActivityEntersForeground {
      Frames.backgrounded = false
    }
    OnActivityResult { _, payload ->
      if (payload.requestCode != FONT_PICK_REQUEST) return@OnActivityResult
      val pending = fontPromise ?: return@OnActivityResult
      fontPromise = null
      val uri = payload.data?.data
      if (payload.resultCode != Activity.RESULT_OK || uri == null) {
        pending.resolve(null)
      } else {
        finishFontImport(uri, pending)
      }
    }
    AsyncFunction("importFont") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("NO_ACTIVITY", "No active screen for font picker", null)
        return@AsyncFunction
      }
      fontPromise?.resolve(null)
      fontPromise = promise
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
        putExtra(
          Intent.EXTRA_MIME_TYPES,
          arrayOf("font/ttf", "font/otf", "application/x-font-ttf", "application/x-font-opentype", "application/octet-stream")
        )
      }
      try {
        activity.startActivityForResult(intent, FONT_PICK_REQUEST)
      } catch (e: Exception) {
        fontPromise = null
        promise.reject("FONT_PICKER", "Could not open font picker", e)
      }
    }.runOnQueue(Queues.MAIN)
    Function("haptic") { kind: String ->
      val view = appContext.currentActivity?.window?.decorView ?: return@Function
      val code = when (kind) {
        "select" -> HapticFeedbackConstants.CLOCK_TICK
        "confirm" -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.CONTEXT_CLICK
        else -> HapticFeedbackConstants.KEYBOARD_TAP
      }
      view.post { view.performHapticFeedback(code) }
    }
    AsyncFunction("expire") { expire(requireNotNull(appContext.reactContext)) }
    AsyncFunction("prepare") { input: String, mode: String ->
      prepare(requireNotNull(appContext.reactContext), input, mode)
    }
    AsyncFunction("available") { id: String ->
      val ctx = requireNotNull(appContext.reactContext)
      instagram(id).resolveActivity(ctx.packageManager) != null
    }
    AsyncFunction("send") { key: String, id: String ->
      send(requireNotNull(appContext.currentActivity), key, id)
    }.runOnQueue(Queues.MAIN)
    Function("cancelExport") { id: String -> cancelled = id }
    AsyncFunction("exportPhoto") { value: String, id: String, name: String ->
      exportPhoto(appContext, JSONObject(value), id, name) { cancelled == id }
    }
    AsyncFunction("exportScene") { value: String, id: String, name: String ->
      exportScene(appContext, JSONObject(value), id, name) { cancelled == id }
    }
    Function("clear") { Frames.clear() }
    Function("atlas") { hex: String -> installAtlas(hex) }
    AsyncFunction("sample") { value: String ->
      val spec = JSONObject(value)
      val bitmap = timed("analysis") { render(appContext, Frames.load(appContext, spec), spec) }
      val pixels = IntArray(bitmap.width * bitmap.height)
      bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
      mapOf("width" to bitmap.width, "height" to bitmap.height, "pixels" to pixels.toList())
    }
    AsyncFunction("store") { uri: String, file: String, direct: Boolean, workspace: String ->
      val version = Frames.epoch
      val source = input(appContext, uri)
      val full = decode(ImageDecoder.createSource(source), 8192)
      val w = full.width
      val h = full.height
      // Keep the decoded preview warm if the concurrent pending Surface has not cached it yet.
      val preview = if (Frames.cache.get("$uri/800") == null) {
        scaled(full, 800).let { if (it === full) it.copy(Bitmap.Config.ARGB_8888, false) else it }
      } else null
      // Preserve compatible PNGs only when no resize or orientation normalization was needed.
      val original = if (direct && source.length() <= LIMIT) runCatching {
        val data = source.readBytes()
        val header = ByteBuffer.wrap(data)
        if (header.getInt(16)==w && header.getInt(20)==h) png(data,false) else null
      }.getOrNull() else null
      val scratch = if (original != null) null else File.createTempFile("kroma-import-", ".png", appContext.cacheDirectory)
      val bytes = try {
        timed("normalize") {
          if (scratch != null) {
            val rgbOnly = !full.hasAlpha()
            scratch.outputStream().buffered(131072).use { out ->
              writePng(DataOutputStream(out), full, null, {}, rgbOnly = rgbOnly)
              out.flush()
            }
            if (scratch.length() > LIMIT) {
              scratch.outputStream().use { check(full.compress(Bitmap.CompressFormat.PNG, 100, it)) }
            }
          }
          full.recycle()
          original ?: requireNotNull(scratch).let {
            require(it.length() in 1L..LIMIT.toLong())
            png(it.readBytes(), true)
          }
        }
      } finally {
        if (!full.isRecycled) full.recycle()
        scratch?.delete()
      }
      if (bytes == null) {
        preview?.recycle()
        return@AsyncFunction null
      }
      require(directory(appContext).usableSpace > bytes.size + PART)
      val hash = digest(bytes)
      timed("write") {
        for (pos in bytes.indices step PART) {
          val dst = chunk(appContext, file, pos / PART)
          require(dst.createNewFile())
          dst.outputStream().use { it.write(bytes, pos, min(PART, bytes.size - pos)) }
        }
      }
      verified(appContext, file, bytes.size, hash, bytes)
      // Reuse the upright picker preview only after the new private file has passed readback.
      val cached = Frames.cache.remove("$uri/800") ?: preview
      if (cached !== preview) preview?.recycle()
      if (cached != null) Frames.retain(version, "$workspace/$file/$hash/800", cached)
      mapOf("width" to w, "height" to h, "bytes" to bytes.size, "digest" to hash)
    }
    View(KromaView::class) {
      Events("onFailure")
      Prop("spec") { view: KromaView, value: String -> view.submit(value) }
      AsyncFunction("draft") { view: KromaView, value: String, revision: Int -> view.draft(value, revision) }
      AsyncFunction("viewport") { view: KromaView, zoom: Double, panX: Double, panY: Double ->
        view.setViewport(zoom.toFloat(), panX.toFloat(), panY.toFloat())
      }
    }
  }
}

class KromaView(context: Context, app: AppContext) : ExpoView(context, app) {
  private val onFailure by EventDispatcher()

  private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val shaderPaint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val gpu = lazy { if (Build.VERSION.SDK_INT >= 33) runCatching { GpuGrade() }.getOrNull() else null }
  private val guideOuterPaint = Paint().apply {
    style = Paint.Style.STROKE
    strokeWidth = 3f
    color = 0x99ffffff.toInt()
    pathEffect = DashPathEffect(floatArrayOf(12f, 9f), 0f)
  }
  private val guideInnerPaint = Paint().apply {
    style = Paint.Style.STROKE
    strokeWidth = 1.5f
    color = 0x99000000.toInt()
    pathEffect = DashPathEffect(floatArrayOf(12f, 9f), 0f)
  }
  private val dstRect = RectF()
  private val main = Handler(Looper.getMainLooper())
  private var lastRawSpec: String? = null
  private var settled: JSONObject? = null
  private var frame: Bitmap? = null
  private var gpuBase: Bitmap? = null
  private var gpuBaseGeoKey: String? = null
  private var gpuRecipe: JSONObject? = null
  private var gpuEdge = 0
  private var displayed: JSONObject? = null
  @Volatile private var latest: JSONObject? = null
  private var active = false
  @Volatile private var generation = 0
  private var cover = false
  private var guides = 0
  private var viewZoom = 1f
  private var viewPanX = 0f
  private var viewPanY = 0f

  init { setWillNotDraw(false) }
  private var revision = -1

  fun submit(value: String) {
    if (value == lastRawSpec) return
    lastRawSpec = value
    val spec = JSONObject(value)
    settled = spec
    enqueue(spec)
  }

  fun setViewport(zoom: Float, panX: Float, panY: Float) {
    val density = resources.displayMetrics.density
    val clampedZoom = zoom.coerceIn(1f, 5f)
    viewZoom = clampedZoom
    viewPanX = panX * density
    viewPanY = panY * density
    invalidate()
    val base = settled ?: return
    if (base.optBoolean("small") || base.optBoolean("overlay") || Frames.backgrounded) return
    main.removeCallbacks(refine)
    if (clampedZoom > 1.25f) {
      main.postDelayed(refine, 180)
    }
  }

  fun draft(value: String, expected: Int) {
    val base = settled ?: return
    if (expected != revision || base.has("nodes")) return
    if (value.isEmpty()) return enqueue(base)
    val recipe = JSONObject(value)
    val spec = JSONObject(base, base.keys().asSequence().toList().toTypedArray()).put("recipe", recipe)
    val key = geometryKey(spec)
    if (gpuBase != null && key == gpuBaseGeoKey && canUseGpuGrade(recipe)) {
      main.removeCallbacks(refine)
      generation++ // Prevent any older in-flight CPU job from overwriting this GPU draft.
      latest = spec.put("edge", gpuEdge)
      displayed = spec
      frame = gpuBase
      gpuRecipe = recipe
      invalidate()
      if (targetAdaptiveEdge() > gpuEdge + 64) main.postDelayed(refine, 180)
      return
    }
    enqueue(spec.put("edge", INTERACTIVE_EDGE))
  }

  private fun geometryKey(spec: JSONObject) =
    spec.getString("key") + "|" + (spec.optJSONObject("recipe")?.optJSONObject("geometry")?.toString() ?: "")

  private fun targetAdaptiveEdge(): Int {
    val maxDim = max(width, height)
    if (maxDim <= 0) return 800
    val desired = (maxDim * viewZoom * 1.15f).roundToInt()
    return desired.coerceIn(800, MAX_PREVIEW_EDGE)
  }

  // Keep the first frame and drag cheap. Refine only the latest idle preview to viewport/zoom density.
  private val refine = Runnable {
    val base = latest ?: return@Runnable
    if (Frames.backgrounded || !isAttachedToWindow || base.optBoolean("small") || base.optBoolean("overlay")) return@Runnable
    val currentEdge = base.optInt("edge")
    val target = targetAdaptiveEdge()
    if (target > currentEdge + 64) {
      val sharp = JSONObject(base, base.keys().asSequence().toList().toTypedArray())
      enqueue(sharp.put("edge", target))
    }
  }

  private fun enqueue(spec: JSONObject) {
    main.removeCallbacks(refine)
    val next = spec.optInt("revision", -1)
    if (next != revision || spec.optString("key") != latest?.optString("key")) generation++
    revision = next
    latest = spec
    schedule()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    val base = settled ?: return
    val edge = latest?.optInt("edge") ?: return
    if (!base.optBoolean("overlay") && !base.optBoolean("small") && edge >= 800 && targetAdaptiveEdge() > edge + 64) {
      main.removeCallbacks(refine)
      main.postDelayed(refine, 120)
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    schedule()
  }

  override fun onDetachedFromWindow() {
    generation++
    main.removeCallbacks(refine)
    frame = null
    gpuBase = null
    gpuBaseGeoKey = null
    displayed = null
    gpuRecipe = null
    shaderPaint.shader = null
    if (Build.VERSION.SDK_INT >= 33 && gpu.isInitialized()) gpu.value?.clear()
    super.onDetachedFromWindow()
  }

  private fun sameDrag(spec: JSONObject) =
    spec.optInt("edge") <= 720 &&
      (latest?.optInt("edge") ?: 800) <= 720 &&
      spec.optBoolean("framing") == latest?.optBoolean("framing")

  private fun schedule() {
    if (active || !isAttachedToWindow || Frames.backgrounded) return
    val spec = latest ?: return
    if (spec === displayed) return
    active = true
    val version = generation
    val worker = if (spec.optBoolean("small")) Frames.thumbs else Frames.worker
    worker.execute {
      if (version != generation || (spec !== latest && !sameDrag(spec))) {
        main.post { active = false; schedule() }
        return@execute
      }
      var renderedBase: Bitmap? = null
      var baseKey: String? = null
      val image = try {
        val count = spec.optJSONObject("sources")?.length() ?: 1
        val edge = spec.optInt("edge", 800)
        val sample = if (count > 1 && edge >= 480) min(max(800, edge), sqrt(5000000.0 / count).toInt()) else edge
        val source = if (spec.optBoolean("overlay")) Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888) else Frames.load(appContext, spec, sample)
        if (version == generation && (spec === latest || sameDrag(spec))) {
          val isSinglePhoto = !spec.has("nodes") && !spec.optBoolean("overlay") && !spec.optBoolean("small")
          val recipe = spec.optJSONObject("recipe")
          if (Build.VERSION.SDK_INT >= 33 && isSinglePhoto && edge >= 800 && canUseGpuGrade(recipe) && gpu.value != null) {
            val transformed = transform(scaled(source, edge), recipe?.optJSONObject("geometry"))
            renderedBase = transformed
            baseKey = geometryKey(spec)
            transformed
          } else {
            render(appContext, source, spec) { id, _ ->
              val asset = spec.getJSONObject("sources").getJSONObject(id)
              Frames.load(appContext, asset, sample)
            }
          }
        } else null
      } catch (_: Exception) { null }
      main.post {
        active = false
        // Drop superseded queued values. Never starve a drag whose render lasts longer than one input interval.
        if (version == generation && isAttachedToWindow && (spec === latest || sameDrag(spec))) {
          if (image != null) {
            frame = image
            cover = spec.optBoolean("cover")
            guides = spec.optInt("guides")
            displayed = spec
            gpuBase = renderedBase
            gpuBaseGeoKey = baseKey
            gpuEdge = spec.optInt("edge", 800)
            gpuRecipe = if (renderedBase != null) spec.optJSONObject("recipe") else null
            if (renderedBase == null && gpu.isInitialized() && Build.VERSION.SDK_INT >= 33) {
              shaderPaint.shader = null
              gpu.value?.clear()
            }
            invalidate()
            if (!spec.optBoolean("overlay") && !spec.optBoolean("small") && spec === latest && targetAdaptiveEdge() > spec.optInt("edge", 800) + 64) {
              main.postDelayed(refine, 120)
            }
          } else if (spec === latest && spec.optInt("edge") <= 800) {
            onFailure(emptyMap<String, Any>())
          }
        }
        if (spec !== latest || version != generation) schedule()
      }
    }
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val image = frame
    if (image == null || image.isRecycled) return
    val sx = width.toFloat() / image.width
    val sy = height.toFloat() / image.height
    val baseScale = if (cover) max(sx, sy) else min(sx, sy)
    val scale = baseScale * viewZoom
    val drawW = image.width * scale
    val drawH = image.height * scale
    val maxPanX = max(0f, (drawW - width) / 2f)
    val maxPanY = max(0f, (drawH - height) / 2f)
    val px = viewPanX.coerceIn(-maxPanX, maxPanX)
    val py = viewPanY.coerceIn(-maxPanY, maxPanY)
    val dx = (width - drawW) / 2f + px
    val dy = (height - drawH) / 2f + py
    dstRect.set(dx, dy, dx + drawW, dy + drawH)
    val grade = if (gpuRecipe != null) gpu.value else null
    if (Build.VERSION.SDK_INT >= 33 && grade != null && grade.configure(image, dstRect, gpuRecipe)) {
      shaderPaint.shader = grade.shader
      if (Trace.isEnabled()) {
        timed("draw.gpu.${image.width}x${image.height}") { canvas.drawRect(dstRect, shaderPaint) }
      } else {
        canvas.drawRect(dstRect, shaderPaint)
      }
    } else if (Build.VERSION.SDK_INT >= 29 && Trace.isEnabled()) {
      timed("draw.${image.width}x${image.height}") { canvas.drawBitmap(image, null, dstRect, paint) }
    } else {
      canvas.drawBitmap(image, null, dstRect, paint)
    }
    if (guides > 0) {
      val inset = guides * scale
      canvas.drawRect(dx + inset, dy + inset, dx + drawW - inset, dy + drawH - inset, guideOuterPaint)
      canvas.drawRect(dx + inset, dy + inset, dx + drawW - inset, dy + drawH - inset, guideInnerPaint)
    }
  }
}
