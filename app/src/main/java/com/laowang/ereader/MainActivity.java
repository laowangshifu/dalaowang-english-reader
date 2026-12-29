package com.laowang.ereader;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends AppCompatActivity {

    private static final String TAG = "DLWReader";
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final int REQ_IMPORT = 1001;
    private static final int REQ_EXPORT = 1002;

    private WebView webView;
    private TextToSpeech tts;
    private volatile boolean backHandledByJs = false;
    private boolean ttsReady = false;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private String pendingExportContent = null;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView.setWebContentsDebuggingEnabled(true);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setTextZoom(100);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(ASSET_HOST)
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                // 页内地址一律拦截：正文里的链接（目录/脚注）由前端 JS 接管跳转，避免 WebView 跳到不存在的 asset 文件
                if (ASSET_HOST.equals(uri.getHost())) return true;
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception e) {
                        toast("无法打开外部链接");
                    }
                    return true;
                }
                return false;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                Log.d(TAG, "JS: " + cm.message() + " @" + cm.sourceId() + ":" + cm.lineNumber());
                return true;
            }
        });
        webView.addJavascriptInterface(new Bridge(), "NativeBridge");
        webView.loadUrl("https://" + ASSET_HOST + "/assets/index.html");

        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                ttsReady = true;
                try {
                    tts.setLanguage(Locale.US);
                    tts.setSpeechRate(0.92f);
                } catch (Exception ignored) {
                }
            }
        });
    }

    // ------------------------------------------------------------------ 菜单/返回

    @Override
    public void onBackPressed() {
        if (webView == null) {
            finish();
            return;
        }
        // 前端通过 setBackHandled 同步告知是否有页内状态可回退（弹窗 / 查词面板 / 非书架页）。
        // 不用回调结果判断退出：WebView 处于错误页时 evaluateJavascript 可能不回调，导致返回键失灵。
        if (!backHandledByJs) {
            finish();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return (window.__onBack && window.__onBack()) ? '1' : '0'}catch(e){return '0'}})()",
                value -> {
                    if (value == null || !value.contains("1")) {
                        finish();
                    }
                });
    }

    @Override
    protected void onDestroy() {
        try {
            if (tts != null) tts.shutdown();
        } catch (Exception ignored) {
        }
        pool.shutdownNow();
        super.onDestroy();
    }

    // ------------------------------------------------------------------ TTS

    private void speak(String text) {
        if (!ttsReady || tts == null || text == null) return;
        String t = text.length() > 500 ? text.substring(0, 500) : text;
        tts.speak(t, TextToSpeech.QUEUE_FLUSH, null, "dlw");
    }

    // ------------------------------------------------------------------ 文件导入/导出

    private void pickImport() {
        Intent it = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        it.addCategory(Intent.CATEGORY_OPENABLE);
        it.setType("*/*");
        it.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                "application/epub+zip", "text/plain", "application/octet-stream"
        });
        startActivityForResult(it, REQ_IMPORT);
    }

    private void pickExport(final String name, final String content) {
        pendingExportContent = content;
        Intent it = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        it.addCategory(Intent.CATEGORY_OPENABLE);
        it.setType("text/plain");
        it.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(it, REQ_EXPORT);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (resultCode != RESULT_OK || data == null) return;
        Uri uri = data.getData();
        if (uri == null) return;
        if (requestCode == REQ_IMPORT) {
            final Uri furi = uri;
            toast("正在导入…");
            pool.execute(() -> {
                File tmp = null;
                try {
                    String displayName = queryDisplayName(furi);
                    tmp = new File(getCacheDir(), "import_tmp.dat");
                    InputStream in = getContentResolver().openInputStream(furi);
                    if (in == null) throw new Exception("无法读取文件");
                    FileOutputStream fo = new FileOutputStream(tmp);
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0) fo.write(buf, 0, n);
                    in.close();
                    fo.close();
                    JSONObject meta = BookStore.importFile(this, tmp, displayName);
                    finishImport(meta, null);
                } catch (Exception e) {
                    finishImport(null, e.getMessage() == null ? "导入失败" : e.getMessage());
                } finally {
                    if (tmp != null && tmp.exists()) tmp.delete();
                }
            });
        } else if (requestCode == REQ_EXPORT) {
            final String content = pendingExportContent;
            pendingExportContent = null;
            if (content == null) return;
            try {
                OutputStream out = getContentResolver().openOutputStream(uri);
                if (out != null) {
                    out.write(content.getBytes(StandardCharsets.UTF_8));
                    out.close();
                    toast("已导出");
                }
            } catch (Exception e) {
                toast("导出失败：" + e.getMessage());
            }
        }
    }

    private String queryDisplayName(Uri uri) {
        String name = null;
        try (android.database.Cursor c = getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) name = c.getString(idx);
            }
        } catch (Exception ignored) {
        }
        if (name == null) name = uri.getLastPathSegment();
        return name;
    }

    private void finishImport(final JSONObject meta, final String error) {
        runOnUiThread(() -> {
            try {
                String js = "window.__onImportResult && window.__onImportResult(" +
                        (error == null ? (meta == null ? "null" : meta.toString()) : JSONObject.quote(error)) + ")";
                webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    private void toast(final String msg) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show());
    }

    // ------------------------------------------------------------------ JS Bridge

    public class Bridge {

        @JavascriptInterface
        public String listBooks() {
            return BookStore.listBooks(MainActivity.this).toString();
        }

        @JavascriptInterface
        public String getBookMeta(String id) {
            try {
                JSONObject b = BookStore.getBook(MainActivity.this, id);
                if (b == null) return "";
                JSONObject m = new JSONObject();
                m.put("id", b.optString("id"));
                m.put("title", b.optString("title"));
                m.put("author", b.optString("author"));
                m.put("added", b.optLong("added"));
                m.put("hasCover", b.optBoolean("hasCover"));
                JSONArray chs = b.optJSONArray("chapters");
                JSONArray ts = new JSONArray();
                if (chs != null) {
                    for (int i = 0; i < chs.length(); i++) {
                        JSONObject ch = chs.optJSONObject(i);
                        ts.put(ch == null ? ("第 " + (i + 1) + " 章") : ch.optString("title"));
                    }
                }
                m.put("chapterTitles", ts);
                m.put("chapterCount", chs == null ? 0 : chs.length());
                return m.toString();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String getChapter(String id, int index) {
            return BookStore.getChapter(MainActivity.this, id, index);
        }

        @JavascriptInterface
        public String getBookText(String id) {
            return BookStore.getBookText(MainActivity.this, id);
        }

        @JavascriptInterface
        public String getCover(String id) {
            return BookStore.getCoverDataUrl(MainActivity.this, id);
        }

        @JavascriptInterface
        public boolean deleteBook(String id) {
            return BookStore.deleteBook(MainActivity.this, id);
        }

        @JavascriptInterface
        public void importBook() {
            runOnUiThread(() -> {
                try {
                    pickImport();
                } catch (Exception e) {
                    toast("无法打开文件选择器");
                }
            });
        }

        @JavascriptInterface
        public void exportText(String name, String content) {
            runOnUiThread(() -> {
                try {
                    pickExport(name, content);
                } catch (Exception e) {
                    toast("无法导出");
                }
            });
        }

        /** 前端告知：返回键是否由页内逻辑处理（弹窗/查词面板/阅读页等） */
        @JavascriptInterface
        public void setBackHandled(boolean handled) {
            backHandledByJs = handled;
        }

        /** 正文链接跳转：按锚点或原文件名找到目标章节，找不到返回 -1 */
        @JavascriptInterface
        public int findLinkTarget(String id, String file, String anchor) {
            return BookStore.findLinkTarget(MainActivity.this, id, file, anchor);
        }

        /** 用系统浏览器打开外部链接 */
        @JavascriptInterface
        public void openExternal(String url) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception e) {
                    toast("无法打开外部链接");
                }
            });
        }

        /** 首次启动把内置示例书导入书架 */
        @JavascriptInterface
        public void seedSamples() {
            pool.execute(() -> {
                try {
                    String[] names = getAssets().list("sample");
                    if (names == null) return;
                    for (String n : names) {
                        if (!n.endsWith(".epub")) continue;
                        File tmp = new File(getCacheDir(), "sample_" + n);
                        InputStream in = getAssets().open("sample/" + n);
                        FileOutputStream fo = new FileOutputStream(tmp);
                        byte[] buf = new byte[16384];
                        int r;
                        while ((r = in.read(buf)) > 0) fo.write(buf, 0, r);
                        in.close();
                        fo.close();
                        BookStore.importFile(MainActivity.this, tmp, n);
                        tmp.delete();
                    }
                    runOnUiThread(() -> {
                        try {
                            webView.evaluateJavascript("window.__onSamplesReady && window.__onSamplesReady()", null);
                        } catch (Exception ignored) {
                        }
                    });
                } catch (Exception e) {
                    Log.e(TAG, "seedSamples", e);
                }
            });
        }

        @JavascriptInterface
        public void speak(String text) {
            runOnUiThread(() -> speak(text));
        }

        @JavascriptInterface
        public void stopSpeak() {
            runOnUiThread(() -> {
                try {
                    if (tts != null) tts.stop();
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void toast(String msg) {
            MainActivity.this.toast(msg);
        }

        /** HTTP 请求（给 AI 接口用）：结果回调 window.__httpCb(cbId, status, body) */
        @JavascriptInterface
        public void http(final String url, final String headersJson, final String body, final String cbId) {
            pool.execute(() -> {
                int code = -1;
                String resp = "";
                HttpURLConnection conn = null;
                try {
                    conn = (HttpURLConnection) new URL(url).openConnection();
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(120000);
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    try {
                        JSONObject h = new JSONObject(headersJson == null || headersJson.isEmpty() ? "{}" : headersJson);
                        Iterator<String> keys = h.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            conn.setRequestProperty(k, h.optString(k));
                        }
                    } catch (Exception ignored) {
                    }
                    conn.setDoOutput(true);
                    OutputStream os = conn.getOutputStream();
                    os.write((body == null ? "" : body).getBytes(StandardCharsets.UTF_8));
                    os.close();
                    code = conn.getResponseCode();
                    InputStream in = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
                    if (in != null) {
                        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
                        in.close();
                        resp = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                    }
                } catch (Exception e) {
                    resp = e.getMessage() == null ? "网络错误" : e.getMessage();
                } finally {
                    if (conn != null) conn.disconnect();
                }
                final int fcode = code;
                final String fresp = resp;
                runOnUiThread(() -> {
                    try {
                        String js = "window.__httpCb && window.__httpCb(" + JSONObject.quote(cbId) + "," + fcode + "," + JSONObject.quote(fresp) + ")";
                        webView.evaluateJavascript(js, null);
                    } catch (Exception ignored) {
                    }
                });
            });
        }
    }
}