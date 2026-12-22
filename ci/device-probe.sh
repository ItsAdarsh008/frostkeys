#!/usr/bin/env bash
# A short run for looking into one problem on the emulator.
set -x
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
adb shell am start -W -n $A --es selftest probe; sleep 40; shot 01-probe
adb shell am force-stop $P; sleep 1; adb shell am start -W -n $A --es selftest music --es player app.frostkeys.player; for i in $(seq 1 30); do sleep 1.6; top $i; case $i in 6|12|18|24) shot 2$i-music;; esac; done; alive music
adb logcat -d -v time | grep -E "SELFTEST|PLAYER" > $O/selftest.txt
adb logcat -d -v time | grep -iE "frostkeys|chromium|AndroidRuntime|FATAL|Visualizer|AudioRecord|BackgroundStart|Background activity|ActivityTaskManager" | grep -v SELFTEST | tail -600 > $O/log.txt
adb logcat -d -v time | grep -E "FATAL EXCEPTION|ANR in app.frostkeys" -A 25 > $O/crashes.txt
true
