package app.frostkeys.player;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import android.view.View;

public class Screen extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        View v = new View(this);
        v.setBackgroundColor(0xFF1DB954);
        setContentView(v);
        play(getIntent());
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        play(i);
    }

    private void play(Intent i) {
        Log.i("PLAYER", "asked for " + i.getStringExtra("query"));
        startForegroundService(new Intent(this, Sound.class));
    }
}
