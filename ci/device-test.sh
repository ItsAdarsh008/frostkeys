#!/usr/bin/env bash
# Installs the APK on the emulator, plays with it like a person would, and collects pictures and logs.
set -x
O=out/device; mkdir -p $O; P=app.frostkeys; A=$P/.MainActivity
shot(){ adb exec-out screencap -p > $O/$1.png; }
tap(){ adb shell input tap $1 $2; }
alive(){ echo "$1 pid=$(adb shell pidof $P)" | tee -a $O/alive.txt; }
adb wait-for-device; adb shell settings put system screen_off_timeout 1800000; adb logcat -c
S=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1); W=${S%x*}; H=${S#*x}; echo "screen $W x $H" | tee $O/screen.txt; adb shell wm density | tee -a $O/screen.txt
adb install -r "${1:-out/Frostkeys.apk}" 2>&1 | tee $O/install.txt
adb shell pm grant $P android.permission.RECORD_AUDIO
adb shell dumpsys package com.google.android.webview | grep -m2 versionName | tee $O/webview.txt
adb shell am start -W -n $A 2>&1 | tee $O/start.txt
sleep 15; shot 01-home; alive home
tap $((W/2)) $((H*63/100)); sleep 4; shot 02-song; alive song
adb shell input keyevent BACK; sleep 1
# a real Spotify link, through the share sheet's own intent
adb shell "am start -n $A -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'https://open.spotify.com/track/69kOkLUCkxIZYexIgSG8rq'"; sleep 14; shot 03-spotify-link; alive spotify
adb shell input keyevent BACK; sleep 1
adb shell "am start -n $A -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'https://youtu.be/dQw4w9WgXcQ'"; sleep 14; shot 04-youtube-link; alive youtube
adb shell input keyevent BACK; sleep 1; shot 05-list
adb shell am force-stop $P; sleep 1; adb shell am start -W -n $A; sleep 10; shot 06-reopened; alive reopened
# built-in self test: plays pieces, live mode and the video player by itself and logs what happened
adb shell am start -n $A --ez selftest true; for i in 1 2 3 4 5 6 7 8; do sleep 9; shot 1$i-selftest; done; alive selftest
adb logcat -d -v time | grep -iE "frostkeys|chromium|AndroidRuntime|FATAL|Visualizer|AudioRecord|WebView" | tail -700 > $O/log.txt
adb logcat -d -v time | grep -E "FATAL EXCEPTION|ANR in" -A 25 > $O/crashes.txt
adb shell dumpsys gfxinfo $P | head -40 > $O/gfx.txt
true
