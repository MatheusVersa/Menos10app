package com.menos10.plano;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    static final String SITE = "https://matheusversa.github.io/Menos10app/";
    private WebView web;

    public class Store {
        private final SharedPreferences prefs;
        Store(SharedPreferences p) { prefs = p; }
        @JavascriptInterface public String get() { return prefs.getString("state", null); }
        @JavascriptInterface public void set(String v) { prefs.edit().putString("state", v).apply(); }
        @JavascriptInterface public void share(final String text) {
            runOnUiThread(new Runnable() { public void run() {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_SUBJECT, "Backup Menos 10 kg");
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, "Guardar backup"));
            }});
        }
        @JavascriptInterface public void copy(final String text) {
            runOnUiThread(new Runnable() { public void run() {
                ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("Backup Menos 10 kg", text));
            }});
        }
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        int green = Color.rgb(0x1d, 0x5c, 0x3a);
        try {
            Window w = getWindow();
            w.addFlags(0x80000000); // FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS
            w.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            Window.class.getMethod("setStatusBarColor", int.class).invoke(w, green);
        } catch (Exception ignored) { }
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                if (url.startsWith(SITE) || url.startsWith("file:///android_asset/")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { }
                return true;
            }
            @Override public void onReceivedError(WebView v, int code, String desc, String url) {
                if (url != null && url.startsWith(SITE)) v.loadUrl("file:///android_asset/offline.html");
            }
        });
        web.addJavascriptInterface(new Store(getSharedPreferences("plano", MODE_PRIVATE)), "AndroidStore");
        web.addJavascriptInterface(new Nav(), "AndroidNav");
        setContentView(web);
        if (saved != null) web.restoreState(saved);
        else web.loadUrl(SITE);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    public class Nav {
        @JavascriptInterface public void retry() {
            runOnUiThread(new Runnable() { public void run() { web.loadUrl(SITE); }});
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
