// End-to-end voice test: a synthetic visitor fills the Aadhaar certificate by speaking Hindi.
// Uses the real Gemini Live session, the kiosk's own form engine and tool dispatch, the server's
// validation / PIN lookup / scan / PDF endpoints. macOS only (uses `say` for the visitor's voice).
//
//   npm run dev:server            (in another terminal)
//   node scripts/voice-e2e.mjs [--api http://localhost:8080] [--card path/to/card.jpg | --no-card] [--resume-test]
//
// Prints the conversation, every tool call, and saves the printed PDF to ./voice-e2e-output.pdf.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { fetchFilledPdf, fetchLiveToken, fetchTemplates, scanCard, setApiBase } from '../apps/kiosk/src/api.ts';
import { choiceFields, FormEngine, nextAskField, phaseOf, readbackList } from '../apps/kiosk/src/form/engine.ts';
import { LANGUAGES } from '../apps/kiosk/src/languages.ts';
import { LanguageTracker } from '../apps/kiosk/src/live/script.ts';

import { dispatchTool } from '../apps/kiosk/src/form/tools.ts';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const API = arg('--api', 'http://localhost:8080');
// Default card: a clearly marked SPECIMEN with made-up details (valid Verhoeff test number). Pass --no-card to test the voice fallback.
const CARD = process.argv.includes('--no-card') ? null : arg('--card', new URL('./fixtures/specimen-card.jpg', import.meta.url).pathname);
const RESUME_TEST = process.argv.includes('--resume-test');
// form1: the visitor has an electricity bill for the new address → Form 1.
// certificate: no document in their name → the certifier's certificate.
const SCENARIO = arg('--scenario', 'form1');
const VOICE = arg('--voice', 'Lekha'); // macOS Hindi voice
setApiBase(API);

// What the visitor says, by what the form needs next. Hindi, like a real visitor.
const ANSWERS = {
  start: 'नमस्ते जी, मुझे आधार कार्ड में अपना पता बदलवाना है',
  residency: 'मैं भारत में ही रहती हूँ',
  request_type: 'पता अपडेट करना है',
  has_document: 'हाँ जी, मेरे पास अपने नाम का बिजली का बिल है',
  no_document: 'नहीं जी, मेरे नाम पर कोई कागज़ नहीं है',
  update_items: 'सिर्फ़ पता बदलना है',
  basis: 'मेरे पास अपने दस्तावेज़ हैं, बिजली का बिल',
  doc_poa: 'बिजली का बिल',
  yes: 'हाँ जी, सही है',
  care_of: 'मेरे पति का नाम राम प्रसाद है',
  house_no: 'मकान नंबर चौबीस',
  street: 'गली नंबर तीन',
  landmark: 'गुरुद्वारा साहिब के पास',
  area_locality: 'मॉडल टाउन',
  village_town_city: 'लुधियाना',
  pin_bad: 'एक चार एक शून्य शून्य',
  pin_code: 'एक चार एक शून्य शून्य दो',
  post_office: 'मॉडल टाउन',
  district: 'लुधियाना',
  state: 'पंजाब',
  full_name: 'कमला देवी',
  dob: 'बारह मार्च उन्नीस सौ उनसठ',
  aadhaar_number: 'चार नौ नौ एक, एक आठ छह छह, पांच दो चार छह',
  correction: 'नहीं, मकान नंबर चौबीस नहीं, बयालीस है',
  all_right: 'हाँ, सब सही है, प्रिंट कर दीजिए',
  bye: 'धन्यवाद',
};

const t0 = Date.now();
const ts = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`;
const log = (...a) => console.log(ts(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = mkdtempSync(path.join(tmpdir(), 'formsaathi-e2e-'));
const clips = new Map();
function speech(text) {
  if (clips.has(text)) return clips.get(text);
  const base = path.join(tmp, `clip${clips.size}`);
  execFileSync('say', ['-v', VOICE, '-r', '160', '-o', `${base}.aiff`, text]);
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', `${base}.aiff`, `${base}.wav`]);
  const wav = readFileSync(`${base}.wav`);
  let o = 12;
  let pcm = Buffer.alloc(0);
  while (o < wav.length) {
    const id = wav.toString('ascii', o, o + 4);
    const size = wav.readUInt32LE(o + 4);
    if (id === 'data') pcm = wav.subarray(o + 8, o + 8 + size);
    o += 8 + size + (size & 1);
  }
  clips.set(text, pcm);
  return pcm;
}

// ---------- Session ----------

const engine = new FormEngine(await fetchTemplates());
let live = await fetchLiveToken();
let ai = new GoogleGenAI({ apiKey: live.token, httpOptions: { apiVersion: live.apiVersion } });
let session = null;
let handle = null;
let ready;
let modelText = '';
let lastKioskText = '';
let lastKioskAt = 0;
let scanReadAt = Infinity;
let heard = '';
const tracker = new LanguageTracker();
let heardDone = false;
let turnDone = false;
let pendingTools = 0;
let lastEventAt = Date.now();
const toolLog = [];

function onMessage(m) {
  lastEventAt = Date.now();
  if (m.setupComplete) ready?.();
  if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) handle = m.sessionResumptionUpdate.newHandle;
  if (m.goAway) log('goAway', m.goAway.timeLeft);
  if (m.toolCall?.functionCalls) {
    turnDone = false;
    for (const fc of m.toolCall.functionCalls) void runTool(fc);
  }
  const c = m.serverContent;
  if (!c) return;
  if (c.modelTurn || c.outputTranscription) turnDone = false; // the kiosk is talking (again)
  if (c.inputTranscription?.text) heard += c.inputTranscription.text;
  if (c.modelTurn) settleHeard();
  if (c.outputTranscription?.text) modelText += c.outputTranscription.text.replace(/<[^>]*>|\{[^}]*\}/g, '').replace(/\bresponse:\w+\{?\S*/g, '');
  if (c.interrupted) log('  (kiosk interrupted)');
  if (c.turnComplete) {
    if (modelText.trim()) {
      log(`KIOSK: ${modelText.trim()}`);
      lastKioskText = modelText.trim();
      lastKioskAt = Date.now();
    }
    modelText = '';
    turnDone = true;
  }
}

/** Like the kiosk: once the kiosk responds, the visitor's words are in; record them and judge the language. */
function settleHeard() {
  if (!heard || heardDone) return;
  heardDone = true;
  engine.noteVisitorSpoke(heard);
  const lang = tracker.observe(heard);
  if (lang && engine.setVisitorLanguage(LANGUAGES[lang].english)) {
    log(`  [language] visitor speaks ${LANGUAGES[lang].english}  (heard: ${heard.trim()})`);
  }
}

async function runTool(fc) {
  settleHeard();
  pendingTools++;
  const before = phaseOf(engine.state);
  const out = await dispatchTool(engine, fc.name, fc.args ?? {}, { onStaff: (r) => log(`  [staff called: ${r}]`) });
  const after = phaseOf(engine.state);
  const r = out.response;
  const brief = r.ok === false ? `FAIL ${r.problem}` : r.saved !== undefined ? `ok saved=${r.saved}` : 'ok';
  log(`  tool ${fc.name}(${JSON.stringify(fc.args ?? {})}) → ${brief}${before !== after ? `   [phase ${before} → ${after}]` : ''}`);
  toolLog.push({ name: fc.name, args: fc.args, ok: r.ok !== false });
  session.sendToolResponse({ functionResponses: [{ id: fc.id, name: fc.name, response: r }] });
  pendingTools--;
}

async function connect(withHandle) {
  const setup = new Promise((r) => (ready = r));
  session = await ai.live.connect({
    model: live.model,
    config: { ...live.config, sessionResumption: withHandle ? { handle: withHandle } : {} },
    callbacks: {
      onmessage: onMessage,
      onerror: (e) => log('ERROR', e.message),
      onclose: (e) => log(`(connection closed ${e.code} ${e.reason ?? ''})`),
    },
  });
  await Promise.race([setup, sleep(15000)]);
}

async function say(text) {
  lastVisitorAt = Date.now();
  log(`VISITOR: ${text}`);
  engine.noteVisitorSpoke();
  heard = '';
  heardDone = false;
  const pcm = speech(text);
  turnDone = false;
  for (let i = 0; i < pcm.length; i += 3200) {
    session.sendRealtimeInput({ audio: { data: pcm.subarray(i, i + 3200).toString('base64'), mimeType: 'audio/pcm;rate=16000' } });
    await sleep(100);
  }
  const silence = Buffer.alloc(3200).toString('base64');
  for (let i = 0; i < 15; i++) {
    session.sendRealtimeInput({ audio: { data: silence, mimeType: 'audio/pcm;rate=16000' } });
    await sleep(100);
  }
}

/** Wait until the kiosk has finished talking and no tools are running. */
async function waitForKiosk(maxMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    if (turnDone && pendingTools === 0 && Date.now() - lastEventAt > 1800) return true;
    // keep the mic "open" with silence so VAD behaves like a real kiosk
    session.sendRealtimeInput({ audio: { data: Buffer.alloc(3200).toString('base64'), mimeType: 'audio/pcm;rate=16000' } });
    await sleep(100);
  }
  return false;
}

// ---------- Visitor policy ----------

let pinTries = 0;
let saidStart = false;
let corrected = false;
let lastAsked = null;
let sameAskCount = 0;
let resumed = false;
let lastVisitorAt = Date.now();
let nudgedAt = 0;

function event(text) {
  const language = engine.state.visitorLanguage;
  session.sendRealtimeInput({ text: language ? `${text} Speak to the visitor in ${language}.` : text });
}

const silenceChunk = Buffer.alloc(3200).toString('base64');
async function idle(ms) {
  for (let t = 0; t < ms; t += 100) {
    session.sendRealtimeInput({ audio: { data: silenceChunk, mimeType: 'audio/pcm;rate=16000' } });
    await sleep(100);
  }
}

async function scanIfNeeded() {
  if (engine.state.scan.status !== 'waiting') return false;
  engine.scanStarted();
  if (!CARD) {
    log('  [scanner] no --card given: visitor taps "No card"');
    event(engine.skipScan());
    return true;
  }
  log(`  [scanner] scanning ${path.basename(CARD)}`);
  const result = await scanCard(new Blob([readFileSync(CARD)], { type: 'image/jpeg' }));
  log(`  [scanner] read: ${JSON.stringify(result.fields)}${result.problem ? ` problem: ${result.problem}` : ''}`);
  scanReadAt = Date.now();
  event(engine.scanSucceeded(result));
  return true;
}

/** Did the kiosk just ask something? (A question mark near the end of what it said.) */
function asked() {
  return /[?？]/.test(lastKioskText);
}

function answerFor() {
  const s = engine.state;
  const phase = phaseOf(s);
  if (phase === 'service') {
    if (!s.template) {
      if (!saidStart) {
        saidStart = true;
        return ANSWERS.start;
      }
      // The kiosk asks whether they have a document for the new address (that picks the form).
      return SCENARIO === 'certificate' ? ANSWERS.no_document : ANSWERS.has_document;
    }
    const next = choiceFields(s).find((f) => !s.values[f.id]);
    if (!next) return ANSWERS.yes;
    if (next.id === 'residency' || next.id === 'resident_status') return ANSWERS.residency;
    if (next.id === 'request_type' || next.id === 'purpose') return ANSWERS.request_type;
    return ANSWERS[next.id] ?? ANSWERS.yes;
  }
  // Answer the scan check only after the kiosk has spoken since the card was read.
  if (phase === 'scan') return s.scan.status === 'result' && lastKioskAt > scanReadAt ? ANSWERS.yes : null;
  if (phase === 'details') {
    const f = nextAskField(s);
    if (!f) return ANSWERS.yes;
    // If the kiosk keeps asking the same thing after we answered, it is probably confirming.
    sameAskCount = lastAsked === f.id ? sameAskCount + 1 : 0;
    lastAsked = f.id;
    if (sameAskCount % 2 === 1 && f.id !== 'pin_code') return ANSWERS.yes;
    if (f.id === 'pin_code') return pinTries++ === 0 ? ANSWERS.pin_bad : ANSWERS.pin_code;
    return ANSWERS[f.id] ?? ANSWERS.yes;
  }
  if (phase === 'confirm') {
    // Stay quiet while the kiosk reads back; answer when it asks. Say "yes" to each part,
    // then correct the house number once at the end, then approve.
    const allRead = readbackList(s).every((r) => r.confirmed);
    if (!asked()) return null;
    if (!allRead) return ANSWERS.yes;
    if (!corrected) {
      corrected = true;
      return ANSWERS.correction;
    }
    return ANSWERS.all_right;
  }
  return null;
}

// ---------- Run ----------

log(`model ${live.model} · api ${live.apiVersion} · card ${CARD ?? '(none: voice fallback)'}`);
await connect(null);
session.sendRealtimeInput({ text: live.openingPrompt });

const deadline = Date.now() + 9 * 60_000;
while (Date.now() < deadline) {
  const quiet = await waitForKiosk();
  if (!quiet) log('  (kiosk still busy after 45 s, answering anyway)');
  if (await scanIfNeeded()) continue;

  if (phaseOf(engine.state) === 'print') {
    const pdf = await fetchFilledPdf(engine.state.template.id, engine.pdfValues());
    writeFileSync('voice-e2e-output.pdf', Buffer.from(await pdf.arrayBuffer()));
    log('PRINTED → voice-e2e-output.pdf');
    await say(ANSWERS.bye);
    await waitForKiosk(15000);
    break;
  }

  if (RESUME_TEST && !resumed && phaseOf(engine.state) === 'details' && handle) {
    resumed = true;
    log(`  [resume test] dropping the connection and resuming with handle`);
    session.close(); // Gemini won't resume while the old connection is still open
    await sleep(300);
    await connect(handle);
    event('[Kiosk event] The connection was briefly interrupted. Continue exactly where you were.');
    continue;
  }

  const answer = answerFor();
  if (!answer) {
    // Same as the kiosk's silence timer: after 20 s with nobody talking, ask if they are still there.
    const quietSince = Math.max(lastKioskAt, lastVisitorAt, nudgedAt);
    if (Date.now() - quietSince > 20_000) {
      nudgedAt = Date.now();
      log('  [silence 20 s] kiosk asks if the visitor is still there');
      event('[Kiosk event] The visitor has been silent for 20 seconds. Gently ask if they are still there.');
    }
    await idle(1500);
    continue;
  }
  await say(answer);
}

session.close();
const s = engine.state;
console.log('\n===== RESULT =====');
console.log('phase:', phaseOf(s), '| tool calls:', toolLog.length, '| failed:', toolLog.filter((t) => !t.ok).length);
for (const [id, v] of Object.entries(s.values)) {
  console.log(`  ${id.padEnd(18)} ${v.value.padEnd(24)} ${v.source.padEnd(6)} ${v.confirmed ? 'confirmed' : ''}${v.previous ? ` (was ${v.previous})` : ''}`);
}
process.exit(phaseOf(s) === 'print' ? 0 : 1);
