package app.frostkeys;

import android.annotation.SuppressLint;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.Visualizer;
import android.os.Process;
import android.os.SystemClock;

import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;

/**
 * Hears the music that is playing so the game can follow its beat. Prefers the phone's own output (works with
 * headphones); if that stays silent while music is playing, uses the microphone. Frames are handed to the game,
 * measured, and thrown away. Nothing is recorded or saved.
 */
final class Hearing extends Thread {
    private static final int N = 1024;
    private static final int KEEP = 220;

    volatile int rate = 44100;
    volatile String source = "starting";
    /** Android may hand silence to apps in the background, so silence only counts while the game is showing. */
    volatile boolean front = true;
    /** While tapping along to clicks: sound just as it is played. */
    volatile boolean plain;
    private volatile boolean on = true;
    private boolean works, boosted, broken;
    /** Set once the beat is found. From then on the game makes sounds of its own, so what the output plays proves nothing. */
    volatile boolean settled;
    private final AudioManager am;
    private final ArrayDeque<byte[]> frames = new ArrayDeque<>();
    private final ArrayDeque<Long> times = new ArrayDeque<>();
    private final ArrayDeque<Integer> levels = new ArrayDeque<>();

    Hearing(AudioManager am) {
        super("hearing");
        this.am = am;
    }

    void quit() {
        on = false;
        interrupt();
    }

    /** level: 30001 and up for sound as it was played, with how far the volume keys turn it down in hundredths of a dB; 0 if that isn't known; below, for sound the system scaled to its peaks, 2 and up for how loud it truly was, 1 if that isn't known. */
    private void push(byte[] w, long at, int level) {
        synchronized (frames) {
            frames.add(w.clone());
            times.add(at);
            levels.add(level);
            while (frames.size() > KEEP) {
                frames.poll();
                times.poll();
                levels.poll();
            }
        }
    }

    String drain() {
        synchronized (frames) {
            if (frames.isEmpty()) return "";
            byte[] out = new byte[frames.size() * (N + 4)];
            long now = SystemClock.uptimeMillis();
            int p = 0;
            while (!frames.isEmpty()) {
                byte[] f = frames.poll();
                int age = (int) Math.max(0, Math.min(65535, now - times.poll()));
                out[p] = (byte) age;
                out[p + 1] = (byte) (age >> 8);
                int level = levels.poll();
                out[p + 2] = (byte) level;
                out[p + 3] = (byte) (level >> 8);
                System.arraycopy(f, 0, out, p + 4, N);
                p += N + 4;
            }
            return new String(out, StandardCharsets.ISO_8859_1);
        }
    }

    @Override
    public void run() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
        Visualizer v = open();
        try {
            while (on) { // the microphone only fills in: if the song then turns out to be audible in the phone's output, that is used again
                if (v != null && !broken && output(v)) break;
                if (on) microphone(broken ? null : v);
            }
        } finally {
            if (v != null) {
                try {
                    v.setEnabled(false);
                } catch (RuntimeException ignored) {
                }
                v.release();
            }
            source = "off";
        }
    }

    private Visualizer open() {
        Visualizer v = null;
        try {
            v = new Visualizer(0);
            v.setEnabled(false);
            v.setCaptureSize(N);
            v.setScalingMode(boosted ? Visualizer.SCALING_MODE_NORMALIZED : Visualizer.SCALING_MODE_AS_PLAYED);
            v.setMeasurementMode(Visualizer.MEASUREMENT_MODE_PEAK_RMS);
            if (v.setEnabled(true) == Visualizer.SUCCESS) return v;
        } catch (RuntimeException ignored) {
        }
        if (v != null) v.release();
        return null;
    }

    private static int peak(byte[] w) {
        int p = 0;
        for (byte b : w) p = Math.max(p, Math.abs((b & 0xff) - 128));
        return p;
    }

    /** How much quieter the volume keys make music, in dB; 1 if there is no telling. Bluetooth usually turns it down in the earbuds instead. */
    private float volume() {
        try {
            String r = Clicks.route(am);
            if (r.equals("bt")) return 1;
            float d = am.getStreamVolumeDb(AudioManager.STREAM_MUSIC, am.getStreamVolume(AudioManager.STREAM_MUSIC), r.equals("wire") ? AudioDeviceInfo.TYPE_WIRED_HEADPHONES : AudioDeviceInfo.TYPE_BUILTIN_SPEAKER);
            return Float.isNaN(d) ? 1 : Math.max(-60, Math.min(0, d));
        } catch (RuntimeException e) {
            return 1;
        }
    }

    /** Reads the output mix until told to stop (true), or until it stays silent although music is playing (false). */
    private boolean output(Visualizer v) {
        try {
            if (v.getSamplingRate() > 0) rate = v.getSamplingRate() / 1000;
            source = "output";
            byte[] w = new byte[N], last = new byte[N], none = new byte[N];
            Arrays.fill(none, (byte) 128);
            long heard = SystemClock.uptimeMillis(), loudAt = heard, fresh = heard, asked = 0;
            float volume = 1;
            Visualizer.MeasurementPeakRms m = new Visualizer.MeasurementPeakRms();
            while (on) {
                long t = SystemClock.uptimeMillis();
                if (v.getWaveForm(w) != Visualizer.SUCCESS) {
                    broken = true;
                    return false;
                }
                int peak = peak(w);
                if (!Arrays.equals(w, last)) fresh = t; // some phones hand over the same look a few times in a row; a stopped player keeps doing it
                System.arraycopy(w, 0, last, 0, N);
                if (t - fresh > 300) peak = 0;
                if (peak > 0) works = true;
                if (peak > 0 || !front) heard = t;
                if (peak > 4) loudAt = t;
                if (t - asked > 600) {
                    volume = volume();
                    asked = t;
                }
                if (!boosted && !plain && peak > 0 && (t - loudAt > 1500 || volume < -29)) { // very low volume: too few steps are left in 8 bits, so the system scales each stretch of sound to its own peak, and the game puts the true ups and downs back
                    v.setScalingMode(Visualizer.SCALING_MODE_NORMALIZED);
                    boosted = true;
                } else if (boosted && volume <= 0 && volume > -26) {
                    v.setScalingMode(Visualizer.SCALING_MODE_AS_PLAYED);
                    boosted = false;
                    loudAt = t;
                }
                int level = volume > 0 ? 0 : 30001 + Math.round(-volume * 100);
                if (boosted) {
                    level = v.getMeasurementPeakRms(m) == Visualizer.SUCCESS && m.mRms > -9500 ? 2 + Math.max(0, Math.min(20000, m.mRms - Math.round(Math.min(0, volume) * 100) + 10000)) : 1;
                }
                push(peak > 0 ? w : none, t, level);
                if (!works && t - heard > 2500 && am.isMusicActive()) return false;
                nap(9); // looks have to overlap for the game to join them
            }
            return true;
        } catch (RuntimeException e) {
            broken = true;
            return false;
        }
    }

    @SuppressLint("MissingPermission") // asked for before listening starts
    private void microphone(Visualizer v) {
        final int sr = 44100, step = 735;
        byte[] out = new byte[N], before = new byte[N];
        int turn = 0;
        AudioRecord r = null;
        try {
            int min = AudioRecord.getMinBufferSize(sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            r = new AudioRecord(MediaRecorder.AudioSource.UNPROCESSED, sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, step * 8));
            if (r.getState() != AudioRecord.STATE_INITIALIZED) {
                r.release();
                r = new AudioRecord(MediaRecorder.AudioSource.MIC, sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, step * 8));
            }
            r.startRecording();
            rate = sr;
            source = "microphone";
            short[] in = new short[step];
            short[] win = new short[N];
            byte[] w = new byte[N];
            float level = 600;
            while (on) {
                if (v != null && !settled && ++turn % 8 == 0 && v.getWaveForm(out) == Visualizer.SUCCESS) {
                    if (peak(out) > 0 && !Arrays.equals(out, before)) return;
                    System.arraycopy(out, 0, before, 0, N);
                }
                int n = r.read(in, 0, step);
                if (n <= 0) {
                    nap(20);
                    continue;
                }
                System.arraycopy(win, n, win, 0, N - n);
                System.arraycopy(in, 0, win, N - n, n);
                int peak = 1;
                for (int i = 0; i < n; i++) peak = Math.max(peak, Math.abs(in[i]));
                level = peak > level ? level + (peak - level) * .3f : Math.max(250, level * .9985f);
                float g = 100f / level;
                for (int i = 0; i < N; i++) w[i] = (byte) (128 + Math.max(-127, Math.min(127, Math.round(win[i] * g))));
                push(w, SystemClock.uptimeMillis() - 12, 0);
            }
        } catch (RuntimeException e) {
            source = "silent";
            nap(500);
        } finally {
            if (r != null) {
                try {
                    r.stop();
                } catch (RuntimeException ignored) {
                }
                r.release();
            }
        }
    }

    private static void nap(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
