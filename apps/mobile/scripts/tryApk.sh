#!/usr/bin/env bash
# Opens an APK on an Android emulator and walks through the demo, as a person would:
#
#   scripts/tryApk.sh new.apk pictures/ [old.apk]
#
# With an old APK, that one is installed and opened first, and the new one goes over it, the way a
# phone updates. It fails when the app crashes, logs a JavaScript error or never shows a screen,
# and leaves a picture of every screen it reached. The APK holds 64-bit ARM code; emulator images
# of Android 11 and later translate it.
set -euo pipefail
new=$1 pictures=$2 old=${3:-}
app=app.splitit
mkdir -p "$pictures"
SECONDS=0
# Every adb call has a time limit, and every step says when it starts: a hang can't eat the run.
ADB=${ADB:-$(command -v adb)}
adb() { timeout 90 "$ADB" "$@"; }
say() { printf '[%3ds] %s\n' "$SECONDS" "$*"; }

picture() { adb exec-out screencap -p > "$pictures/$1.png"; }
words() { adb exec-out uiautomator dump /dev/tty 2>/dev/null | sed 's/UI hier.*//' || true; }
fail() {
    echo "::error::$1"
    picture failed || true
    echo "--- crashes"; adb logcat -d -b crash || true
    echo "--- the app's own lines"; adb logcat -d -v brief | grep -vE "uiautomator|RuntimeInit|boot image|lock profiling|Shutting down VM|Calling main entry" | grep -E "ReactNative|Hermes|SoLoader|libc|DEBUG|expo|Sentry|$app|Exception|FATAL" | tail -80 || true
    exit 1
}
# Waits up to two minutes (the emulator translates the app's code) for a text on the screen.
see() {
    say "waiting for \"$1\""
    for try in $(seq 1 40); do
        if words | grep -qF "$1"; then return 0; fi
        if [ $((try % 8)) = 0 ]; then picture "waiting-$try"; fi
        sleep 2
    done
    fail "\"$1\" never showed."
}
tap() {
    local box
    box=$(words | grep -oE "<node[^>]*(text|content-desc)=\"[^\"]*$1[^\"]*\"[^>]*" | tail -1 | grep -oE 'bounds="[^"]*"' | grep -oE '[0-9]+' | tr '\n' ' ')
    read -r left top right bottom <<< "$box"
    adb shell input tap $(((left + right) / 2)) $(((top + bottom) / 2))
}
start() { say "opening the app"; adb shell am start -n "$app/.MainActivity" | tail -1; }
space() { adb shell "du -sk \$(dirname \$(pm path $app | head -1 | cut -d: -f2))" | awk -v what="$1" '{ printf "%s takes %.1f MB installed.\n", what, $1 * 1024 / 1e6 }'; }

adb root > /dev/null || true
adb wait-for-device
# Android's "remove animations": SplitIT's glass then holds still, as it does for anyone who turns
# them off, and Android's screen reader (which finds the buttons here) waits for a still screen.
for scale in animator_duration_scale transition_animation_scale window_animation_scale; do adb shell settings put global "$scale" 0; done
echo "Android $(adb shell getprop ro.build.version.release), $(adb shell getprop ro.product.cpu.abilist)"

if [ -n "$old" ]; then
    say "installing the old build"
    adb install "$old"
    space "The old build"
    start
    see "Try the demo"
    tap "Try the demo"
    see "Hi, Asha"
    adb shell am force-stop "$app"
fi

adb logcat -c
say "installing the new build"
timeout 300 "$ADB" install -r "$new"
space "The new build"
start
if [ -z "$old" ]; then
    see "Try the demo"
    picture welcome
    tap "Try the demo"
fi
see "Hi, Asha" # after an update, the app opens where the old build was: its data is kept
opened=$(adb shell pidof "$app")
picture home

# Each screen by its link, and a text that shows it's there. (Not a loop over lines read from
# input: adb shell would read the rest of them as its own.)
for entry in "profile:Asha Sharma" "settle:Settle up" "add:New expense" "insights:Insights" "appearance:Liquid" "groups:Your groups"; do
    screen=${entry%%:*} text=${entry#*:}
    say "opening $screen"
    adb shell am start -a android.intent.action.VIEW -d "splitit://$screen" "$app" < /dev/null > /dev/null
    see "$text"
    sleep 2
    picture "$screen"
done

[ "$(adb shell pidof "$app" || true)" = "$opened" ] || fail "The app closed or started again on the way."
if adb logcat -d -v brief | grep -E "FATAL EXCEPTION|E/ReactNativeJS"; then fail "The app logged an error."; fi
say "The app opened and every screen showed."
