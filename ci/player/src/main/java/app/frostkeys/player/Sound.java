package app.frostkeys.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTimestamp;
import android.media.AudioTrack;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Log;

import java.util.Random;

/** 100 BPM: kick on the beat, hats on the eighths, a chord each bar. Logs when beat zero is really heard. */
public class Sound extends Service {
    private static final int SR = 44100;
    private volatile boolean on, restart;
    private MediaSession session;
    private Thread thread;

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel("m", "Music", NotificationManager.IMPORTANCE_LOW));
        startForeground(1, new Notification.Builder(this, "m").setSmallIcon(android.R.drawable.ic_media_play).setContentTitle("Test beat").build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        if (session == null) {
            session = new MediaSession(this, "player");
            session.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    Log.i("PLAYER", "play key");
                    set(true);
                }

                @Override
                public void onPause() {
                    Log.i("PLAYER", "pause key");
                    set(false);
                }

                @Override
                public void onSkipToPrevious() {
                    Log.i("PLAYER", "previous key");
                    restart = true;
                }
            });
            session.setActive(true);
        }
        restart = true;
        if (thread == null) {
            thread = new Thread(this::run);
            thread.start();
        }
        new Thread(() -> {
            SystemClock.sleep(900); // a real app takes a moment to load the song
            set(true);
        }).start();
        return START_NOT_STICKY;
    }

    private void set(boolean play) {
        on = play;
        session.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                .setState(play ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, 0, 1).build());
    }

    private void run() {
        int min = AudioTrack.getMinBufferSize(SR, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
        AudioTrack t = new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(SR).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).setBufferSizeInBytes(min * 4).build();
        short[] b = new short[1024];
        Random r = new Random(1);
        long pos = 0, written = 0, zero = 0, said = 0;
        double[][] chords = {{220, 261.6, 329.6}, {174.6, 220, 261.6}, {130.8, 164.8, 196}, {196, 246.9, 293.7}};
        int beat = SR * 60 / 100;
        AudioTimestamp ts = new AudioTimestamp();
        while (true) {
            if (!on) {
                if (t.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) t.pause();
                SystemClock.sleep(15);
                continue;
            }
            if (restart) {
                restart = false;
                pos = 0;
                zero = written;
            }
            if (t.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) t.play();
            for (int i = 0; i < b.length; i++, pos++) {
                double k = (pos % beat) / (double) SR, h = (pos % (beat / 2)) / (double) SR, bar = (pos % (beat * 4L)) / (double) SR;
                double v = Math.sin(2 * Math.PI * (48 * k + 2.8 * (1 - Math.exp(-k / .028)))) * Math.exp(-k / .11) * .6;
                v += (r.nextDouble() * 2 - 1) * Math.exp(-h / .014) * .16;
                for (double f : chords[(int) (pos / (beat * 4L) % 4)]) v += Math.sin(2 * Math.PI * f * bar) * Math.min(1, bar / .01) * Math.exp(-bar / 1.1) * .09;
                b[i] = (short) (Math.max(-1, Math.min(1, v)) * 30000);
            }
            written += t.write(b, 0, b.length);
            long now = SystemClock.uptimeMillis();
            if (now - said > 2500 && t.getTimestamp(ts)) {
                said = now;
                Log.i("PLAYER", "beat0 uptime=" + (ts.nanoTime / 1000000 + (zero - ts.framePosition) * 1000 / SR));
            }
        }
    }
}
