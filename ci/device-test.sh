#!/usr/bin/env bash
# Installs the APK on the emulator, plays with it like a person would, and collects pictures and logs.
set -x
ADB=$(which adb); adb(){ timeout 45 "$ADB" "$@"; } # a stuck emulator must not hold up the run
O=out/device; mkdir -p $O; P=app.frostkeys; A=$P/.MainActivity
shot(){ adb exec-out screencap -p > $O/$1.png; }
tap(){ adb shell input tap $1 $2; }
alive(){ echo "$1 pid=$(adb shell pidof $P)" | tee -a $O/alive.txt; }
top(){ echo "$(adb shell cat /proc/uptime | cut -d' ' -f1) $1 $(adb shell dumpsys activity activities | grep -m1 -E 'ResumedActivity' | grep -oE '[a-z.]+/[A-Za-z.]+')" | tee -a $O/front.txt; }
adb wait-for-device; adb shell settings put system screen_off_timeout 1800000; adb shell settings put global hide_error_dialogs 1; adb shell settings put secure immersive_mode_confirmations confirmed; adb logcat -G 8M; adb logcat -c
S=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1); W=${S%x*}; H=${S#*x}; echo "screen $W x $H" | tee $O/screen.txt; adb shell wm density | tee -a $O/screen.txt
adb install -r "${1:-out/Frostkeys.apk}" 2>&1 | tee $O/install.txt; adb install -r ci/player/build/outputs/apk/debug/player-debug.apk
adb shell pm grant $P android.permission.RECORD_AUDIO
adb shell dumpsys package com.google.android.webview | grep -m2 versionName | tee $O/webview.txt
adb shell am start -W -n $A 2>&1 | tee $O/start.txt
sleep 14; shot 01-home; alive home
# real links, through the share sheet's own intent
adb shell "am start -n $A -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'https://open.spotify.com/track/69kOkLUCkxIZYexIgSG8rq'"; sleep 13; shot 02-spotify-link; alive spotify
adb shell input keyevent BACK; sleep 1
adb shell "am start -n $A -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'https://youtu.be/dQw4w9WgXcQ'"; sleep 13; shot 03-youtube-link; alive youtube
adb shell input keyevent BACK; sleep 2; shot 04-list
# the self test plays pieces, a song file and the video player by itself and logs what happened
adb shell am force-stop $P; sleep 1; adb shell am start -W -n $A --es selftest basic; for i in 1 2 3 4 5 6 7 8 9; do sleep 8; shot 1$i-basic; done; alive basic
adb shell cmd media_session volume --stream 3 --set 4 # as quiet as at night: the system then scales the sound it hands over
# a whole song through another music app: opens it, comes back by itself, hears it, follows it
adb shell am force-stop $P; sleep 1; adb shell am start -W -n $A --es selftest music --es player app.frostkeys.player; for i in $(seq 1 24); do sleep 2; top $i; case $i in 6|10|14|18|22) shot 2$i-music;; esac; done; alive music
adb logcat -d -v time | grep -aE "SELFTEST|PLAYER" > $O/selftest.txt
adb logcat -d -v time | grep -aiE "frostkeys|chromium|AndroidRuntime|FATAL|Visualizer|AudioRecord|BackgroundStart|Background activity" | grep -v SELFTEST | tail -500 > $O/log.txt
adb logcat -d -v time | grep -aE "FATAL EXCEPTION|ANR in app.frostkeys" -A 25 > $O/crashes.txt
adb shell dumpsys gfxinfo $P | head -40 > $O/gfx.txt
true
