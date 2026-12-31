package app.cloudnotes.personal;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String LOCAL = "https://appassets.androidplatform.net/";
    private static final int PICK_FILE = 31, SAVE_FILE = 32;
    private final ExecutorService network = Executors.newFixedThreadPool(3);
    private final Bridge bridge = new Bridge();
    private SharedPreferences prefs;
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private volatile boolean destroyed;

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("cloudnotes", MODE_PRIVATE);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(0xffffffff);
        web = new WebView(this);
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        // File pickers return content:// URIs. Disabling content access makes
        // WebView hand back empty File objects, which hides MOBI and other books.
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setTextZoom(100);
        web.setWebViewClient(new LocalFiles());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = params.getAcceptTypes();
                boolean image = types.length > 0 && types[0].startsWith("image/");
                intent.setType(image ? "image/*" : "*/*");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                if (!image && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(intent, PICK_FILE); }
                catch (ActivityNotFoundException e) {
                    picker.onReceiveValue(null);
                    picker = null;
                    message("请先安装系统文件管理器");
                }
                return true;
            }
        });
        web.addJavascriptInterface(bridge, "CloudNotesNative");
        web.loadUrl(LOCAL);
    }

    private final class LocalFiles extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri.toString().equals(LOCAL)) return false;
            String scheme = uri.getScheme();
            if (request.isForMainFrame() && request.hasGesture() &&
                ("http".equals(scheme) || "https".equals(scheme) || "mailto".equals(scheme))) {
                try { startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException e) { message("未找到可以打开此链接的应用"); }
            }
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (url.startsWith(LOCAL) && "GET".equals(request.getMethod())) {
                String path = url.substring(LOCAL.length());
                if (path.isEmpty()) path = "index.html";
                if (path.matches("(?:assets/)?[A-Za-z0-9_-]+\\.(html|css|js|svg|png|webmanifest)") &&
                    !path.equals("sw.js")) {
                    String mime = path.endsWith(".js") ? "application/javascript" :
                        path.endsWith(".css") ? "text/css" : path.endsWith(".html") ? "text/html" :
                        path.endsWith(".png") ? "image/png" : path.endsWith(".svg") ? "image/svg+xml" :
                        "application/manifest+json";
                    Map<String,String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    headers.put("X-Content-Type-Options", "nosniff");
                    headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
                          "img-src 'self' data: blob:; manifest-src 'self'; frame-src 'none'; base-uri 'none'; form-action 'none'");
                    try {
                        return new WebResourceResponse(mime, path.endsWith(".png") ? null : "UTF-8",200,
                            "OK",headers,getAssets().open("web/"+path));
                    } catch (IOException ignored) { }
                }
            }
            return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",
                    new HashMap<>(),new ByteArrayInputStream(new byte[0]));
        }
    }

    private void message(String text) {
        runOnUiThread(() -> {
            if (!destroyed) Toast.makeText(this,text,Toast.LENGTH_LONG).show();
        });
    }

    private void respond(int id, int status, String json) {
        String js = "window.cloudNotesResponse && window.cloudNotesResponse("+id+","+status+","+
                JSONObject.quote(json)+")";
        runOnUiThread(() -> {
            if (!destroyed) web.evaluateJavascript(js,null);
        });
    }

    /** Only the bundled page can call these methods. Responses never expose session cookies. */
    private final class Bridge {
        private File exportFile;
        private OutputStream exportStream;
        private String exportName, exportMime;

        @JavascriptInterface public String server() { return prefs.getString("origin",""); }

        @JavascriptInterface public void connect(int id, String input) {
            network.execute(() -> {
                try {
                    String target = SyncTransport.normalize(input);
                    SyncTransport.Reply health = SyncTransport.request(target,"health","","","");
                    String app = new JSONObject(health.json).optString("app");
                    if (health.status!=200 || !("cloudnotes".equals(app) || "xuye".equals(app)))
                        throw new IOException("Not a CloudNotes server");
                    if (!prefs.edit().putString("origin",target).commit()) throw new IOException("No storage");
                    respond(id,200,"{}");
                } catch (IllegalArgumentException e) {
                    respond(id,400,"{\"error\":\"请使用完整的 HTTPS 服务地址，或电脑显示的局域网 HTTP 地址。\"}");
                } catch (Exception e) {
                    respond(id,0,"{\"error\":\"无法连接 CloudNotes，请检查地址、证书和网络，并确认电脑已开启连接。\"}");
                }
            });
        }

        @JavascriptInterface public void request(int id, String path, String body, String account) {
            final String target = server();
            network.execute(() -> {
                try {
                    if (target.isEmpty()) throw new IOException("Unknown server");
                    String key = "session:"+target;
                    String session = prefs.getString(key,"");
                    SyncTransport.Reply response = SyncTransport.request(target,path,body,account,session);
                    if (response.newSession != null &&
                        !prefs.edit().putString(key,response.newSession).commit()) throw new IOException("No storage");
                    respond(id,response.status,response.json);
                } catch (Exception e) {
                    respond(id,0,"{\"error\":\"暂时无法连接同步服务，本机仍可编辑。\"}");
                }
            });
        }

        @JavascriptInterface public synchronized boolean beginExport(String name,String type) {
            if (exportFile!=null || name==null || type==null ||
                    !name.matches("[^/\\\\:\\p{Cc}]{1,150}\\.(md|zip|json|docx|pdf|epub|html|txt|xlsx)")) return false;
            switch (name.substring(name.lastIndexOf('.')+1)) {
                case "md": if (!type.equals("text/markdown")) return false; break;
                case "zip": if (!type.equals("application/zip")) return false; break;
                case "json": if (!type.equals("application/json")) return false; break;
                case "docx": if (!type.equals("application/vnd.openxmlformats-officedocument.wordprocessingml.document")) return false; break;
                case "pdf": if (!type.equals("application/pdf")) return false; break;
                case "epub": if (!type.equals("application/epub+zip")) return false; break;
                case "html": if (!type.equals("text/html")) return false; break;
                case "txt": if (!type.equals("text/plain")) return false; break;
                case "xlsx": if (!type.equals("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")) return false; break;
                default: return false;
            }
            try {
                exportName=name;
                exportMime=type;
                exportFile=File.createTempFile("cloudnotes-", ".export", getCacheDir());
                exportStream=new FileOutputStream(exportFile);
                return true;
            } catch (IOException e) { abortExport(); return false; }
        }

        @JavascriptInterface public synchronized boolean appendExport(String chunk) {
            if (exportStream==null || chunk.length()>65536) return false;
            try { exportStream.write(Base64.decode(chunk,Base64.NO_WRAP)); return true; }
            catch (Exception e) { abortExport(); return false; }
        }

        @JavascriptInterface public synchronized void finishExport() {
            if (exportStream==null) return;
            try { exportStream.close(); exportStream=null; }
            catch (IOException e) { abortExport(); message("本机空间不足，导出失败"); return; }
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(exportMime).putExtra(Intent.EXTRA_TITLE,exportName);
            runOnUiThread(() -> {
                try { startActivityForResult(intent,SAVE_FILE); }
                catch (ActivityNotFoundException e) { abortExport(); message("未找到系统文件管理器"); }
            });
        }

        @JavascriptInterface public synchronized void abortExport() {
            if (exportStream!=null) try { exportStream.close(); } catch (IOException ignored) {}
            exportStream=null;
            if (exportFile!=null) exportFile.delete();
            exportFile=null;
        }

        synchronized void writeTo(Uri destination) {
            if (destination==null || exportFile==null) { abortExport(); return; }
            final File ready=exportFile;
            exportFile=null;
            network.execute(() -> {
                try {
                    try (InputStream in=new FileInputStream(ready);
                         OutputStream out=getContentResolver().openOutputStream(destination,"wt")) {
                        if (out==null) throw new IOException("No file selected");
                        byte[] buffer=new byte[32768];
                        int n;
                        while ((n=in.read(buffer))!=-1) out.write(buffer,0,n);
                    }
                    message("已保存到所选位置");
                } catch (IOException | RuntimeException e) { message("导出失败，请检查存储空间并重试"); }
                finally { ready.delete(); }
            });
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request,result,data);
        if (request==PICK_FILE && picker!=null) {
            picker.onReceiveValue(result==RESULT_OK ? pickedUris(data) : null);
            picker=null;
        } else if (request==SAVE_FILE) {
            Uri uri = result==RESULT_OK && data!=null ? data.getData() : null;
            if (uri!=null && !"content".equals(uri.getScheme())) uri=null;
            bridge.writeTo(uri);
        }
    }

    private Uri[] pickedUris(Intent data) {
        if (data==null) return null;
        ClipData clip = data.getClipData();
        if (clip!=null && clip.getItemCount()>0) {
            Uri[] uris = new Uri[clip.getItemCount()];
            int n = 0;
            for (int i=0; i<clip.getItemCount(); i++) {
                Uri uri = clip.getItemAt(i).getUri();
                if (uri!=null && "content".equals(uri.getScheme())) uris[n++] = uri;
            }
            if (n==0) return null;
            if (n==uris.length) return uris;
            Uri[] trimmed = new Uri[n];
            System.arraycopy(uris, 0, trimmed, 0, n);
            return trimmed;
        }
        Uri uri = data.getData();
        return uri!=null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null;
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.cloudNotesBack && window.cloudNotesBack()", result -> {
            if (!"true".equals(result)) moveTaskToBack(true);
        });
    }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() {
        destroyed=true;
        if (picker!=null) picker.onReceiveValue(null);
        bridge.abortExport();
        network.shutdown();
        web.removeJavascriptInterface("CloudNotesNative");
        web.destroy();
        super.onDestroy();
    }
}
