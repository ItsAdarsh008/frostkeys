package app.frostkeys;

import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;

/** A steady click, 100 a minute, sent out the same way music apps send theirs, so tapping along to it measures the delay their music has. */
final class Clicks {
    private AudioTrack track;

    void start() {
        stop();
        final int sr = 48000, n = sr * 60 / 100;
        short[] b = new short[n];
        for (int i = 0; i < n; i++) {
            double t = i / (double) sr;
            b[i] = (short) (32767 * Math.min(1, t / .001) * (.34 * Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-t / .045) + .16 * Math.sin(2 * Math.PI * 2093 * t) * Math.exp(-t / .020)));
        }
        try {
            track = new AudioTrack.Builder().setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                    .setAudioFormat(new AudioFormat.Builder().setSampleRate(sr).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(n * 2).build();
            track.write(b, 0, n);
            track.setLoopPoints(0, n, -1);
            track.play();
        } catch (RuntimeException e) {
            stop();
        }
    }

    void stop() {
        if (track == null) return;
        try {
            track.pause();
        } catch (RuntimeException ignored) {
        }
        track.release();
        track = null;
    }

    /** Where sound comes out now: "bt", "wire" or "spk". Each has a delay of its own. */
    static String route(AudioManager am) {
        String r = "spk";
        for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            switch (d.getType()) {
                case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
                case AudioDeviceInfo.TYPE_HEARING_AID:
                case 26: // LE Audio headset, speaker, broadcast
                case 27:
                case 30:
                    return "bt";
                case AudioDeviceInfo.TYPE_WIRED_HEADSET:
                case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
                case AudioDeviceInfo.TYPE_USB_HEADSET:
                case AudioDeviceInfo.TYPE_USB_DEVICE:
                    r = "wire";
                    break;
                default:
            }
        }
        return r;
    }
}
