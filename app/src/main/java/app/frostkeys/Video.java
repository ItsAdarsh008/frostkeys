package app.frostkeys;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** YouTube's own embedded player, in a separate web view that has no access to the rest of the app. */
final class Video {
    final WebView view;
    private final MainActivity app;
    private volatile boolean want, ready;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    Video(MainActivity app, String full) {
        String id = full.substring(0, 11), host = full.endsWith("|n") ? "host:'https://www.youtube-nocookie.com'," : "";
        WebView.setWebContentsDebuggingEnabled(true);
        this.app = app;
        view = new WebView(app);
        view.setBackgroundColor(0xFF000000);
        WebSettings s = view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        view.addJavascriptInterface(new State(), "Y");
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                try {
                    app.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(r.getUrl().toString())));
                } catch (RuntimeException ignored) {
                }
                return true;
            }
        });
        if (full.endsWith("|e")) {
            java.util.Map<String, String> h = new java.util.HashMap<>();
            h.put("Referer", "https://app.frostkeys");
            view.loadUrl("https://www.youtube.com/embed/" + id + "?autoplay=1&playsinline=1&enablejsapi=1", h);
            return;
        }
        String origin = MainActivity.ORIGIN.substring(0, MainActivity.ORIGIN.length() - 1);
        view.loadDataWithBaseURL(MainActivity.ORIGIN + "video", "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
                + "<meta name=referrer content=strict-origin-when-cross-origin><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}iframe{position:absolute;inset:0;width:100%;height:100%;border:0}</style>"
                + "<div id=p></div><script>var P;function onYouTubeIframeAPIReady(){P=new YT.Player('p',{width:'100%',height:'100%'," + host + "videoId:'" + id + "',playerVars:{playsinline:1,rel:0,origin:'" + origin + "'},"
                + "events:{onReady:function(){Y.state(100,0,P.getDuration())},onStateChange:function(e){Y.state(e.data,P.getCurrentTime(),P.getDuration())},onError:function(e){Y.state(-1000-e.data,0,0)}}})}"
                + "function go(on){try{on?P.playVideo():P.pauseVideo()}catch(e){}}</script><script src='https://www.youtube.com/iframe_api'></script>", "text/html", "utf-8", null);
    }

    void play(boolean on) {
        want = on;
        if (ready) view.evaluateJavascript("go(" + on + ")", null);
    }

    void close() {
        view.loadUrl("about:blank");
        view.destroy();
    }

    private final class State {
        @JavascriptInterface
        public void state(int s, double t, double d) {
            if (s == 100) {
                ready = true;
                app.runOnUiThread(() -> {
                    if (want) play(true);
                });
            }
            app.js("window.__yt&&__yt(" + s + "," + t + "," + d + ")");
        }
    }
}
