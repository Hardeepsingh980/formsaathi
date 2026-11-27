#!/bin/sh
# FormSaathi kiosk: full-screen Chrome on the portrait screen. Started at login by
# ~/.config/autostart/formsaathi-kiosk.desktop. Override the address with FORMSAATHI_URL.
ORIGIN="https://formsaathi-945707801757.asia-south1.run.app"
# ?hardware=real: use the scanner and printer through hardware-helper.py on this PC.
URL="${FORMSAATHI_URL:-$ORIGIN/?hardware=real}"
export DISPLAY="${DISPLAY:-:0}"
PREFS="$HOME/.config/google-chrome/Default/Preferences"

xset s off s noblank -dpms 2>/dev/null

# Wait up to a minute for Wi-Fi so Chrome doesn't open on an error page.
i=0
until curl -s -o /dev/null --max-time 3 "$ORIGIN/api/health" || [ "$i" -ge 20 ]; do i=$((i + 1)); sleep 3; done

# No "Restore pages?" bubble after a power cut.
[ -f "$PREFS" ] && sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/; s/"exited_cleanly":false/"exited_cleanly":true/' "$PREFS"

exec /usr/bin/google-chrome --kiosk --no-first-run --noerrdialogs --disable-infobars \
  --password-store=basic --check-for-update-interval=31536000 \
  --autoplay-policy=no-user-gesture-required --overscroll-history-navigation=0 "$URL"
