"""Allow the microphone, camera and local helper (scanner/printer on 127.0.0.1) for the FormSaathi site in Chrome,
so the kiosk never stops on a permission prompt.
Run while Chrome is closed."""
import json, os, sys, time

origin = sys.argv[1] if len(sys.argv) > 1 else "https://formsaathi-945707801757.asia-south1.run.app"
path = os.path.expanduser("~/.config/google-chrome/Default/Preferences")
prefs = json.load(open(path))
# Chrome time: microseconds since 1601-01-01.
now = str(int((time.time() + 11644473600) * 1_000_000))
exceptions = prefs.setdefault("profile", {}).setdefault("content_settings", {}).setdefault("exceptions", {})
for kind in ("media_stream_mic", "media_stream_camera", "local_network_access"):
    exceptions.setdefault(kind, {})[f"{origin}:443,*"] = {"last_modified": now, "setting": 1}
prefs["profile"]["exit_type"] = "Normal"
prefs["profile"]["exited_cleanly"] = True
tmp = path + ".tmp"
json.dump(prefs, open(tmp, "w"), separators=(",", ":"))
os.replace(tmp, path)
print("microphone, camera and local helper allowed for", origin)
