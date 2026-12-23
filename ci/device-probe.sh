#!/usr/bin/env bash
# A short run for looking into one problem on the emulator. Nothing here may wait for ever.
O=out/device; mkdir -p $O; P=app.frostkeys; A=$P/.MainActivity
a(){ timeout 12 adb "$@"; }
shot(){ a exec-out screencap -p > $O/$1.png; echo "$(date +%T) shot $1 $?" >> $O/steps.txt; }
timeout 60 adb wait-for-device; a shell settings put system screen_off_timeout 1800000; a shell settings put global hide_error_dialogs 1; a shell settings put secure immersive_mode_confirmations confirmed; a logcat -G 8M; a logcat -c
(timeout 200 adb logcat -v time > $O/all.txt) &
timeout 90 adb install -r out/Frostkeys.apk 2>&1 | tee $O/install.txt
a shell pm grant $P android.permission.RECORD_AUDIO
a shell am start -W -n $A --es selftest lyrics > $O/start.txt 2>&1
for i in $(seq 1 14); do sleep 5; a shell "cat /proc/loadavg; grep -E 'MemAvail|SwapFree' /proc/meminfo; ps -A -o PID,RSS,PCPU,NAME --sort=-PCPU | head -8" > $O/top$i.txt 2>&1; echo "$(date +%T) top $i $?" >> $O/steps.txt; [ $((i % 2)) = 0 ] && shot p$i; done
kill %1; grep -E "SELFTEST" $O/all.txt > $O/selftest.txt; grep -vE "SELFTEST" $O/all.txt | grep -iE "frostkeys|chromium|gles|egl|gpu|lowmemory|lmkd|SurfaceFlinger|FATAL|ANR|crash|died" | tail -400 > $O/log.txt; tail -c 3000000 $O/all.txt > $O/tail.txt; rm $O/all.txt
true
