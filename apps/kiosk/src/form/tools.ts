// Maps Live API tool calls onto the form engine. Shared by the kiosk and the Node voice test.
// All tools are blocking (the model waits for the reply), which keeps the conversation in step
// with the form state.

import type { FormEngine, ToolResponse } from './engine.ts';

export interface ToolHooks {
  onStaff: (reason: string) => void;
}

export interface ToolOutcome {
  response: ToolResponse;
}

export async function dispatchTool(engine: FormEngine, name: string, args: Record<string, unknown>, hooks: ToolHooks): Promise<ToolOutcome> {
  const outcome = await run(engine, name, args, hooks);
  // Every reply tells the model which language to speak, first thing and inside each instruction.
  // Without this it drifted into Punjabi (once even Urdu script) during long read-backs with a
  // Hindi speaker. (A separate "visitor speaks X" message can't be used: text input interrupts
  // whatever the kiosk is saying.)
  const language = engine.state.visitorLanguage;
  if (language) outcome.response = withLanguage(outcome.response, language);
  return outcome;
}

function withLanguage(response: ToolResponse, language: string): ToolResponse {
  const say = ` Speak ${language} only.`;
  const out: ToolResponse = { speak_to_visitor_in: language, ...response };
  if (typeof out.instruction === 'string') out.instruction += say;
  if (out.next && typeof out.next === 'object') {
    const next = { ...(out.next as ToolResponse) };
    if (typeof next.instruction === 'string') next.instruction += say;
    out.next = next;
  }
  return out;
}

async function run(engine: FormEngine, name: string, args: Record<string, unknown>, hooks: ToolHooks): Promise<ToolOutcome> {
  const str = (key: string) => (args[key] == null ? '' : String(args[key]));
  switch (name) {
    case 'select_form':
      return { response: engine.selectForm(str('template_id')) };
    case 'set_choice':
      return { response: engine.setChoice(str('field_id'), str('option')) };
    case 'request_scan':
      return { response: engine.requestScan() };
    case 'set_field':
      return { response: await engine.setField(str('field_id'), str('value')) };
    case 'confirm_field':
      return { response: engine.confirmField(str('field_id')) };
    case 'call_staff':
      hooks.onStaff(str('reason'));
      return { response: { ok: true, message: 'Staff has been notified. Tell the visitor someone is coming, and keep helping while they wait.' } };
    case 'finish_form':
      return { response: engine.finishForm() };
    default:
      return { response: { ok: false, problem: `Unknown tool "${name}".` } };
  }
}
