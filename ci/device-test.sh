#!/usr/bin/env bash
# Installs the APK on the emulator, opens it, and collects pictures and logs.
set -x
O=out/device; mkdir -p $O
adb wait-for-device
adb logcat -c
adb install -r out/Frostkeys.apk 2>&1 | tee $O/install.txt
adb shell dumpsys webviewupdate | head -20 > $O/webview.txt
adb shell am start -W -n app.frostkeys/.MainActivity 2>&1 | tee $O/start.txt
sleep 12
adb exec-out screencap -p > $O/01-home.png
adb logcat -d -v time | grep -iE 'frostkeys|chromium|AndroidRuntime|WebView' | tail -400 > $O/log.txt
adb shell pidof app.frostkeys > $O/pid.txt
true
