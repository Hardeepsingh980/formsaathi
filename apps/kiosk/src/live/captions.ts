// Turns the Live API's separate input/output transcription streams into an ordered
// list of caption turns. The two streams have no ordering guarantee, so a visitor's
// words can arrive after the kiosk has started answering them.

export type Role = 'user' | 'model';

export interface CaptionTurn {
  id: number;
  role: Role;
  /** Finalised text, appended chunk by chunk. */
  text: string;
  /** Low-latency guess for the words still being spoken (user only). */
  interim: string;
  open: boolean;
  interrupted: boolean;
  /** Greeting triggered by the kiosk itself, before the visitor said anything. */
  opening: boolean;
  lang?: string;
}

export interface CaptionState {
  turns: CaptionTurn[];
  nextId: number;
  /** Base language code from the latest visitor transcription, e.g. "pa". */
  detectedLang?: string;
}

export type CaptionAction =
  | { type: 'user-final'; text: string; lang?: string }
  | { type: 'user-interim'; text: string }
  | { type: 'model-text'; text: string }
  | { type: 'model-interrupted' }
  | { type: 'model-turn-complete' }
  | { type: 'reset' };

export const initialCaptions: CaptionState = { turns: [], nextId: 1 };

function lastOpen(turns: CaptionTurn[], role: Role): number {
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i]!.role === role && turns[i]!.open) return i;
  }
  return -1;
}

/** Returns [turns, index of the open user turn], creating it if needed. */
function ensureUserTurn(state: CaptionState): [CaptionTurn[], number, number] {
  const turns = [...state.turns];
  const existing = lastOpen(turns, 'user');
  if (existing >= 0) return [turns, existing, state.nextId];

  const turn: CaptionTurn = {
    id: state.nextId,
    role: 'user',
    text: '',
    interim: '',
    open: true,
    interrupted: false,
    opening: false,
  };
  // If the kiosk is mid-answer and wasn't interrupted, these words came before that answer.
  const model = lastOpen(turns, 'model');
  if (model >= 0 && !turns[model]!.opening) {
    turns.splice(model, 0, turn);
    return [turns, model, state.nextId + 1];
  }
  turns.push(turn);
  return [turns, turns.length - 1, state.nextId + 1];
}

function closeOpen(turns: CaptionTurn[], role: Role, patch: Partial<CaptionTurn> = {}): CaptionTurn[] {
  const i = lastOpen(turns, role);
  if (i < 0) return turns;
  const next = [...turns];
  next[i] = { ...next[i]!, open: false, interim: '', ...patch };
  return next;
}

export function captionsReducer(state: CaptionState, action: CaptionAction): CaptionState {
  switch (action.type) {
    case 'user-final': {
      const [turns, i, nextId] = ensureUserTurn(state);
      const lang = action.lang?.split('-')[0]?.toLowerCase() || undefined;
      const turn = turns[i]!;
      turns[i] = { ...turn, text: turn.text + action.text, interim: '', lang: lang ?? turn.lang };
      return { turns, nextId, detectedLang: lang ?? state.detectedLang };
    }
    case 'user-interim': {
      const [turns, i, nextId] = ensureUserTurn(state);
      turns[i] = { ...turns[i]!, interim: action.text };
      return { ...state, turns, nextId };
    }
    case 'model-text': {
      const turns = [...state.turns];
      const i = lastOpen(turns, 'model');
      if (i >= 0) {
        turns[i] = { ...turns[i]!, text: turns[i]!.text + action.text };
        return { ...state, turns };
      }
      const sawUser = turns.some((t) => t.role === 'user');
      turns.push({
        id: state.nextId,
        role: 'model',
        text: action.text,
        interim: '',
        open: true,
        interrupted: false,
        opening: !sawUser,
      });
      return { ...state, turns, nextId: state.nextId + 1 };
    }
    case 'model-interrupted': {
      // The visitor spoke over the kiosk. Their new words start a fresh turn.
      const turns = closeOpen(closeOpen(state.turns, 'model', { interrupted: true }), 'user');
      return { ...state, turns };
    }
    case 'model-turn-complete': {
      const turns = closeOpen(closeOpen(state.turns, 'model'), 'user');
      return { ...state, turns };
    }
    case 'reset':
      return initialCaptions;
  }
}

/** What to show for a turn: final text plus any in-progress words. */
export function captionText(turn: CaptionTurn): string {
  const final = turn.text.trim();
  const interim = turn.interim.trim();
  if (!interim) return final;
  if (!final) return interim;
  return interim.startsWith(final) ? interim : `${final} ${interim}`;
}
