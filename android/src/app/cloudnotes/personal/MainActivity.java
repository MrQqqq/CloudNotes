package app.cloudnotes.personal;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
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

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String LOCAL = "https://appassets.androidplatform.net/";
    private static final int PICK_FILE = 31, SAVE_FILE = 32, PICK_TREE = 33;
    private static final int MAX_PICKED = 80;
    private static final long MAX_BOOK = 200L * 1024 * 1024;
    private static final String[] BOOK_EXT = {
        ".epub", ".txt", ".text", ".mobi", ".prc", ".azw", ".azw3", ".kf8", ".pdb", ".pdf",
        ".fb2", ".fbz", ".html", ".htm", ".xhtml", ".xht", ".md", ".markdown", ".mdown",
        ".docx", ".odt"
    };
    private final ExecutorService network = Executors.newFixedThreadPool(3);
    private final Bridge bridge = new Bridge();
    private final Object pickedLock = new Object();
    private final ArrayList<PickedBook> picked = new ArrayList<>();
    private SharedPreferences prefs;
    private FrameLayout frame;
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private int folderScanId;
    private volatile boolean destroyed;

    private static final class PickedBook {
        final File file;
        final String name;
        final long size;
        PickedBook(File file, String name, long size) {
            this.file = file;
            this.name = name;
            this.size = size;
        }
    }

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    public void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = getSharedPreferences("cloudnotes", MODE_PRIVATE);
        frame = new FrameLayout(this);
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
        applyChrome("#F4F7F8", false);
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
                // DocumentsUI 的「文档」分类通常不列出 .mobi。直接打开下载目录，方便点选原文件。
                if (!image && Build.VERSION.SDK_INT >= 26) {
                    intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(
                        "content://com.android.externalstorage.documents/document/primary%3ADownload"));
                }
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
                Map<String,String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
                      "img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; frame-src 'none'; base-uri 'none'; form-action 'none'");
                if (path.matches("picked/[0-9]{1,4}")) {
                    File file = pickedFile(Integer.parseInt(path.substring(7)));
                    if (file != null) {
                        try {
                            return new WebResourceResponse("application/octet-stream", null, 200, "OK",
                                headers, new FileInputStream(file));
                        } catch (IOException ignored) { }
                    }
                }
                if (path.matches("(?:assets/|fonts/)?[A-Za-z0-9._-]+\\.(html|css|js|svg|png|webmanifest|woff2)") &&
                    !path.equals("sw.js")) {
                    String mime = path.endsWith(".js") ? "application/javascript" :
                        path.endsWith(".css") ? "text/css" : path.endsWith(".html") ? "text/html" :
                        path.endsWith(".png") ? "image/png" : path.endsWith(".svg") ? "image/svg+xml" :
                        path.endsWith(".woff2") ? "font/woff2" : "application/manifest+json";
                    try {
                        boolean binary = path.endsWith(".png") || path.endsWith(".woff2");
                        return new WebResourceResponse(mime, binary ? null : "UTF-8",200,
                            "OK",headers,getAssets().open("web/"+path));
                    } catch (IOException ignored) { }
                }
            }
            if (!url.startsWith("http://") && !url.startsWith("https://")) return null;
            return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",
                    new HashMap<>(),new ByteArrayInputStream(new byte[0]));
        }
    }

    private void applyChrome(String color, boolean dark) {
        int parsed;
        try {
            parsed = Color.parseColor(color);
        } catch (IllegalArgumentException ignored) {
            return;
        }
        if (frame != null) frame.setBackgroundColor(parsed);
        if (web != null) web.setBackgroundColor(parsed);
        Window window = getWindow();
        window.setStatusBarColor(parsed);
        window.setNavigationBarColor(parsed);
        if (Build.VERSION.SDK_INT >= 29) window.setNavigationBarContrastEnforced(false);
        View decor = window.getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                    WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(dark ? 0 : light, light);
            }
        } else {
            int flags = decor.getSystemUiVisibility();
            if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 27) {
                if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                else flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            decor.setSystemUiVisibility(flags);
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

        @JavascriptInterface public void setChrome(final String color, final boolean dark) {
            runOnUiThread(() -> {
                if (!destroyed) applyChrome(color, dark);
            });
        }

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

        @JavascriptInterface public String pickedBooks() {
            return pickedJson();
        }

        @JavascriptInterface public void scanFolder(final int id) {
            runOnUiThread(() -> {
                if (destroyed) {
                    respond(id, 0, "{\"error\":\"应用已关闭\"}");
                    return;
                }
                folderScanId = id;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                // Android 不允许把下载目录或内部存储根目录整目录授权给应用。
                if (Build.VERSION.SDK_INT >= 26) {
                    intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, Uri.parse(
                        "content://com.android.externalstorage.documents/document/primary%3ADocuments"));
                }
                try { startActivityForResult(intent, PICK_TREE); }
                catch (ActivityNotFoundException e) {
                    folderScanId = 0;
                    respond(id, 400, "{\"error\":\"请先安装系统文件管理器\"}");
                }
            });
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
            final ValueCallback<Uri[]> callback = picker;
            picker=null;
            final Uri[] uris = result==RESULT_OK ? pickedUris(data) : null;
            network.execute(() -> {
                materialize(uris);
                runOnUiThread(() -> {
                    if (!destroyed) callback.onReceiveValue(uris);
                });
            });
        } else if (request==PICK_TREE) {
            final int id = folderScanId;
            folderScanId = 0;
            if (id==0) return;
            if (result!=RESULT_OK || data==null || data.getData()==null) {
                respond(id, 200, "{\"cancelled\":true,\"books\":[]}");
                return;
            }
            final Uri tree = data.getData();
            network.execute(() -> {
                try {
                    scanTree(tree);
                    respond(id, 200, "{\"books\":" + pickedJson() + "}");
                } catch (Exception e) {
                    clearPicked();
                    respond(id, 400, "{\"error\":\"无法读取这个文件夹，请改用「选择电子书」。\"}");
                }
            });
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

    private File pickedDir() {
        File dir = new File(getCacheDir(), "picked");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private void clearPicked() {
        synchronized (pickedLock) {
            for (PickedBook book : picked) book.file.delete();
            picked.clear();
            File[] leftovers = pickedDir().listFiles();
            if (leftovers != null) for (File file : leftovers) file.delete();
        }
    }

    private File pickedFile(int index) {
        synchronized (pickedLock) {
            return index >= 0 && index < picked.size() ? picked.get(index).file : null;
        }
    }

    private String pickedJson() {
        synchronized (pickedLock) {
            JSONArray books = new JSONArray();
            try {
                for (int i = 0; i < picked.size(); i++) {
                    PickedBook book = picked.get(i);
                    books.put(new JSONObject().put("id", i).put("name", book.name).put("size", book.size));
                }
            } catch (Exception ignored) { }
            return books.toString();
        }
    }

    private void materialize(Uri[] uris) {
        clearPicked();
        if (uris == null) return;
        for (Uri uri : uris) {
            if (pickedCount() >= MAX_PICKED) break;
            copyUri(uri, displayName(uri));
        }
    }

    private int pickedCount() {
        synchronized (pickedLock) { return picked.size(); }
    }

    private String displayName(Uri uri) {
        Cursor cursor = null;
        try {
            cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null && !name.trim().isEmpty()) return name.trim();
            }
        } catch (Exception ignored) {
        } finally {
            if (cursor != null) cursor.close();
        }
        String last = uri.getLastPathSegment();
        return last == null || last.trim().isEmpty() ? "未命名书籍" : last.trim();
    }

    private void copyUri(Uri uri, String name) {
        File dest = new File(pickedDir(), "book-" + pickedCount());
        InputStream in = null;
        OutputStream out = null;
        try {
            in = getContentResolver().openInputStream(uri);
            if (in == null) return;
            out = new FileOutputStream(dest);
            byte[] buffer = new byte[32768];
            long total = 0;
            int n;
            while ((n = in.read(buffer)) != -1) {
                total += n;
                if (total > MAX_BOOK) throw new IOException("too large");
                out.write(buffer, 0, n);
            }
            out.close();
            out = null;
            if (total <= 0) {
                dest.delete();
                return;
            }
            synchronized (pickedLock) {
                picked.add(new PickedBook(dest, safeName(name), total));
            }
        } catch (Exception e) {
            dest.delete();
        } finally {
            if (in != null) try { in.close(); } catch (IOException ignored) {}
            if (out != null) try { out.close(); } catch (IOException ignored) {}
        }
    }

    private String safeName(String name) {
        String cleaned = name.replace('\\', '_').replace('/', '_').trim();
        return cleaned.isEmpty() ? "未命名书籍" : cleaned;
    }

    private void scanTree(Uri tree) throws Exception {
        clearPicked();
        walkTree(tree, DocumentsContract.getTreeDocumentId(tree), 0);
    }

    private void walkTree(Uri tree, String documentId, int depth) throws Exception {
        if (depth > 6 || pickedCount() >= MAX_PICKED) return;
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, documentId);
        Cursor cursor = null;
        try {
            cursor = getContentResolver().query(children, new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE
            }, null, null, null);
            if (cursor == null) return;
            ArrayList<String> folders = new ArrayList<>();
            ArrayList<String> ids = new ArrayList<>();
            ArrayList<String> names = new ArrayList<>();
            while (cursor.moveToNext()) {
                String id = cursor.getString(0);
                String name = cursor.getString(1);
                String mime = cursor.getString(2);
                long size = cursor.isNull(3) ? -1 : cursor.getLong(3);
                if (id == null) continue;
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    folders.add(id);
                    continue;
                }
                if (size > MAX_BOOK) continue;
                ids.add(id);
                names.add(name == null ? "" : name);
            }
            cursor.close();
            cursor = null;
            for (int i = 0; i < ids.size() && pickedCount() < MAX_PICKED; i++) {
                Uri file = DocumentsContract.buildDocumentUriUsingTree(tree, ids.get(i));
                String name = names.get(i);
                if (looksLikeBook(name) || sniffBook(file)) copyUri(file, name.isEmpty() ? displayName(file) : name);
            }
            for (String folder : folders) walkTree(tree, folder, depth + 1);
        } finally {
            if (cursor != null) cursor.close();
        }
    }

    private boolean looksLikeBook(String name) {
        String lower = name.toLowerCase(Locale.US);
        if (lower.endsWith(".fb2.zip")) return true;
        for (String ext : BOOK_EXT) if (lower.endsWith(ext)) return true;
        return false;
    }

    private boolean sniffBook(Uri uri) {
        InputStream in = null;
        try {
            in = getContentResolver().openInputStream(uri);
            if (in == null) return false;
            byte[] head = new byte[68];
            int n = 0;
            while (n < head.length) {
                int r = in.read(head, n, head.length - n);
                if (r < 0) break;
                n += r;
            }
            if (n >= 68) {
                String palm = new String(head, 60, 8, "ISO-8859-1");
                if ("BOOKMOBI".equals(palm) || "TEXtREAd".equals(palm)) return true;
            }
            return n >= 5 && head[0] == '%' && head[1] == 'P' && head[2] == 'D' && head[3] == 'F' && head[4] == '-';
        } catch (Exception e) {
            return false;
        } finally {
            if (in != null) try { in.close(); } catch (IOException ignored) {}
        }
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
        clearPicked();
        bridge.abortExport();
        network.shutdown();
        web.removeJavascriptInterface("CloudNotesNative");
        web.destroy();
        super.onDestroy();
    }
}
