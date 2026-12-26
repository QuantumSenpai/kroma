package studio.kroma.engine

import android.content.ComponentCallbacks2
import android.content.Context
import android.graphics.*
import android.net.Uri
import android.os.*
import android.util.LruCache
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView
import expo.modules.kotlin.viewevent.EventDispatcher
import org.json.JSONObject
import java.io.*
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.zip.CRC32
import kotlin.math.*

internal inline fun <T> timed(label: String, block: () -> T): T {
  Trace.beginSection("Kroma.$label")
  try { return block() } finally { Trace.endSection() }
}

private const val PART = 262144
private const val LIMIT = 48 * 1024 * 1024
private fun directory(app: AppContext) = File(app.persistentFilesDirectory, "kroma-studio")
private fun chunk(app: AppContext, file: String, index: Int): File {
  require(java.util.UUID.fromString(file).toString() == file && index in 0 until LIMIT / PART)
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
  val cache = object : LruCache<String, Bitmap>(20 * 1024 * 1024) {
    override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
  }
  @Volatile var epoch = 0
  @Synchronized fun clear() { epoch++; cache.evictAll() }
  @Synchronized fun trim(level: Int) {
    if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
      clear()
    } else if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
      cache.trimToSize(cache.maxSize() / 2)
    }
  }
  @Synchronized fun retain(version: Int, key: String, image: Bitmap) {
    if (version == epoch) cache.put(key, image)
  }
  fun load(app: AppContext, spec: JSONObject, requested: Int = spec.optInt("edge",800)): Bitmap {
    val edge = requested.coerceIn(96,1600)
    val key = spec.getString("key") + "/" + edge
    val epochAtStart = epoch
    cache.get(key)?.let { return it }
    val full = if (edge < 800) cache.get(spec.getString("key") + "/800") else null
    val result = if (full != null) scaled(full, edge) else if (spec.has("uri")) {
      decode(ImageDecoder.createSource(input(app, spec.getString("uri"))), edge)
    } else {
      val bytes = verified(app, spec.getString("file"), spec.getInt("size"), spec.getString("digest"))
      decode(ImageDecoder.createSource(ByteBuffer.wrap(bytes)), edge)
    }
    retain(epochAtStart, key, result)
    return result
  }
}

class KromaModule : Module() {
  @Volatile private var cancelled = ""
  private val memory = object : ComponentCallbacks2 {
    override fun onLowMemory() = Frames.clear()
    override fun onTrimMemory(level: Int) = Frames.trim(level)
    override fun onConfigurationChanged(config: android.content.res.Configuration) {}
  }
  override fun definition() = ModuleDefinition {
    Name("KromaEngine")
    OnCreate { appContext.reactContext?.registerComponentCallbacks(memory) }
    OnDestroy {
      appContext.reactContext?.unregisterComponentCallbacks(memory)
      Frames.clear()
    }
    OnActivityEntersBackground { Frames.clear() }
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
    }.runOnQueue(expo.modules.kotlin.functions.Queues.MAIN)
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
      val bitmap = timed("analysis") { render(Frames.load(appContext, spec), spec) }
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
    }
  }
}

class KromaView(context: Context, app: AppContext) : ExpoView(context, app) {
  private val onFailure by EventDispatcher()

  private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val shaderPaint = Paint(Paint.FILTER_BITMAP_FLAG)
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
  private var settled: JSONObject? = null
  private var frame: Bitmap? = null
  @Volatile private var latest: JSONObject? = null
  private var active = false
  @Volatile private var generation = 0
  private var cover = false
  private var guides = 0

  init { setWillNotDraw(false) }
  private var revision = -1
  fun submit(value: String) {
    val spec = JSONObject(value)
    settled = spec
    enqueue(spec)
  }
  fun draft(value: String, expected: Int) {
    val base = settled ?: return
    if (expected != revision || base.has("nodes")) return
    if (value.isEmpty()) return enqueue(base)
    val spec = JSONObject(base, base.keys().asSequence().toList().toTypedArray())
    enqueue(spec.put("recipe", JSONObject(value)).put("edge", 720))
  }
  // Keep the first frame and drag cheap. Refine only the latest idle preview.
  private val refine = Runnable {
    val base = settled ?: return@Runnable
    if (latest !== base || !isAttachedToWindow || base.optInt("edge") != 800) return@Runnable
    val target = (max(width, height)*1.2f).roundToInt().coerceIn(800, 1600)
    if (target > 800) {
      val sharp = JSONObject(base, base.keys().asSequence().toList().toTypedArray())
      enqueue(sharp.put("edge", target))
    }
  }
  private fun enqueue(spec: JSONObject) {
    main.removeCallbacks(refine)
    val next = spec.optInt("revision",-1)
    if (next != revision || spec.optString("key") != latest?.optString("key")) generation++
    revision = next
    latest = spec
    schedule()
  }
  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    val base = settled ?: return
    val edge = latest?.optInt("edge") ?: return
    // Expanding the editor can change the target without changing the recipe.
    if (!base.optBoolean("overlay") && base.optInt("edge") == 800 && edge >= 800 && max(w,h).coerceAtMost(1600) > edge ) {
      latest = base
      main.removeCallbacks(refine)
      main.postDelayed(refine, 120)
    }
  }
  override fun onAttachedToWindow() { super.onAttachedToWindow(); schedule() }
  override fun onDetachedFromWindow() {
    generation++
    main.removeCallbacks(refine)
    frame = null
    super.onDetachedFromWindow()
  }
  private fun sameDrag(spec: JSONObject) = spec.optInt("edge")==720 &&
    latest?.optInt("edge")==720 && spec.optBoolean("framing")==latest?.optBoolean("framing")
  private fun schedule() {
    if(active || !isAttachedToWindow) return
    val spec = latest ?: return
    active = true
    val version = generation
    val worker = if(spec.optBoolean("small")) Frames.thumbs else Frames.worker
    worker.execute {
      if (version != generation || (spec !== latest && !sameDrag(spec))) {
        main.post { active = false; schedule() }
        return@execute
      }
      val image = try {
        val count = spec.optJSONObject("sources")?.length() ?: 1
        // Keep six square working decodes inside the existing 20 MiB cache.
        val edge = spec.optInt("edge",800)
        val sample = if (count > 1 && edge >= 720) min(max(800,edge),sqrt(5000000.0/count).toInt()) else edge
        val source = if(spec.optBoolean("overlay")) Bitmap.createBitmap(1,1,Bitmap.Config.ARGB_8888) else Frames.load(appContext,spec,sample)
        if (version == generation && (spec === latest || sameDrag(spec))) render(source,spec) { id,_ ->
          val asset=spec.getJSONObject("sources").getJSONObject(id)
          Frames.load(appContext,asset,sample)
        } else null
      } catch (_: Exception) { null }
      main.post {
        active = false
        // Drop superseded queued values. Never starve a drag whose render lasts longer than one input interval.
        if(version == generation && isAttachedToWindow && (spec === latest || sameDrag(spec))) {
          if(image != null) {
            frame = image
            cover = spec.optBoolean("cover")
            guides = spec.optInt("guides")

            invalidate()
            if (!spec.optBoolean("overlay") && spec === settled && spec.optInt("edge") == 800) main.postDelayed(refine, 80)
            else if (!spec.optBoolean("overlay") && spec === latest && spec.optInt("edge") > 800 && max(width,height).coerceAtMost(1600)>spec.optInt("edge")) { latest=settled; main.postDelayed(refine,80) }
          } else if(spec === latest && spec.optInt("edge") <= 800) onFailure(emptyMap<String,Any>())
        }
        if(spec !== latest || version != generation) schedule()
      }
    }
  }
  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val image = frame ?: return
    val sx = width.toFloat() / image.width
    val sy = height.toFloat() / image.height
    val scale = if (cover) max(sx, sy) else min(sx, sy)
    val dx = (width - image.width * scale) / 2f
    val dy = (height - image.height * scale) / 2f
    dstRect.set(dx, dy, width - dx, height - dy)
    if (Build.VERSION.SDK_INT >= 29 && Trace.isEnabled()) {
      timed("draw.${image.width}x${image.height}") { canvas.drawBitmap(image, null, dstRect, paint) }
    } else canvas.drawBitmap(image, null, dstRect, paint)
    if (guides > 0) {
      val inset = guides * scale
      canvas.drawRect(dx + inset, dy + inset, width - dx - inset, height - dy - inset, guideOuterPaint)
      canvas.drawRect(dx + inset, dy + inset, width - dx - inset, height - dy - inset, guideInnerPaint)
    }
  }
}
