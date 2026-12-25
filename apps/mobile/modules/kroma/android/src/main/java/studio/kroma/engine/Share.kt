package studio.kroma.engine

import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.*
import android.graphics.*
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileNotFoundException
import java.util.UUID
import kotlin.math.min
import kotlin.math.max

private const val TTL = 30*60*1000L
private const val TARGET = "com.instagram.android"
private const val READ = Intent.FLAG_GRANT_READ_URI_PERMISSION
private val files = setOf("image.png","image.jpg","image.webp","story.png","paper.png","card.png")
private fun root(ctx:Context) = File(ctx.cacheDir,"kroma-share")
private fun uri(ctx:Context,file:File) = FileProvider.getUriForFile(ctx,ctx.packageName+".kroma.images",file)
private fun owned(id:String) = runCatching { UUID.fromString(id).toString()==id }.getOrDefault(false)
private fun fresh(dir:File) = System.currentTimeMillis()-dir.lastModified() in 0 until TTL

class ImageProvider: FileProvider() {
  override fun openFile(uri:Uri,mode:String):ParcelFileDescriptor {
    val parts=uri.pathSegments
    if(mode!="r" || parts.size!=3 || parts[0]!="images" || !owned(parts[1]) ||
       parts[2] !in files || !fresh(File(root(requireNotNull(context)),parts[1]))) throw FileNotFoundException()
    return super.openFile(uri,mode) ?: throw FileNotFoundException()
  }
}

class ExpireImages: BroadcastReceiver() {
  override fun onReceive(context:Context,intent:Intent) { expire(context) }
}

@Synchronized internal fun expire(ctx:Context) {
  var next=Long.MAX_VALUE
  for(dir in root(ctx).listFiles().orEmpty()){
    if(!owned(dir.name)|| !dir.isDirectory)continue
    if(fresh(dir)){
      next=min(next,dir.lastModified()+TTL)
      continue
    }
    for(file in dir.listFiles().orEmpty()){
      if(file.name !in files)continue
      ctx.revokeUriPermission(uri(ctx,file),READ)
      file.delete()
    }
    dir.delete()
  }
  if(next!=Long.MAX_VALUE){
    val pending=PendingIntent.getBroadcast(ctx,0,Intent(ctx,ExpireImages::class.java),PendingIntent.FLAG_IMMUTABLE)
    ctx.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,pending)
  }
}

private fun write(bitmap:Bitmap,file:File){
  file.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG,100,it)) }
}
private fun story(dir:File,art:Bitmap,card:Boolean){
  val paper=Bitmap.createBitmap(1080,1920,Bitmap.Config.ARGB_8888)
  val canvas=Canvas(paper)
  val paint=Paint(Paint.FILTER_BITMAP_FLAG)
  canvas.drawColor(Color.rgb(18,18,18))
  fun draw(target:Canvas,image:Bitmap,scale:Float){
    val x=(target.width-image.width*scale)/2
    val y=(target.height-image.height*scale)/2
    target.drawBitmap(image,null,RectF(x,y,target.width-x,target.height-y),paint)
  }
  val sample=Bitmap.createScaledBitmap(art,24,24,true)
    var r=0;var g=0;var b=0;var total=0
    for(y in 0..23)for(x in 0..23){
      val c=sample.getPixel(x,y)
      val a=Color.alpha(c)
      r+=Color.red(c)*a;g+=Color.green(c)*a;b+=Color.blue(c)*a;total+=a
    }
    fun shade(f:Float)=Color.rgb((r*f/max(1,total)).toInt(),(g*f/max(1,total)).toInt(),(b*f/max(1,total)).toInt())
    val fill=Paint().apply { shader=LinearGradient(0f,0f,0f,1920f,shade(.96f),shade(.32f),Shader.TileMode.CLAMP) }
    canvas.drawPaint(fill)
  if(card){
    write(paper,File(dir,"paper.png"))
    val sticker=Bitmap.createBitmap(640,480,Bitmap.Config.ARGB_8888)
    val sleeve=Canvas(sticker)
    val scale=min(584f/art.width,412f/art.height)
    val x=(640-art.width*scale)/2
    val y=(480-art.height*scale)/2
    sleeve.drawRect(x-13,y-13,640-x+13,480-y+24,Paint().apply {color=0xfff6f5f0.toInt()})
    draw(sleeve,art,scale)
    write(sticker,File(dir,"card.png"))
    draw(canvas,sticker,1.55f)
    sticker.recycle()
  }else draw(canvas,art,min(1080f/art.width,1920f/art.height))
  write(paper,File(dir,"story.png"))
  paper.recycle()
}

internal fun prepare(ctx:Context,input:String,mode:String):String{
  require(mode in listOf("card","full","image"))
  val src=Uri.parse(input)
  require(src.scheme=="file")
  val file=File(requireNotNull(src.path)).canonicalFile
  require(file.parentFile==ctx.cacheDir.canonicalFile && file.name.startsWith("kroma-"))
  require(owned(file.nameWithoutExtension.removePrefix("kroma-")) && file.length() in 1..50331648L)
  val target="image."+file.extension
  require(target in files && ctx.cacheDir.usableSpace>file.length()+16*1024*1024)
  val options=BitmapFactory.Options().apply { inJustDecodeBounds=true }
  BitmapFactory.decodeFile(file.path,options)
  val mime=if(file.extension=="jpg")"image/jpeg" else "image/"+file.extension
  require(options.outMimeType==mime && options.outWidth in 1..8192 && options.outHeight in 1..8192 && options.outWidth*options.outHeight<=12000000)
  val dir=File(root(ctx),UUID.randomUUID().toString())
  check(dir.mkdirs())
  try {
    if(mode=="image")file.copyTo(File(dir,target))
    else {
      var sample=1
      while(min(options.outWidth,options.outHeight)/sample>2160) sample*=2
      val art=requireNotNull(BitmapFactory.decodeFile(file.path,BitmapFactory.Options().apply { inSampleSize=sample }))
      try { story(dir,art,mode=="card") } finally { art.recycle() }
    }
    return dir.name
  }finally{ expire(ctx) }
}

internal fun instagram(id:String)=Intent("com.instagram.share.ADD_TO_STORY").apply {
  require(id.matches(Regex("[1-9][0-9]{3,31}")))
  setPackage(TARGET)
  putExtra("source_application",id)
  type="image/png"
  addFlags(READ)
}
internal fun send(activity:Activity,key:String,appId:String):Boolean{
  require(owned(key))
  val dir=File(root(activity),key)
  require(fresh(dir))
  fun asset(name:String):Uri{
    val file=File(dir,name)
    require(name in files && file.isFile)
    return uri(activity,file)
  }
  val story=File(dir,"story.png").exists()
  val target=if(story)"story.png" else files.single{it.startsWith("image.")&&File(dir,it).exists()}
  val flat=asset(target)
  if(appId.isEmpty()){
    val request=Intent(Intent.ACTION_SEND).apply {
      type=activity.contentResolver.getType(flat)
      putExtra(Intent.EXTRA_STREAM,flat)
      clipData=ClipData.newRawUri("Kroma",flat)
      addFlags(READ)
    }
    activity.startActivity(Intent.createChooser(request,"Share image"))
    return true
  }
  require(story)
  val card=File(dir,"card.png").exists()
  val background=if(card)asset("paper.png")else flat
  val request=instagram(appId).apply {
    setDataAndType(background,"image/png")
    clipData=ClipData.newRawUri("Kroma",background)
  }
  if(request.resolveActivity(activity.packageManager)==null)return false
  val sticker=if(card)asset("card.png")else null
  return try{
    activity.grantUriPermission(TARGET,background,READ)
    if(sticker!=null){
      request.putExtra("interactive_asset_uri",sticker)
      request.clipData!!.addItem(ClipData.Item(sticker))
      activity.grantUriPermission(TARGET,sticker,READ)
    }
    activity.startActivity(request)
    true
  } catch(_:RuntimeException) {
    activity.revokeUriPermission(background,READ)
    if(sticker!=null)activity.revokeUriPermission(sticker,READ)
    false
  }
}
