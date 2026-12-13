package android.webkit;
import android.content.Intent;
import android.net.Uri;
/* Só para compilar: o escolhedor de arquivos é do Android 5+. No aparelho vale a classe real. */
public class WebChromeClient {
    public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) { return false; }
    public static abstract class FileChooserParams {
        public abstract Intent createIntent();
        public static Uri[] parseResult(int resultCode, Intent data) { return null; }
    }
}
