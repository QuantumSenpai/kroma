package studio.kroma.receiver;

import android.app.Activity;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.util.Log;
import java.io.InputStream;

// Disposable emulator receiver. Never log URIs or save content.
public final class Receive extends Activity {
  private static final String TAG = "KromaTest";
  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    Intent i = getIntent();
    boolean story = "com.instagram.share.ADD_TO_STORY".equals(i.getAction());
    if (!(story || Intent.ACTION_SEND.equals(i.getAction())) ||
        (i.getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0 ||
        !"image/png".equals(i.getType())) throw new AssertionError();
    Uri image = story ? i.getData() : i.getParcelableExtra(Intent.EXTRA_STREAM);
    Uri card = i.getParcelableExtra("interactive_asset_uri");
    if (story && (!"receiver-only".equals(i.getStringExtra("source_application")) ||
        !getPackageName().equals(i.getPackage()) || card == null)) throw new AssertionError();
    new Handler(getMainLooper()).postDelayed(()->{
      check(image,1080,1920);
      if (card!=null) check(card,640,480);
      try {
        getContentResolver().openInputStream(Uri.parse("content://studio.kroma.android.kroma.images/images/not-owned.png"));
        throw new AssertionError();
      } catch (SecurityException expected) {
        Log.i(TAG, (story?"card+background":"chooser")+" read OK after delay, sibling denied");
      } catch (Exception e) {throw new AssertionError();}
      finish();
    },2000);
    if(story) new Handler(getMainLooper()).postDelayed(()->{
      check(image,1080,1920);
      try(InputStream in=getContentResolver().openInputStream(card)){
        if(in.read()!=137)throw new AssertionError();
        Log.i(TAG,"sticker still readable after finish");
      } catch(Exception e){throw new AssertionError();}
    },4000);
  }
  private void check(Uri uri,int w,int h){
    if (!"content".equals(uri.getScheme()) || !"studio.kroma.android.kroma.images".equals(uri.getAuthority())) throw new AssertionError();
    try(InputStream in=getContentResolver().openInputStream(uri)){
      android.graphics.Bitmap bitmap=BitmapFactory.decodeStream(in);
      if(bitmap.getWidth()!=w || bitmap.getHeight()!=h || (w==640&&bitmap.getPixel(0,0)!=0))throw new AssertionError();
      bitmap.recycle();
    }catch(Exception e){throw new AssertionError();}
  }
}
