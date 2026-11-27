# FormSaathi

A voice kiosk that helps people fill official forms by speaking in their own language. It is for Aadhaar centres first, then bank branches and government offices: people who can't fill forms alone (elderly, low literacy, migrants) tap one button, speak Punjabi, Hindi or English, scan their ID card, answer a few questions, hear everything read back, and get the official form printed, filled in.

**Status:** working prototype for two forms: **UIDAI Form 1 (Aadhaar Enrolment and Update)** and the **Certificate for Aadhaar Enrolment / Update**. The kiosk picks the right form (for an address change it asks whether they have a document for the new address), scans their Aadhaar card, asks only the questions that apply, reads everything back, prints the filled form on the official layout, explains the paper steps, and wipes itself. The admin app sets up new forms from a blank PDF with Gemini. See `CLAUDE.md` for the full product brief.

**Live demo:** https://formsaathi-945707801757.asia-south1.run.app (kiosk, use Chrome and allow the microphone) · https://formsaathi-945707801757.asia-south1.run.app/admin (admin)

## Quick start (Docker)

```bash
docker compose up --build
```

Open http://localhost:8080 for the kiosk and http://localhost:8080/admin for the admin app (PIN `1234`, or `ADMIN_PIN`).

No key or `.env` file is needed to start. Without a Gemini key the welcome screen says **"Gemini API key not set"** and offers a tour of every screen with sample data (Service, Scan, Questions, Read-back, Print). To turn on voice, ID scanning and form reading:

```bash
cp .env.example .env
```

Set `GEMINI_API_KEY=` in `.env` (get one at https://aistudio.google.com/apikey), then run `docker compose up --build` again. Use Chrome, allow the microphone, and wear headphones.

## Setup (development, without Docker)

You need Node.js 22.18 or newer (the server runs TypeScript directly with Node). Use Chrome or Edge for the kiosk page.

1. Get a Gemini API key at https://aistudio.google.com/apikey.
2. Create `.env` in the repo root:

   ```bash
   cp .env.example .env
   ```

   Then set `GEMINI_API_KEY=` to your key. The key stays on the server. The browser only ever gets a single-use token that expires.
3. Install dependencies:

   ```bash
   npm install
   ```

## Run (development)

```bash
npm run dev
```

This starts:
- the API server on http://localhost:8080 (`server/`)
- the kiosk on http://localhost:5173 (`apps/kiosk/`). Open this one, in Chrome.
- the admin app on http://localhost:5174/admin/ (`apps/admin/`). The PIN is `ADMIN_PIN` from `.env`.

Use headphones. With laptop speakers, the microphone can hear the kiosk and cut it off.

The kiosk runs with simulated hardware (`HARDWARE_MODE=sim`):
- **Scanner:** when the kiosk asks for the card, a window opens with your webcam. Hold the Aadhaar card up to it and tap **Capture card**, or tap **Upload image** and pick a photo of the card.
- **Printer:** the filled PDF opens in a window instead of printing. The 10-second wipe countdown waits while that window is open.
- **Dev panel:** press **Ctrl+D** to make the next scan or print fail (scanner error, lid open, unreadable card, out of paper, printer error).

## What to test

The whole visit, in Hindi or Punjabi:

1. **Start.** Tap the blue Start button. The kiosk (a woman's voice) greets you in Punjabi. Answer in Punjabi, Hindi or English; she switches to your language and stays in it.
2. **Service.** Say you want to change your address on Aadhaar. The kiosk asks whether you have a document for the new address (electricity bill, bank passbook…). Yes → **Form 1**; no → the **certificate**. The form card appears ("Matched from your words") with its questions as chips (purpose, resident or NRI, what to update, documents or head of family); answer by voice or tap them.
3. **Scan.** It asks you to place the card face down. Capture or upload the card. Name, date of birth and Aadhaar (masked, last 4 digits) appear under "Found on your card". Say "haan" or tap "Looks right". Tap "No card" to give these by voice instead.
4. **Questions.** It asks only what applies, one at a time (for a Form 1 address update: house number, street, landmark, area, city, PIN and the proof of address). The form preview fills in as you answer, in BLOCK LETTERS, and scrolls to the current question. Post office, sub-district, district and state fill themselves from the PIN.
   - Say a 5-digit PIN: it asks again. Fail twice: digit-by-digit boxes appear.
   - Say "pata nahi" to the landmark: it is left empty.
5. **Read-back.** It reads back part by part (your request, personal details, address, documents) and asks "is this right?" after each. Names are spelled letter by letter and numbers digit by digit. Correct one thing ("house number is 42, not 24"): only that row changes and turns orange.
6. **Print.** Say "haan, print kar do". The PDF opens (simulated printer). The screen shows the four paper steps and the kiosk explains them. After 10 seconds (or **Done**) it returns to the welcome screen with everything wiped.
7. **Help.** Say "madad" or tap **Call staff**. A "staff is on the way" banner appears, and the server log prints a `[staff]` line.
8. **Silence.** Stay quiet for 20 seconds: it asks if you are still there. After 60 seconds it resets.

### Admin: set up a new form

1. Open http://localhost:5174/admin/ and enter the PIN.
2. **Forms → Add a form**: drop the blank PDF. The app finds every box, tick box and digit cell in the PDF's drawing; then Gemini (`GEMINI_ADMIN_MODEL`, default `gemini-3.8-flash`) works out what each field means, whether it is scanned, asked or left for paper, when it applies, and how to ask for it in Punjabi, Hindi and English. This takes 1–4 minutes; the card shows progress.
3. **Review**: the blank form is shown with every field outlined (green ID scan, blue ask, purple choice, grey auto, orange needs review, dashed paper). Click a box or a table row to edit that field. **Redraw** a box by clicking one of the detected dashed boxes, or drag a new one. Fields Gemini was unsure about are orange: fix them and press **Looks right**.
4. **Test print** fills every field with sample values so you can check each one lands in its box.
5. **Approve & publish** saves the template to `server/data/templates/` and turns it on for the kiosk. **Review & edit** on a published form reopens it the same way.

**Kiosk settings** sets the branch, languages (and the default), which forms are on, and simulated or real hardware. Changes apply to the next visit.

### Automated voice test (macOS)

`scripts/voice-e2e.mjs` plays a synthetic Hindi-speaking visitor (macOS `say`) through the real Gemini session, using the kiosk's own form engine. It fills the whole form, including a wrong PIN and a correction during read-back, and saves the printed PDF to `voice-e2e-output.pdf`.

```bash
npm run dev:server
```

```bash
node scripts/voice-e2e.mjs --resume-test
```

`--scenario form1` (default): the visitor has an electricity bill, so the kiosk uses Form 1. `--scenario certificate`: no document, so it uses the certificate. It scans `scripts/fixtures/specimen-card.jpg`, a clearly marked specimen with made-up details. You can also use it with the simulated scanner's **Upload image**. Pass `--card path/to/photo.jpg` to use another card, or `--no-card` to have the visitor tap "No card" and give the details by voice. `--resume-test` drops the connection mid-visit to check that the session resumes. A run takes about 3–4 minutes.

### Screen previews (no microphone or key needed)

Add `?preview=service`, `scan`, `details`, `digits`, `confirm` or `print` to the kiosk URL to see each screen with sample data. A bar at the bottom steps between them.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "GEMINI_API_KEY is not set" | Add the key to `.env` in the repo root and restart `npm run dev`. |
| "Could not start a voice session" | The server log shows Gemini's error. If it is about the API version, set `GEMINI_LIVE_API_VERSION=v1alpha`. If the model is not found, set `GEMINI_LIVE_MODEL` to a current Live model from https://ai.google.dev/gemini-api/docs/models. |
| Card scan says it could not read the card | Use a sharp, well-lit photo of the front side. Scanning uses `GEMINI_VISION_MODEL` (default `gemini-3.8-flash`). |
| Admin: a form stays on "Gemini is reading" or shows an error | The server log has the reason. Use the original digital PDF of the blank form: scanned (image-only) PDFs have no boxes to find. |
| Post office, district and state are asked by voice | The PIN lookup (India Post directory, `api.postalpincode.in`) did not answer or does not know the PIN. |
| The kiosk stops talking when there is noise | While the kiosk speaks, the mic only passes sound that is clearly louder than the room for 0.3 s (`apps/kiosk/src/live/bargeIn.ts`, `BARGE_IN_MIN_LEVEL`). Raise it a little for a loud room; the headset is still the best fix. |
| No microphone or camera prompt | The page must be on `localhost` or HTTPS. The Claude desktop Browser pane blocks the mic and camera, so use Chrome. |

## Run (production build)

```bash
npm run build
```

```bash
npm start
```

The server serves the built kiosk (at `/`), the admin app (at `/admin/`) and the API together on `PORT` (default 8080). The `Dockerfile` does the same in one container.

## Deploy to Google Cloud Run

The key goes into Secret Manager, not into the image.

```bash
printf '%s' "YOUR_GEMINI_KEY" | gcloud secrets create formsaathi-gemini-key --data-file=-
```

```bash
gcloud run deploy formsaathi --source . --region asia-south1 --allow-unauthenticated --set-secrets GEMINI_API_KEY=formsaathi-gemini-key:latest --set-env-vars ADMIN_PIN=choose-a-pin
```

The Cloud Run service account needs the **Secret Manager Secret Accessor** role on that secret. Cloud Run gives an HTTPS URL, which the microphone needs. Admin changes (settings, new forms) are kept only until the container restarts; templates in the repo come back on each deploy.

## Kiosk PC with a real scanner and printer (Ubuntu)

The kiosk PC only runs Chrome and a small helper; the server stays on Cloud Run (or any Docker host).
Tested on Lubuntu 24.04 with a Canon G3010 (WSD scanner, IPP printer) on the same Wi-Fi.

1. Set the printer up in Ubuntu first (Settings → Printers), and check `scanimage -L` lists the scanner.
2. Copy `kiosk-pc/` to `~/formsaathi-kiosk/` on the kiosk PC, then:
   ```bash
   cd ~/formsaathi-kiosk && chmod +x start-kiosk.sh hardware-helper.py
   mkdir -p ~/.config/systemd/user ~/.config/autostart
   cp formsaathi-hardware.service ~/.config/systemd/user/ && systemctl --user enable --now formsaathi-hardware
   cp formsaathi-kiosk.desktop ~/.config/autostart/
   pkill -x chrome; python3 grant-media.py   # allow mic, camera and the helper without prompts
   ```
3. Give the printer a direct queue (Ubuntu's auto-created `implicitclass` queues can stall with "No suitable destination host"):
   `lpadmin -p FormSaathi_Canon -E -v ipp://<printer>.local:631/ipp/print -m everywhere` (find the name with `avahi-browse -tr _ipp._tcp`).
   `FORMSAATHI_PRINTER` in `formsaathi-hardware.service` names it. Turn on auto-login for the kiosk user.

Chrome opens `/?hardware=real` full-screen at login. `?hardware=real|sim` overrides the admin setting for that screen only,
so the public demo link stays simulated. The visitor places the card and taps **Scan now** (a flatbed can't sense the card).
The helper listens on `127.0.0.1:7400` only, crops the scan to the card in memory and prints with `lp`; it stores nothing.
Check it with `curl http://127.0.0.1:7400/status` and `journalctl --user -u formsaathi-hardware`.

## Layout

```
server/src/              Express API
  liveConfig.ts          system instruction + the 7 form tools, built from the templates
  liveToken.ts           ephemeral token, locked to that config
  validation.ts          per-field checks (BLOCK LETTERS, Verhoeff, PIN, real dates)
  pincode.ts             PIN → post office, district, state
  vision.ts              Aadhaar card → name, DOB, number (Gemini vision)
  pdfFill.ts             writes values into the original PDF's character cells (pdf-lib)
  admin/                 admin API: PIN sign-in, settings, upload → pdfGeometry (boxes) → extract (Gemini) → drafts → publish
server/data/templates/   form templates (JSON); forms/ holds the blank PDFs; drafts/ holds forms being reviewed
server/data/kiosk-config.json   branch, languages, enabled forms, hardware mode
shared/when.ts           field conditions ("purpose=update OR update_items has address"), shared by server and apps
apps/admin/src/          admin app: forms, review (PDF.js preview with boxes), settings, hardware
apps/kiosk/src/
  form/engine.ts         form state machine; the only way the model changes the form
  form/tools.ts          Live API tool calls → engine
  live/                  Gemini Live session (mic, playback, captions, resumption)
  visit/controller.ts    one visit: session + engine + hardware + timers
  hardware/              Scanner / Printer interfaces, sim adapters, real stubs
  screens/               welcome + the five visit phases (screens 01–06)
  components/Motion.tsx  aurora, voice orb, word-by-word captions, confetti (all off under reduced motion)
scripts/voice-e2e.mjs    automated voice test
```

## Privacy

No audio or card images are stored. The card image is sent once to Gemini to read it and then dropped. Form values live only in the kiosk page's memory and in the single request that fills the PDF. Everything is cleared when the visit ends. The server never logs what visitors say or the values they give. The only outside call besides Gemini is the PIN lookup, which sends just the 6-digit PIN.
