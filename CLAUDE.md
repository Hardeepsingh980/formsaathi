# FormSaathi

A voice kiosk for banks and government offices (Aadhaar centres first). People who can't fill forms alone (elderly, low literacy, migrants) speak in their own language, scan their ID, answer a few questions, hear everything read back, and get a correctly filled form printed on the official layout.

Hackathons: Scaler × Wispr Flow "India Runs on Voice", and Build with Google Gemini.

## Reference material in this repo
- `docs/reference/aadhaar-enrolment-update-certificate.pdf`: page 1 is the blank official form, page 2 a filled sample. This is the first form template.
- `docs/design/*.png`: approved screens (1080×1920 portrait kiosk, light theme). Match them.
- `docs/design/source-html/*.dc.html`: the HTML source of those screens. Copy colours, spacing, type sizes and CSS keyframe animations from here. Ignore `support.js`, `<x-dc>`, `<helmet>` and the `data-dc-script` block; they belong to the design tool.

## Docs to read before writing Gemini code
- Live API over WebSockets: https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket
- Ephemeral tokens (browser connects directly, key stays on server): https://ai.google.dev/gemini-api/docs/ephemeral-tokens
- JS SDK: https://www.npmjs.com/package/@google/genai
- pdf-lib (write values onto the original PDF): https://pdf-lib.js.org
- API key: https://aistudio.google.com/apikey

Check these pages for the current model names and SDK calls instead of relying on memory. Live API is preview and changes often.

## Stack
- Monorepo with npm workspaces: `apps/kiosk` (React + Vite + TypeScript), `apps/admin` (React + Vite + TypeScript), `server` (Node + Express + TypeScript).
- The kiosk persona is a woman: voice from env `GEMINI_LIVE_VOICE` (default `Sulafat`), and feminine Hindi/Punjabi grammar for herself (मैं कर सकती हूँ / ਮੈਂ ਕਰ ਸਕਦੀ ਹਾਂ). She greets in the kiosk's default language only, then switches to whatever language the visitor answers in.
- Gemini Live API for voice. Model from env `GEMINI_LIVE_MODEL`, default `gemini-3.8-live` (3.x is needed for Punjabi; `gemini-3.1-flash-live-preview` is now legacy). On 3.8: function calls are async by default, so mark form tools `BLOCKING`; proactive audio is always on; no `thinkingLevel`. Turn on input and output audio transcription for captions.
- Browser connects to Live API with a single-use ephemeral token minted by `server` (`POST /api/live-token`). Never ship `GEMINI_API_KEY` to the browser. Tokens use API version `v1beta` per the docs (env `GEMINI_LIVE_API_VERSION`); the server builds the session config, locks the token to it, and returns both to the kiosk.
- Gemini vision (standard generateContent, called from `server`) for: reading the scanned ID, and understanding an uploaded blank form.
- pdf-lib on `server` to fill the original form PDF at the template's coordinates.
- Templates stored as JSON files in `server/data/templates/` for now (Cloud Storage later).
- Deploy target: Google Cloud Run (one container serving server + built frontends).

## Environment
```
GEMINI_API_KEY=
GEMINI_LIVE_MODEL=gemini-3.8-live
GEMINI_LIVE_API_VERSION=v1beta
GEMINI_VISION_MODEL=gemini-3.8-flash
HARDWARE_MODE=sim           # sim | real
ADMIN_PIN=1234
PORT=8080
```

## Kiosk voice flow (see screens 01–06)
1. Welcome: one Start button. The kiosk greets in the kiosk's languages (from kiosk config, set by admin), detects the language from the person's first words, replies in it, switches if they switch.
2. Choose service: match what they said to an enabled template, confirm it, ask choice fields (Update/New, Resident/NRI).
3. Scan: "Place your Aadhaar card face down and close the lid." Image → server → Gemini vision → fill fields whose source is `scan`.
4. Questions: ask missing fields one at a time by meaning, not label ("C/o" → "Father's or husband's name?"). Live form preview fills as they answer. Values stored in BLOCK LETTERS, transliterated to Latin script; captions stay in the person's script.
5. Read-back: every field aloud; numbers digit by digit, names letter by letter. A correction changes only that field.
6. Print: fill the PDF, print, then explain the remaining paper steps (photo, signature, certifier stamp, submit within 3 months). Wipe all session data.

## Live API tools (function calling)
The model fills the form only through these. Form state lives in the app, never only in model speech.
- `select_form(template_id)`
- `set_choice(field_id, option)`
- `request_scan()`
- `set_field(field_id, value)`: server validates; returns ok or a reason to re-ask
- `confirm_field(field_id)`
- `call_staff(reason)`
- `finish_form()`

System instruction is generated per session from the approved template: field meanings, ask-prompts, rules, documents list, kiosk languages.

## Lessons from testing the Live model (keep these)
- `confirm_field` must be BLOCKING. As NON_BLOCKING with a SILENT reply the model stalled after the first call.
- Read-back goes in parts (one per template section) with "is this right?" after each; one long read-back stalled.
- The model drifts back to the kiosk's default language after short answers. The kiosk detects the visitor's language from the script of the input transcription and adds `speak_to_visitor_in` to every tool reply and kiosk event. Don't send it as a standalone text message: realtime text input interrupts the kiosk's reply in progress. Keep ask-prompt examples to the model in English only, and write example greetings in each language's own script (a Latin example made captions romanized).
- Do NOT pass `languageCodes` to `inputAudioTranscription`. With ["pa","hi","en"] short Hindi answers were transcribed in Gurmukhi AND the model replied in Punjabi to Hindi speech; without hints it followed the visitor correctly.
- Speech recognition can still write one language in the other's script, so language detection is sticky (`LanguageTracker` in `apps/kiosk/src/live/script.ts`): an utterance only counts if it has a grammar word of that language (ਦਾ, ਵਿੱਚ, ਨੂੰ / का, में, मुझे; not "है", which both share), and a switch needs 5+ words or two such utterances in a row.
- Read-back: one `confirm_field` call marks a whole part and the reply says exactly what to read. Per-field confirms with a bare "ok" reply made the model loop (170 calls).
- The model padded a 5-digit PIN to 6 to make it valid. The engine rejects numbers that extend the digits the visitor actually said.
- The model may confirm scanned details before asking. The engine refuses `confirm_field` on scanned fields until the visitor has spoken after the scan result.
- The model guesses (PIN digits, city from the kiosk's location) unless told not to. The engine also refuses to skip a field before the visitor has spoken since it was asked.
- Session resumption: close the old connection first; Gemini refuses a resume while it is open. The token uses `lockAdditionalFields: []` so the client can pass `sessionResumption.handle`.
- Output transcription can contain markers like `<no speech>{pause}`; strip them from captions.
- Service choices the model set by voice are read back first ("Your request"): it inferred "resident" without asking. Taps count as confirmed.
- Interruptions: the kiosk's own voice echoing from the speakers, or people talking nearby, cut it off mid-sentence (white noise and coughs never did). Fixed with `startOfSpeechSensitivity: LOW` + `prefixPaddingMs: 300` and a client barge-in gate (`apps/kiosk/src/live/bargeIn.ts`): while the kiosk speaks, mic audio passes only after 0.3 s of sound well above the background. Leave end-of-speech at the default; making it slower confused turn-taking.
- Run `node scripts/voice-e2e.mjs` (both `--scenario form1` and `--scenario certificate`) after changing the prompt, tools, engine or templates.

## Error handling (screen 04b)
- Never guess. Unclear → ask again. After 2 failed tries on a field → digit-by-digit mode, then offer staff.
- High background noise → ask them to wear the headset.
- Validate: PIN 6 digits; Aadhaar 12 digits + Verhoeff checksum; mobile 10 digits starting 6–9; real dates.
- 20 s silence → "Are you still there?"; 60 s → wipe and reset.
- Scan fails twice → collect those fields by voice.
- "Call staff" button always visible; saying "help"/"madad" in any language triggers it.

## Template JSON (one per form)
```
{
  id, title, shortTitle, summary, useWhen, pdfPath, pdfPage, pageSize,
  rules: [...], validityDays, documents: [...],
  scan?: { document, skipWhen? },     // e.g. skipWhen "purpose=enrolment"
  sections: [{ id, label }],          // read-back goes section by section
  fields: [{
    id, label, meaning, type: "text|digits|date|choice|email|signature|photo",
    source: "scan|ask|choice|auto|paper", auto?: "today|pin",
    required, when?,                  // shared/when.ts: "purpose=enrolment OR update_items has address"
    multi?, stage?: "service|details",// choices: several ticks? asked while choosing the service or with details
    validate?: { pattern?, length?, checksum? }, mask?: "last4", readAs?: "letters",
    askPrompt: { en, hi, pa }, options?: [{ value, label: {en,hi,pa}, box }],
    page, boxes: [{ x, y, w, h, cells? }]   // PDF points, bottom-left origin; cells = character boxes
  }],
  paperSteps: [{ id, title: {en,hi,pa}, detail, highlight? }]
}
```
Ids the kiosk relies on: full_name, dob, gender, aadhaar_number (scan); pin_code; post_office, district, state, sub_district (auto from PIN).
For the Aadhaar certificate: Post Office, District and State are `auto` from PIN (confirm in read-back). Photo, signature and the whole certifier section are `paper` and never filled. Aadhaar number is printed in full on this form (it requires it) but masked on screen.

## Admin (screen admin-review)
PIN-protected. Kiosk settings: region, enabled languages + default, enabled forms, hardware mode. Upload blank form → `server/src/admin/pdfGeometry.ts` finds every box in the PDF's vector drawing (pdfjs) → Gemini (`GEMINI_ADMIN_MODEL`) chooses among those candidate boxes and proposes fields (meaning, type, source, conditions, questions) → admin reviews in a table plus a PDF preview with boxes overlaid, fixes flagged fields, test-prints, approves → saved as template JSON. Positions always come from the PDF geometry, never the model's guess. Every property in the extraction schema is required: with optional ones the model silently dropped options and questions.

## Hardware layer
`apps/kiosk/src/hardware/` with two interfaces; the rest of the app only talks to these.
- `Scanner`: `scan(): Promise<Blob>`, events `ready | lid_open | scanning | error`
- `Printer`: `print(pdf: Blob): Promise<void>`, events `ready | printing | out_of_paper | error`
- `sim` adapters: webcam/file upload; PDF preview in a modal. Hidden dev panel (Ctrl+D) to trigger every error state.
- `real` adapters: stubs with TODOs calling a local helper service (SANE/TWAIN for scan, CUPS/IPP for print).

## Privacy
No audio or ID images stored. Nothing persisted per visitor. Wipe state after every session. No visitor data in logs.

## Design tokens (from the approved screens)
Background #F5F6F8, cards #FFFFFF with border #E3E7EE and soft shadow, text #0F1726, muted #5B6476, primary #2F5BFF, warning/help #FF9F43 (text #C2410C), success #16A34A. Fonts: Plus Jakarta Sans, Noto Sans Devanagari, Noto Sans Gurmukhi, IBM Plex Mono for form values. Touch targets ≥ 96px at 1080 width. Respect prefers-reduced-motion.

## Build order
1. Scaffold monorepo, env, `/api/live-token`, a kiosk page that holds a voice conversation with captions.
2. Aadhaar certificate template JSON (hand-written from the reference PDF) + function tools + live form preview.
3. Scan (sim) → Gemini vision → fill scan fields.
4. Read-back, validation, error flows, silence timers, call staff.
5. PDF fill with pdf-lib + print (sim) + paper-steps screen + wipe.
6. Admin: settings, upload → Gemini field extraction → review → approve.
7. Polish UI to match the screens; Dockerfile for Cloud Run.

## Working rules
- Small commits per step; keep it runnable after each step.
- Ask before adding a dependency that isn't listed here.
- Write a short README section for anything that needs manual setup.
