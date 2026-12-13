package com.orcamento.familia;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.OutputStream;

/* O app Orçamento: abre o site em tela cheia, guarda login e dados como o navegador,
   e resolve o que o WebView não faz sozinho (escolher arquivo, salvar arquivo, compartilhar). */
public class MainActivity extends Activity {
    static final String SITE = "https://matheusversa.github.io/Menos10app/orcamento/";
    static final int PICK = 1, SAVE = 2;
    private WebView web;
    private ValueCallback<Uri[]> pickCb;
    private byte[] pending;

    public class App {
        @JavascriptInterface public void share(final String text) {
            runOnUiThread(new Runnable() { public void run() {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, "Enviar"));
            }});
        }
        @JavascriptInterface public void save(final String name, final String mime, final String b64) {
            runOnUiThread(new Runnable() { public void run() {
                pending = Base64.decode(b64, Base64.DEFAULT);
                Intent i = new Intent("android.intent.action.CREATE_DOCUMENT");
                i.addCategory("android.intent.category.OPENABLE");
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, SAVE); } catch (Exception e) { pending = null; }
            }});
        }
        @JavascriptInterface public void retry() {
            runOnUiThread(new Runnable() { public void run() { web.loadUrl(SITE); }});
        }
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        try {
            Window w = getWindow();
            w.addFlags(0x80000000); // FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS
            w.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            Window.class.getMethod("setStatusBarColor", int.class).invoke(w, Color.rgb(0x1d, 0x35, 0x57));
        } catch (Exception ignored) { }
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                if (url.startsWith("https://matheusversa.github.io/Menos10app/") || url.startsWith("file:///android_asset/")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) { }
                return true;
            }
            @Override public void onReceivedError(WebView v, int code, String desc, String url) {
                if (url != null && url.startsWith(SITE)) v.loadUrl("file:///android_asset/offline.html");
            }
        });
        // também faz aparecer as janelas de confirmação (confirm/prompt) do app
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (pickCb != null) pickCb.onReceiveValue(null);
                pickCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory("android.intent.category.OPENABLE");
                i.setType("*/*");
                try { startActivityForResult(Intent.createChooser(i, "Escolher arquivo"), PICK); }
                catch (Exception e) { pickCb = null; return false; }
                return true;
            }
        });
        web.addJavascriptInterface(new App(), "AndroidApp");
        setContentView(web);
        if (saved != null) web.restoreState(saved);
        else web.loadUrl(SITE);
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == PICK) {
            if (pickCb != null) {
                Uri u = (res == RESULT_OK && data != null) ? data.getData() : null;
                pickCb.onReceiveValue(u != null ? new Uri[]{u} : null);
                pickCb = null;
            }
        } else if (req == SAVE) {
            if (res == RESULT_OK && data != null && data.getData() != null && pending != null) {
                try {
                    OutputStream o = getContentResolver().openOutputStream(data.getData());
                    o.write(pending); o.close();
                    web.loadUrl("javascript:toast('Arquivo salvo')");
                } catch (Exception e) {
                    web.loadUrl("javascript:toast('Não consegui salvar o arquivo')");
                }
            }
            pending = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
