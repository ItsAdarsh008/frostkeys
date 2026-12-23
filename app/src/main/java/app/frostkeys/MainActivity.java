package app.frostkeys;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Hosts the game page and gives it what a web page can't do itself. */
public class MainActivity extends Activity {
    static final String ORIGIN = "https://app.frostkeys/";
    private static final int PICK = 7, MIC = 9;
    /** The only hosts the app fetches from. */
    private static final String[] HOSTS = {"open.spotify.com", "spotify.link", "spotify.app.link", "www.youtube.com",
            "itunes.apple.com", "api.deezer.com", "api.song.link", "lrclib.net", ".itunes.apple.com", ".mzstatic.com", ".dzcdn.net",
            ".deezer.com", ".spotifycdn.com", ".scdn.co", ".ytimg.com"};

    private final ExecutorService io = Executors.newFixedThreadPool(4);
    private FrameLayout root;
    private WebView web;
    private Video video;
    private volatile Hearing hearing;
    private String shared = "";
    private int pickId, micId;
    private boolean pickImage;
    private volatile String selfTest = "";
    /** The music app songs are sent to. */
    static String player = Hop.SPOTIFY;
    private volatile boolean front;
    private volatile long musicAt;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window w = getWindow();
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        w.setNavigationBarContrastEnforced(false);
        WindowManager.LayoutParams lp = w.getAttributes();
        lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        lp.preferredRefreshRate = 120f;
        w.setAttributes(lp);
        w.setDecorFitsSystemWindows(false);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);

        mediaDir().mkdirs();
        store().mkdirs();
        root = new FrameLayout(this);
        web = new WebView(this);
        web.setBackgroundColor(0xFF1B2350);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        web.setWebViewClient(new Pages());
        web.addJavascriptInterface(new Bridge(), "Native");
        root.setOnApplyWindowInsetsListener((v, in) -> {
            Insets i = in.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            js("window.__insets&&__insets(" + i.top / density() + "," + i.bottom / density() + ")");
            return WindowInsets.CONSUMED;
        });
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
        }
        if (state == null) take(getIntent());
        web.loadUrl(ORIGIN + "index.html");
    }

    private float density() {
        return getResources().getDisplayMetrics().density;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        take(i);
    }

    @Override
    protected void onPause() {
        front = false;
        if (hearing != null) hearing.front = false;
        js("window.__hide&&__hide()");
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        front = true;
        if (hearing != null) hearing.front = true;
        js("window.__show&&__show()");
    }

    @Override
    protected void onDestroy() {
        hear(false);
        io.shutdownNow();
        if (video != null) video.close();
        web.destroy();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        back();
    }

    private void back() {
        web.evaluateJavascript("window.__back?__back():false", r -> {
            if (!"true".equals(r)) moveTaskToBack(true);
        });
    }

    /** Song links arrive as shared text, audio files as a shared stream. */
    @SuppressWarnings("deprecation")
    private void take(Intent i) {
        if (i != null && i.hasExtra("selftest")) {
            selfTest = String.valueOf(i.getStringExtra("selftest"));
            if (i.hasExtra("player")) player = i.getStringExtra("player");
            js("window.__selftest&&__selftest()");
        }
        if (i == null || !Intent.ACTION_SEND.equals(i.getAction())) return;
        Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM);
        String type = String.valueOf(i.getType());
        if (u != null && type.startsWith("audio/")) {
            io.execute(() -> {
                try {
                    share(copyIn(u, "f" + System.currentTimeMillis()));
                } catch (Exception e) {
                    js("toast('Couldn’t open that file')");
                }
            });
        } else {
            String t = i.getStringExtra(Intent.EXTRA_TEXT);
            if (t != null) share("{\"text\":" + JSONObject.quote(t) + "}");
        }
    }

    private void share(String json) {
        synchronized (this) {
            shared = json;
        }
        js("window.__share&&__share()");
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != PICK) return;
        final int id = pickId;
        final String key = pickImage ? "photo" : "f" + System.currentTimeMillis();
        final Uri u = res == RESULT_OK && data != null ? data.getData() : null;
        if (u == null) {
            reply(id, true, "");
            return;
        }
        io.execute(() -> {
            try {
                reply(id, true, copyIn(u, key));
            } catch (Exception e) {
                reply(id, false, "Couldn’t open that file");
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] names, int[] got) {
        super.onRequestPermissionsResult(req, names, got);
        if (req == MIC) reply(micId, true, got.length > 0 && got[0] == PackageManager.PERMISSION_GRANTED ? "yes" : "no");
    }

    private String copyIn(Uri u, String key) throws IOException {
        // Only files handed over by other apps, never paths into this app's own storage.
        if (!"content".equals(u.getScheme())) throw new IOException("unsupported source");
        String name = "Audio";
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
        }
        try (InputStream in = getContentResolver().openInputStream(u)) {
            if (in == null) throw new IOException("empty");
            save(in, new File(mediaDir(), key), 200L << 20);
        }
        return "{\"key\":\"" + key + "\",\"name\":" + JSONObject.quote(name) + "}";
    }

    private File mediaDir() {
        return new File(getFilesDir(), "media");
    }

    private File store() {
        return new File(getFilesDir(), "store");
    }

    private static String clean(String k) {
        return k.replaceAll("[^A-Za-z0-9_.-]", "_").replace("..", "_");
    }

    private static void save(InputStream in, File to, long max) throws IOException {
        File tmp = new File(to.getPath() + ".part");
        try (OutputStream out = new FileOutputStream(tmp)) {
            pump(in, out, max);
        } catch (IOException e) {
            tmp.delete();
            throw e;
        }
        if (!tmp.renameTo(to)) throw new IOException("save failed");
    }

    private static void pump(InputStream in, OutputStream out, long max) throws IOException {
        byte[] b = new byte[65536];
        long total = 0;
        for (int n; (n = in.read(b)) > 0; ) {
            total += n;
            if (total > max) throw new IOException("That file is too large");
            out.write(b, 0, n);
        }
    }

    void js(String code) {
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    private void reply(int id, boolean ok, String v) {
        js("__native(" + id + "," + ok + "," + JSONObject.quote(v == null ? "" : v) + ")");
    }

    private void hear(boolean on) {
        Hearing h = hearing;
        if (on && h == null) {
            hearing = new Hearing(getSystemService(AudioManager.class));
            hearing.front = front;
            hearing.start();
        } else if (!on && h != null) {
            hearing = null;
            h.quit();
        }
    }

    /** The same thing a headset button does: whichever music app is active reacts. */
    private void press(int code) {
        AudioManager am = getSystemService(AudioManager.class);
        long t = SystemClock.uptimeMillis();
        am.dispatchMediaKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0));
        am.dispatchMediaKeyEvent(new KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0));
    }

    /** Waits for the music app to start playing, then brings the game back to the front. */
    private void returnWhenPlaying() {
        final AudioManager am = getSystemService(AudioManager.class);
        final Handler h = new Handler(Looper.getMainLooper());
        final long start = SystemClock.uptimeMillis();
        final boolean wasPlaying = am.isMusicActive();
        musicAt = 0;
        h.postDelayed(new Runnable() {
            @Override
            public void run() {
                long t = SystemClock.uptimeMillis();
                if (t - start > 60000 || isDestroyed()) return;
                boolean playing = am.isMusicActive() && (!wasPlaying || t - start > 1600);
                if (playing && musicAt == 0) musicAt = t;
                if (!playing) musicAt = 0;
                if (playing && t - musicAt > 450) { // allowed for ten seconds after Hop closes; later the player comes back by hand
                    if (!front && t - start < 9500) startActivity(new Intent(MainActivity.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return;
                }
                h.postDelayed(this, 120);
            }
        }, 300);
    }

    private static HttpURLConnection open(String url) throws IOException {
        for (int hop = 0; hop < 6; hop++) {
            URL u = new URL(url);
            boolean ok = false;
            for (String h : HOSTS) ok |= h.startsWith(".") ? u.getHost().endsWith(h) : u.getHost().equals(h);
            if (!ok || !"https".equals(u.getProtocol())) throw new IOException("HTTP blocked " + u.getHost());
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(12000);
            c.setReadTimeout(20000);
            c.setRequestProperty("User-Agent", "lrclib.net".equals(u.getHost()) ? "Frostkeys (https://github.com/ItsAdarsh008/frostkeys)" : "Mozilla/5.0 (Linux; Android 15) Frostkeys/2.0"); // lrclib.net asks apps to say who they are
            c.setRequestProperty("Accept-Language", Locale.getDefault().toLanguageTag());
            int code = c.getResponseCode();
            String next = c.getHeaderField("Location");
            if (code >= 300 && code < 400 && next != null) {
                url = new URL(u, next).toString();
                c.disconnect();
                continue;
            }
            if (code != 200) throw new IOException("HTTP " + code);
            return c;
        }
        throw new IOException("HTTP redirect loop");
    }

    private void pick(int id, boolean image) {
        pickId = id;
        pickImage = image;
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "audio/*");
        try {
            startActivityForResult(i, PICK);
        } catch (RuntimeException e) {
            reply(id, false, "No file picker found");
        }
    }

    private void mic(int id) {
        micId = id;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) reply(id, true, "yes");
        else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC);
    }

    private final Clicks clicks = new Clicks();

    private final class Bridge {
        @JavascriptInterface
        public void request(int id, String op, String a, String b) {
            switch (op) {
                case "pick":
                case "pickimg":
                    runOnUiThread(() -> pick(id, op.equals("pickimg")));
                    return;
                case "mic":
                    runOnUiThread(() -> mic(id));
                    return;
                case "get":
                case "save":
                    io.execute(() -> fetch(id, op.equals("save"), a, b));
                    return;
                default:
                    reply(id, false, "unknown");
            }
        }

        private void fetch(int id, boolean toFile, String a, String b) {
            try {
                HttpURLConnection c = open(a);
                try (InputStream in = c.getInputStream()) {
                    if (toFile) {
                        save(in, new File(mediaDir(), clean(b)), 40L << 20);
                        reply(id, true, "");
                    } else {
                        ByteArrayOutputStream o = new ByteArrayOutputStream();
                        pump(in, o, 6L << 20);
                        JSONObject r = new JSONObject();
                        r.put("url", c.getURL().toString());
                        r.put("body", new String(o.toByteArray(), StandardCharsets.UTF_8));
                        reply(id, true, r.toString());
                    }
                } finally {
                    c.disconnect();
                }
            } catch (Exception e) {
                reply(id, false, e instanceof java.net.UnknownHostException ? "No connection" : String.valueOf(e.getMessage()));
            }
        }

        @JavascriptInterface
        public String takeShare() {
            synchronized (MainActivity.this) {
                String s = shared;
                shared = "";
                return s;
            }
        }

        /** Which part of the build's automated device test to run; empty in normal use. */
        @JavascriptInterface
        public String selftest() {
            if (!selfTest.isEmpty()) android.util.Log.i("SELFTEST", "uptime=" + SystemClock.uptimeMillis());
            return selfTest;
        }

        /** Sound frames since the last call: 2 characters of age in ms, 2 of level (0: as played; 1: scaled; more: scaled, and the true loudness), then 1024 samples each. */
        @JavascriptInterface
        public String hear() {
            Hearing h = hearing;
            return h == null ? "" : h.drain();
        }

        @JavascriptInterface
        public int rate() {
            Hearing h = hearing;
            return h == null ? 0 : h.rate;
        }

        @JavascriptInterface
        public String hearing() {
            Hearing h = hearing;
            return h == null ? "off" : h.source;
        }

        @JavascriptInterface
        public void listen(boolean on) {
            runOnUiThread(() -> MainActivity.this.hear(on));
        }

        /** The beat is found: keep listening the same way from here on. */
        @JavascriptInterface
        public void settle() {
            Hearing h = hearing;
            if (h != null) h.settled = true;
        }

        /** A steady click to tap along to. */
        @JavascriptInterface
        public void clicks(boolean on) {
            runOnUiThread(() -> {
                Hearing h = hearing;
                if (h != null) h.plain = on;
                if (on) clicks.start();
                else clicks.stop();
            });
        }

        @JavascriptInterface
        public String route() {
            return Clicks.route(getSystemService(AudioManager.class));
        }

        @JavascriptInterface
        public boolean active() {
            return getSystemService(AudioManager.class).isMusicActive();
        }

        @JavascriptInterface
        public void media(String what) {
            press(what.equals("pause") ? KeyEvent.KEYCODE_MEDIA_PAUSE : what.equals("restart") ? KeyEvent.KEYCODE_MEDIA_PREVIOUS : KeyEvent.KEYCODE_MEDIA_PLAY);
        }

        /** Asks Spotify to play a song straight away, or opens the song's page if Spotify isn't there. */
        @JavascriptInterface
        public void openMusic(String title, String artist, String track) {
            runOnUiThread(() -> {
                PackageManager pm = getPackageManager();
                boolean has = pm.resolveActivity(new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH), 0) != null;
                if (!has && track.isEmpty()) {
                    js("toast('Spotify isn’t installed')");
                    return;
                }
                startActivity(new Intent(MainActivity.this, Hop.class).putExtra("title", has ? title : "").putExtra("artist", artist).putExtra("track", clean(track)));
                returnWhenPlaying();
            });
        }

        /** Milliseconds since the music app we opened started playing. */
        @JavascriptInterface
        public int playedFor() {
            return musicAt == 0 ? 0 : (int) (SystemClock.uptimeMillis() - musicAt);
        }

        @JavascriptInterface
        public void yt(String id, float top) {
            runOnUiThread(() -> {
                if (video != null) {
                    root.removeView(video.view);
                    video.close();
                    video = null;
                }
                if (!id.matches("[\\w-]{11}")) return;
                video = new Video(MainActivity.this, id);
                FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, Math.round(root.getWidth() * 9f / 16f), Gravity.TOP);
                p.topMargin = Math.round(top * density());
                root.addView(video.view, p);
            });
        }

        @JavascriptInterface
        public void ytPlay(boolean on) {
            runOnUiThread(() -> {
                if (video != null) video.play(on);
            });
        }

        @JavascriptInterface
        public String kvGet(String k) {
            try {
                return new String(Files.readAllBytes(new File(store(), clean(k)).toPath()), StandardCharsets.UTF_8);
            } catch (IOException e) {
                return "";
            }
        }

        @JavascriptInterface
        public synchronized void kvPut(String k, String v) {
            try {
                save(new ByteArrayInputStream(v.getBytes(StandardCharsets.UTF_8)), new File(store(), clean(k)), 50L << 20);
            } catch (IOException ignored) {
            }
        }

        @JavascriptInterface
        public void kvDel(String k) {
            new File(store(), clean(k)).delete();
        }

        @JavascriptInterface
        public void del(String k) {
            if (!k.isEmpty()) new File(mediaDir(), clean(k)).delete();
        }

        @JavascriptInterface
        public String country() {
            String c = Locale.getDefault().getCountry();
            return c.length() == 2 ? c : "US";
        }

        @JavascriptInterface
        public void buzz(int ms) {
            Vibrator v = getSystemService(Vibrator.class);
            if (v != null && v.hasVibrator()) v.vibrate(VibrationEffect.createOneShot(Math.max(1, Math.min(ms, 80)), ms > 30 ? 170 : 70));
        }

        /** Hides the system bars and keeps the screen on while a song is playing. */
        @JavascriptInterface
        public void game(boolean on) {
            runOnUiThread(() -> {
                WindowInsetsController c = getWindow().getInsetsController();
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                if (c == null) return;
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                if (on) c.hide(WindowInsets.Type.systemBars());
                else c.show(WindowInsets.Type.systemBars());
            });
        }
    }

    /** Serves the bundled page and saved files from a private https origin; nothing else loads here. */
    private final class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            return !r.getUrl().toString().startsWith(ORIGIN);
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            root.requestApplyInsets();
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            String u = r.getUrl().toString();
            if (!u.startsWith(ORIGIN)) {
                String s = r.getUrl().getScheme();
                return "data".equals(s) || "blob".equals(s) ? null : missing();
            }
            String p = r.getUrl().getPath().substring(1);
            try {
                if (p.startsWith("media/")) {
                    String mime = p.endsWith(".jpg") ? "image/jpeg" : "application/octet-stream";
                    return new WebResourceResponse(mime, null, new FileInputStream(new File(mediaDir(), clean(p.substring(6)))));
                }
                String x = p.substring(p.lastIndexOf('.') + 1), mime;
                switch (x) {
                    case "html": mime = "text/html"; break;
                    case "js": mime = "text/javascript"; break;
                    case "jpg": mime = "image/jpeg"; break;
                    case "webp": mime = "image/webp"; break;
                    case "ogg": mime = "audio/ogg"; break;
                    default: mime = "font/woff2";
                }
                return new WebResourceResponse(mime, x.equals("html") || x.equals("js") ? "utf-8" : null, getAssets().open(p));
            } catch (IOException e) {
                return missing();
            }
        }

        private WebResourceResponse missing() {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }
    }
}
