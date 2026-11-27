// Dev only: /?preview=service|scan|details|digits|confirm|print renders a screen with sample
// data, so the UI can be checked without a microphone or a Gemini session.

import { initialFormState, phaseOf, type FieldValue, type FormState } from './form/engine.ts';
import type { FormTemplate } from './form/types.ts';
import { captionsReducer, initialCaptions, type CaptionAction } from './live/captions.ts';
import type { VisitSnapshot } from './visit/controller.ts';

const v = (value: string, source: FieldValue['source'] = 'voice', confirmed = false, previous?: string): FieldValue => ({
  value,
  source,
  confirmed,
  previous,
});

function captions(actions: CaptionAction[]) {
  return actions.reduce(captionsReducer, initialCaptions);
}

export function previewSnapshot(name: string, templates: FormTemplate[]): VisitSnapshot | null {
  const template = templates[0];
  if (!template) return null;
  let form: FormState = { ...initialFormState(templates), template };
  const choices = { residency: v('resident', 'voice', true), request_type: v('update', 'voice', true) };
  const scanned = {
    aadhaar_number: v('499118665246', 'scan', true),
    full_name: v('KAMLA DEVI', 'scan', true),
    dob: v('12-03-1959', 'scan', true),
  };
  const address = {
    care_of: v('RAM PRASAD'),
    house_no: v('42'),
    street: v('GALI NO. 3'),
    landmark: v('NEAR GURUDWARA SAHIB'),
    area_locality: v('MODEL TOWN'),
    village_town_city: v('LUDHIANA'),
  };
  const pin = { pin_code: v('141002'), post_office: v('MODEL TOWN', 'auto'), district: v('LUDHIANA', 'auto'), state: v('PUNJAB', 'auto') };
  let cap = initialCaptions;

  switch (name) {
    case 'service':
      form = { ...form, values: { request_type: choices.request_type } };
      cap = captions([
        { type: 'model-text', text: 'आपको कौन सा काम करना है?' },
        { type: 'model-turn-complete' },
        { type: 'user-final', text: 'आधार में पता बदलवाना है', lang: 'hi' },
      ]);
      break;
    case 'scan':
      form = { ...form, values: { ...choices, ...scanned }, scan: { status: 'result', attempts: 0, found: Object.keys(scanned) } };
      form.values.full_name = v('KAMLA DEVI', 'scan', false);
      cap = captions([{ type: 'model-text', text: 'अपना आधार कार्ड स्कैनर पर उल्टा रखिए और ढक्कन बंद कीजिए।' }, { type: 'model-turn-complete' }]);
      break;
    case 'details':
    case 'digits': {
      const partial = { care_of: address.care_of, house_no: address.house_no, street: address.street };
      form = {
        ...form,
        values: { ...choices, ...scanned, ...partial, ...(name === 'digits' ? { landmark: address.landmark, area_locality: address.area_locality, village_town_city: address.village_town_city } : {}) },
        scan: { status: 'accepted', attempts: 0, found: Object.keys(scanned) },
        digitMode: name === 'digits' ? 'pin_code' : null,
      };
      cap = captions(
        name === 'digits'
          ? [
              { type: 'model-text', text: 'पिन कोड एक-एक अंक धीरे बोलिए।' },
              { type: 'model-turn-complete' },
              { type: 'user-final', text: 'एक चार एक शून्य', lang: 'hi' },
            ]
          : [
              { type: 'model-text', text: 'घर के पास कोई जानी-पहचानी जगह है?' },
              { type: 'model-turn-complete' },
              { type: 'user-interim', text: 'गुरुद्वारा साहिब के पास' },
            ],
      );
      break;
    }
    case 'confirm':
      form = {
        ...form,
        values: {
          ...choices,
          ...scanned,
          ...Object.fromEntries(Object.entries({ ...address, ...pin }).map(([k, x]) => [k, { ...x, confirmed: true }])),
          house_no: v('42', 'voice', true, '24'),
          state: v('PUNJAB', 'auto', false),
          pin_code: v('141002', 'voice', false),
        },
        scan: { status: 'accepted', attempts: 0, found: Object.keys(scanned) },
        readingSection: 'address',
      };
      break;
    case 'print':
      form = {
        ...form,
        values: { ...choices, ...scanned, ...address, ...pin },
        scan: { status: 'accepted', attempts: 0, found: Object.keys(scanned) },
        finished: true,
      };
      break;
    default:
      return null;
  }

  return {
    status: 'live',
    error: null,
    speaking: name === 'confirm',
    micLevel: 0.4,
    noise: name === 'digits' ? 0.3 : 0.02,
    captions: { ...cap, detectedLang: 'hi' },
    form,
    phase: phaseOf(form),
    printer: name === 'print' ? 'done' : 'idle',
    printerProblem: null,
    staffCalled: false,
    countdown: name === 'print' ? 7 : null,
  };
}
