#!/usr/bin/env python3
"""FormSaathi hardware helper for a Linux kiosk PC.

The kiosk web page calls this on http://127.0.0.1:7400 (see apps/kiosk/src/hardware/real.ts):
  GET  /status  -> {"scanner": "ready"|"error", "printer": "ready"|"out_of_paper"|"error"}
  GET  /scan    -> scans the flatbed now, returns image/jpeg cropped to the card
  POST /print   <- application/pdf, printed on A4

Scanning uses SANE (sane-airscan, so WSD/eSCL network scanners work); printing uses CUPS (lp).
Images and PDFs only pass through memory: nothing is written to disk or logged.
Standard library plus Pillow (python3-pil, preinstalled on Ubuntu desktops).

Settings (environment):
  FORMSAATHI_PRINTER   CUPS queue name (default: the system default printer)
  FORMSAATHI_SCANNER   SANE device name (default: the first scanner SANE finds)
  FORMSAATHI_ORIGINS   comma-separated page origins allowed to call this helper
"""

import io
import json
import os
import re
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image, ImageOps

HOST, PORT = "127.0.0.1", 7400
HERE = Path(__file__).resolve().parent
SANE_DIR = HERE / "sane"  # our own SANE config, so the scanner keeps one fixed name
PRINTER = os.environ.get("FORMSAATHI_PRINTER", "")
SCANNER = os.environ.get("FORMSAATHI_SCANNER", "")
ORIGINS = {
    o.strip()
    for o in os.environ.get(
        "FORMSAATHI_ORIGINS",
        "https://formsaathi-945707801757.asia-south1.run.app,http://localhost:8080,http://localhost:5173",
    ).split(",")
    if o.strip()
}
MAX_PDF = 20 * 1024 * 1024


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def sane_env() -> dict:
    env = dict(os.environ)
    if (SANE_DIR / "dll.conf").exists():
        env["SANE_CONFIG_DIR"] = str(SANE_DIR)
    return env


def find_scanner() -> str:
    if SCANNER:
        return SCANNER
    out = subprocess.run(["scanimage", "-L"], capture_output=True, text=True, env=sane_env(), timeout=30).stdout
    m = re.search(r"device `([^']+)'", out)
    return m.group(1) if m else ""


def rediscover() -> None:
    """The printer's address can change (DHCP): look it up again and rewrite our SANE config."""
    out = subprocess.run(["airscan-discover"], capture_output=True, text=True, timeout=40).stdout
    for line in out.splitlines():
        m = re.match(r'\s*(.+?)\s*=\s*(http://\d+\.\d+\.\d+\.\d+[^,]*),\s*(WSD|eSCL)', line)
        if m:
            SANE_DIR.mkdir(exist_ok=True)
            (SANE_DIR / "dll.conf").write_text("airscan\n")
            (SANE_DIR / "airscan.conf").write_text(
                f'[devices]\n"FormSaathi Scanner" = {m.group(2)}, {m.group(3)}\n\n[options]\ndiscovery = disable\n'
            )
            log(f"scanner found again at {m.group(2)}")
            return
    log("no network scanner found")


def scan_once() -> bytes:
    device = find_scanner()
    if not device:
        raise RuntimeError("no scanner found")
    run = subprocess.run(
        ["scanimage", "-d", device, "--format=jpeg", "--resolution", "300", "--mode", "Color"],
        capture_output=True,
        env=sane_env(),
        timeout=120,
    )
    if run.returncode != 0 or len(run.stdout) < 1000:
        raise RuntimeError(run.stderr.decode(errors="replace").strip() or "scan failed")
    return run.stdout


def scan() -> bytes:
    try:
        raw = scan_once()
    except Exception as first:  # noqa: BLE001 - retry once after finding the scanner again
        log(f"scan failed ({first}); looking for the scanner again")
        rediscover()
        raw = scan_once()
    return crop_to_card(raw)


def crop_to_card(jpeg: bytes) -> bytes:
    """The card sits somewhere on an A4 bed: keep only the non-white area around it."""
    img = Image.open(io.BytesIO(jpeg))
    img.load()
    w, h = img.size
    gray = ImageOps.grayscale(img)
    # Ignore the outer 2 %: scanner beds often leave dark lines at the edges.
    mx, my = int(w * 0.02), int(h * 0.02)
    inner = gray.crop((mx, my, w - mx, h - my))
    mask = inner.point(lambda p: 255 if p < 200 else 0)
    box = mask.getbbox()
    if box:
        pad = 60
        left, top = max(0, box[0] + mx - pad), max(0, box[1] + my - pad)
        right, bottom = min(w, box[2] + mx + pad), min(h, box[3] + my + pad)
        # Only crop when the content is card-sized or a bit bigger, not a speck of dust.
        if (right - left) > 300 and (bottom - top) > 200:
            img = img.crop((left, top, right, bottom))
    if max(img.size) > 2400:
        img.thumbnail((2400, 2400))
    out = io.BytesIO()
    img.convert("RGB").save(out, "JPEG", quality=90)
    return out.getvalue()


def printer_name() -> str:
    if PRINTER:
        return PRINTER
    out = subprocess.run(["lpstat", "-d"], capture_output=True, text=True, timeout=10).stdout
    m = re.search(r"destination:\s*(\S+)", out)
    return m.group(1) if m else ""


def printer_state() -> str:
    name = printer_name()
    if not name:
        return "error"
    out = subprocess.run(["lpstat", "-l", "-p", name], capture_output=True, text=True, timeout=10).stdout
    if "media-empty" in out or "media-needed" in out:
        return "out_of_paper"
    if "disabled" in out or not out:
        return "error"
    return "ready"


def print_pdf(pdf: bytes) -> str:
    name = printer_name()
    if not name:
        raise RuntimeError("no printer set")
    run = subprocess.run(
        ["lp", "-d", name, "-t", "FormSaathi form", "-o", "media=A4", "-o", "print-scaling=none"],
        input=pdf,
        capture_output=True,
        timeout=60,
    )
    if run.returncode != 0:
        raise RuntimeError(run.stderr.decode(errors="replace").strip() or "lp failed")
    return run.stdout.decode(errors="replace").strip()


class Handler(BaseHTTPRequestHandler):
    server_version = "FormSaathiHelper/1"

    def log_message(self, fmt, *args):  # one line per request, never any content
        log(f"{self.command} {self.path} -> {args[1] if len(args) > 1 else ''}")

    def cors(self) -> None:
        origin = self.headers.get("Origin", "")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def reply(self, code: int, body: bytes, ctype: str = "application/json") -> None:
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def json(self, code: int, data: dict) -> None:
        self.reply(code, json.dumps(data).encode())

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        # Chrome asks before a public page may reach a local service.
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if self.path == "/status":
            scanner = "ready" if find_scanner() else "error"
            return self.json(200, {"scanner": scanner, "printer": printer_state()})
        if self.path == "/scan":
            try:
                return self.reply(200, scan(), "image/jpeg")
            except Exception as err:  # noqa: BLE001
                log(f"scan error: {err}")
                return self.json(502, {"error": "scan failed"})
        self.json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/print":
            return self.json(404, {"error": "not found"})
        length = int(self.headers.get("Content-Length") or 0)
        if not 0 < length <= MAX_PDF:
            return self.json(400, {"error": "send a PDF"})
        pdf = self.rfile.read(length)
        if not pdf.startswith(b"%PDF"):
            return self.json(400, {"error": "not a PDF"})
        state = printer_state()
        if state == "out_of_paper":
            return self.json(507, {"error": "out of paper"})
        try:
            job = print_pdf(pdf)
        except Exception as err:  # noqa: BLE001
            log(f"print error: {err}")
            return self.json(502, {"error": "print failed"})
        log(f"printed: {job}")
        self.json(200, {"ok": True})


if __name__ == "__main__":
    log(f"FormSaathi hardware helper on http://{HOST}:{PORT} (printer: {printer_name() or 'none'})")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
