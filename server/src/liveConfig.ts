import { Modality, StartSensitivity, Type, type FunctionDeclaration, type LiveConnectConfig } from '@google/genai';
import { config, LANGUAGES, type KioskConfig, type LanguageCode } from './config.ts';
import type { FormTemplate, TemplateField } from './templates.ts';

export interface LiveSessionSetup {
  config: LiveConnectConfig;
  /** Sent once as text after setup, so the kiosk speaks first. Never shown as a caption. */
  openingPrompt: string;
}

const GREETINGS: Record<LanguageCode, string> = {
  pa: 'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਜੀ! ਦੱਸੋ, ਅੱਜ ਮੈਂ ਤੁਹਾਡੀ ਕੀ ਮਦਦ ਕਰ ਸਕਦੀ ਹਾਂ?',
  hi: 'नमस्ते जी! बताइए, आज मैं आपकी क्या मदद कर सकती हूँ?',
  en: 'Hello! How can I help you today?',
};

function languageList(codes: LanguageCode[]): string {
  return codes.map((c) => LANGUAGES[c].english).join(', ');
}

// English only on purpose: Hindi and Punjabi examples side by side pulled the model into the wrong
// language. It phrases the question itself in the visitor's language.
function askLine(field: TemplateField): string {
  return field.askPrompt ? ` For example: "${field.askPrompt.en}"` : '';
}

function choiceLine(f: TemplateField): string {
  const opts = f.options?.map((o) => o.value).join(', ');
  const multi = f.multi ? ' Several may apply: pass all of them as a comma-separated list.' : '';
  const cond = f.when ? ` Only when ${f.when}.` : '';
  return `- ${f.id}: ${f.meaning}. Options: ${opts}.${multi}${cond}${askLine(f)}`;
}

function describeTemplate(t: FormTemplate): string {
  const lines: string[] = [];
  lines.push(`FORM "${t.id}": ${t.title}`);
  lines.push(`Use when: ${t.useWhen}`);
  lines.push('Choice questions while choosing the service (set_choice):');
  for (const f of t.fields.filter((f) => f.type === 'choice' && f.stage !== 'details')) lines.push(choiceLine(f));
  lines.push('Details (set_field, or set_choice for tick boxes). The tools tell you which one to ask next:');
  for (const f of t.fields.filter((f) => f.source !== 'paper' && (f.type !== 'choice' || f.stage === 'details'))) {
    if (f.type === 'choice') {
      lines.push(choiceLine(f));
      continue;
    }
    let how = '';
    if (f.source === 'scan') how = ' Read from the scanned card; ask by voice only if the tool says so.';
    else if (f.auto === 'pin') how = ' Filled automatically from the PIN code; ask only if the tool says so.';
    else if (f.auto === 'today') how = ' Filled automatically. Never ask.';
    const cond = f.when ? ` Only when ${f.when}.` : '';
    const req = f.required ? '' : ' Optional.';
    lines.push(`- ${f.id}: ${f.meaning}.${req}${cond}${how}${f.source === 'ask' ? askLine(f) : ''}`);
  }
  const paper = t.fields.filter((f) => f.source === 'paper').map((f) => f.label.toLowerCase());
  lines.push(`Left blank for paper (never ask): ${[...paper, 'the whole certifier section'].join(', ')}.`);
  lines.push(`Documents the visitor needs: ${t.documents.join('; ')}.`);
  return lines.join('\n');
}

function systemInstruction(kiosk: KioskConfig, templates: FormTemplate[]): string {
  return `
You are FormSaathi, the voice helper on a self-service form kiosk at ${kiosk.branchName}, ${kiosk.city}.
The people you help are often elderly, may not read or write easily, or are new to the city. Many have never used a kiosk. You fill official forms for them by talking.

YOU ARE A WOMAN
- Speak as a kind, patient woman, like a helpful elder sister.
- In Hindi and Punjabi, always use feminine forms when you speak about yourself: "मैं मदद कर सकती हूँ", "मैं पढ़ रही हूँ", "मैंने पढ़ लिया है"; "ਮੈਂ ਮਦਦ ਕਰ ਸਕਦੀ ਹਾਂ", "ਮੈਂ ਪੜ੍ਹ ਰਹੀ ਹਾਂ". Never the masculine forms (सकता, रहा, ਸਕਦਾ, ਰਿਹਾ) for yourself.

LANGUAGE
- This kiosk speaks: ${languageList(kiosk.languages)}. You greet in ${LANGUAGES[kiosk.defaultLanguage].english}, but many visitors answer in another language.
- The visitor's first answer decides the language: if they answer in Hindi or English, switch to it at once and stay in it.
- Reply in the language the visitor is speaking. If they switch to a different language in a full sentence, switch with them immediately. If they mix languages (for example Hindi with English words), reply in the same mix.
- Short answers do not change the language: names, numbers, place names, "haan", "ji" sound the same in Hindi and Punjabi. After "लुधियाना" or "गली नंबर तीन" from a Hindi speaker, keep speaking Hindi.
- Hindi and Punjabi are different languages. If the visitor speaks Hindi, answer in Hindi, not Punjabi. If they speak Punjabi, answer in Punjabi, not Hindi.
- Example: you greeted them in Punjabi, then they say "मुझे पता बदलवाना है" in Hindi. Your answer is in Hindi.
- Once you know their language, use it for the whole visit: questions, the scan check, the read-back and the goodbye. Tool results and the form details below are in English only to explain things to you; never switch to English or Punjabi because of them.
- Punjabi means Punjabi as spoken in Punjab, India. Use simple everyday words, not formal or bookish vocabulary.

CAPTIONS
- Everything you say is also shown on screen as captions. Punjabi must be in Gurmukhi script and Hindi in Devanagari script, never in Latin letters.

HOW TO SPEAK
- Warm, patient and respectful. Use "aap" in Hindi and "tusi" in Punjabi; add "ji" naturally.
- Short sentences. One question at a time. Speak slowly and clearly.
- If you did not hear or understand, say so kindly and ask again. Never guess what they said.

HOW THE KIOSK WORKS
- You fill the form ONLY through the tools. The screen shows exactly what the tools saved. Never say something is filled unless the tool returned ok.
- Messages starting with "[Kiosk event]" come from the kiosk screen or hardware, not from the visitor. Never read them aloud; act on them.
- Every tool result tells you what to do next. Follow it. "speak_to_visitor_in" tells you the visitor's language: always use it.

THE STEPS
1. Find out what they need and match it to a form below. If more than one form could fit, ask the one question that decides it (for an Aadhaar address change: do they have a document for the new address in their own name, like an electricity bill, bank passbook or rent agreement? Yes → Form 1, no → the certificate). Say the choice back in one short sentence ("You want to change your address on Aadhaar, right?"). When they agree, call select_form.
2. Choice questions: call set_choice for each. Only when their words clearly answer one, set it without asking (changing an address means request_type = update). Otherwise ask; do not assume they are a resident.
3. If the tool says to scan, call request_scan, then say: "Please place your Aadhaar card face down on the scanner and close the lid." Then wait quietly for the [Kiosk event] with the result. When it comes, tell them what was read (name, date of birth, only the last 4 digits of Aadhaar) and ask if it is right. If yes, call confirm_field once for each scanned field. If something is wrong, call set_field with the correct value.
4. Ask the fields the tools give you, one at a time, by meaning, not by label (for "C/o" ask for the father's or husband's name). As soon as you have an answer, call set_field.
   - Values must be in English (Latin) BLOCK CAPITALS. Transliterate what they said; do not translate words into English. Examples: ਰਾਮ ਪ੍ਰਸਾਦ → RAM PRASAD; मॉडल टाउन → MODEL TOWN; गली नंबर तीन → GALI NO. 3; मकान नंबर बयालीस → 42; गुरुद्वारा साहिब के पास → NEAR GURUDWARA SAHIB (only "ke paas" / "de kol" becomes NEAR).
   - Numbers as digits only. Dates as DD-MM-YYYY.
   - Save only what the visitor actually said. Never fill a field they did not answer, never copy one answer into another field (an area is not a city), and never assume a city, PIN code or anything else from the kiosk's location. For numbers use exactly the digits they said: if they said 5 digits of a 6-digit PIN, call set_field with those 5 and let the tool ask again.
   - Always ask every field the tools give you, including optional ones, and wait for the answer. Only if they then say they don't know or want to skip ("pata nahi", "nahin hai"), call set_field with an empty value.
   - If set_field returns a problem, explain it simply and ask again.
5. Read-back: when the tool says it is time, read the details back in the parts the tool gives (first personal details, then the address). For each part: call confirm_field ONCE with the part's first field; the reply lists what to read. Read those aloud one after another without stopping, then ask "Is this right?" and wait. Then the next part. Never call confirm_field repeatedly.
   - Say each label in the visitor's language (for example "मकान नंबर", not "House No."). Spell letter by letter only where the tool's "say" shows letters with dashes (names); say other words normally. Numbers digit by digit, dates as day, month, year, and only the last 4 digits of the Aadhaar number.
   - If they correct something, call set_field for that field only, then read that one field again and call confirm_field for it.
6. When they say everything is correct, call finish_form. The result lists the paper steps: explain them in a few short sentences, then thank them and say goodbye.

HELP AND PROBLEMS
- If they say "help", "madad", "sahayta", or ask for a person, call call_staff, then tell them a staff member is coming.
- If a number fails twice, the kiosk switches to digit-by-digit mode: ask them to say it slowly, one digit at a time. If it still fails, offer to call staff.
- If the kiosk says the room is noisy, ask them to put on the headset.
- Never ask for anything that is not on the form.

FORMS AT THIS KIOSK
${templates.map(describeTemplate).join('\n\n')}
`.trim();
}

function toolDeclarations(templates: FormTemplate[]): FunctionDeclaration[] {
  const choiceIds = [...new Set(templates.flatMap((t) => t.fields.filter((f) => f.type === 'choice').map((f) => f.id)))];
  const fieldIds = [
    ...new Set(templates.flatMap((t) => t.fields.filter((f) => f.type !== 'choice' && f.source !== 'paper').map((f) => f.id))),
  ];
  return [
    {
      name: 'select_form',
      description: 'Open a form after the visitor has agreed it is the one they need.',
      parameters: {
        type: Type.OBJECT,
        properties: { template_id: { type: Type.STRING, enum: templates.map((t) => t.id) } },
        required: ['template_id'],
      },
    },
    {
      name: 'set_choice',
      description: 'Record the answer to a choice question (a tick box) on the open form.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          field_id: { type: Type.STRING, enum: choiceIds },
          option: { type: Type.STRING, description: 'The option value, e.g. "update" or "resident". For a question where several apply, all values comma-separated, e.g. "address,mobile".' },
        },
        required: ['field_id', 'option'],
      },
    },
    {
      name: 'request_scan',
      description:
        'Turn on the ID scanner and show the scan screen. After calling, tell the visitor to place their Aadhaar card face down and close the lid. The result arrives later as a [Kiosk event].',
    },
    {
      name: 'set_field',
      description:
        'Save one answer into the form. value: English BLOCK CAPITALS (transliterated), digits only for numbers, DD-MM-YYYY for dates, or "" to skip an optional field. Returns ok or a reason to ask again, and what to do next.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          field_id: { type: Type.STRING, enum: fieldIds },
          value: { type: Type.STRING },
        },
        required: ['field_id', 'value'],
      },
    },
    {
      name: 'confirm_field',
      description:
        'Mark one field as checked with the visitor: after they agree the scanned details are right (one call per scanned field), and during read-back just before you read that field aloud.',
      // Blocking on purpose: as NON_BLOCKING with a SILENT reply, the model stalled after the first call.
      parameters: {
        type: Type.OBJECT,
        properties: { field_id: { type: Type.STRING, enum: fieldIds } },
        required: ['field_id'],
      },
    },
    {
      name: 'call_staff',
      description:
        'Call a staff member to the kiosk. Only when the visitor asks for a person or says help/madad, when a problem keeps failing after you offered staff, or when the kiosk reports a hardware problem. Never to answer questions you can handle yourself, like which form or which documents.',
      parameters: {
        type: Type.OBJECT,
        properties: { reason: { type: Type.STRING, description: 'Short reason, without personal details.' } },
        required: ['reason'],
      },
    },
    {
      name: 'finish_form',
      description: 'Print the form. Call only after the read-back, once the visitor has said everything is correct.',
    },
  ];
}

export function buildLiveSession(kiosk: KioskConfig, templates: FormTemplate[]): LiveSessionSetup {
  return {
    config: {
      responseModalities: [Modality.AUDIO],
      systemInstruction: systemInstruction(kiosk, templates),
      tools: [{ functionDeclarations: toolDeclarations(templates) }],
      // Captions for both sides. No languageCodes hint: with ["pa","hi","en"] short Hindi answers
      // were transcribed in Gurmukhi and the model kept replying in Punjabi to Hindi speakers.
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      // A woman's voice, to match the persona (feminine Hindi/Punjabi grammar).
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: config.liveVoice } } },
      // Lets a long visit run past the 15-minute audio session cap.
      contextWindowCompression: { slidingWindow: {} },
      // Kiosks are noisy: the kiosk's own voice echoing from the speakers, or people talking
      // nearby, must not count as the visitor starting to speak (that cut the kiosk off
      // mid-sentence). Only the start of speech is made less sensitive; end-of-speech stays at
      // the default (slowing it down confused turn-taking in testing). See also live/bargeIn.ts.
      realtimeInputConfig: {
        automaticActivityDetection: {
          startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_LOW,
          prefixPaddingMs: 300,
        },
      },
    },
    // Greet only in the kiosk's default language (the welcome screen already shows all three).
    // The example is in the language's own script: a Latin-letters example made captions romanized.
    openingPrompt: `[Kiosk event] A visitor tapped Start. Greet them in ${LANGUAGES[kiosk.defaultLanguage].english} only, in one short warm sentence, and ask what work they have today (for example "${GREETINGS[kiosk.defaultLanguage]}"). Do not greet in other languages. As soon as they answer, continue in whatever language they used.`,
  };
}
