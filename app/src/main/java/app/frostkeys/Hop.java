package app.frostkeys;

import android.app.Activity;
import android.app.SearchManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;

/**
 * Passes a song to Spotify, or to another music app if Spotify isn't there, and closes. Because this app has just had an activity open and close, Android lets the
 * game return to the front by itself once the music has started.
 */
public class Hop extends Activity {
    static final String SPOTIFY = "com.spotify.music";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Intent in = getIntent();
        String title = text(in, "title"), artist = text(in, "artist"), track = text(in, "track");
        boolean sent = false;
        if (!title.isEmpty()) {
            Intent i = new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH);
            if (getPackageManager().resolveActivity(new Intent(i).setPackage(MainActivity.player), 0) != null) i.setPackage(MainActivity.player);
            i.putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/audio");
            i.putExtra(MediaStore.EXTRA_MEDIA_TITLE, title);
            i.putExtra(MediaStore.EXTRA_MEDIA_ARTIST, artist);
            i.putExtra(SearchManager.QUERY, title + " " + artist);
            sent = launch(i);
        }
        if (!sent && !track.isEmpty()) sent = launch(new Intent(Intent.ACTION_VIEW, Uri.parse("https://open.spotify.com/track/" + track)));
        if (!sent) {
            Intent i = getPackageManager().getLaunchIntentForPackage(SPOTIFY);
            if (i != null) launch(i);
        }
        finish();
    }

    private static String text(Intent i, String k) {
        String s = i.getStringExtra(k);
        return s == null ? "" : s;
    }

    private boolean launch(Intent i) {
        try {
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }
}
