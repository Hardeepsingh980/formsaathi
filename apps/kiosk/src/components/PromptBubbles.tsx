import { languageInfo } from '../languages.ts';
import { captionText, type CaptionState, type CaptionTurn } from '../live/captions.ts';
import { WordReveal } from './Motion.tsx';

/** The latest exchange: what the kiosk said and what the visitor said, newest last. */
export function PromptBubbles({ captions, max = 2, compact = false }: { captions: CaptionState; max?: number; compact?: boolean }) {
  const turns = captions.turns.filter((t) => captionText(t) !== '').slice(-max);
  if (turns.length === 0) return null;
  return (
    <div className={compact ? 'prompts prompts--compact' : 'prompts'} aria-live="polite">
      {turns.map((turn) => (
        <Bubble key={turn.id} turn={turn} />
      ))}
    </div>
  );
}

function Bubble({ turn }: { turn: CaptionTurn }) {
  const isUser = turn.role === 'user';
  const text = captionText(turn);
  const lang = isUser ? languageInfo(turn.lang) : undefined;
  const label = isUser ? `You said${lang ? ` · ${lang.english}` : ''}` : 'Kiosk';
  const size = text.length > 160 ? ' bubble--long' : text.length > 90 ? ' bubble--medium' : '';
  return (
    <div className={`bubble ${isUser ? 'bubble--user' : 'bubble--kiosk'}${size}`}>
      <span className="bubble__label">{label}</span>
      <span className="bubble__text">
        <WordReveal text={text} />
        {turn.open && <span className="caret" aria-hidden="true" />}
      </span>
    </div>
  );
}
