// Small animated pieces that make the kiosk feel alive. All of them stop under
// prefers-reduced-motion (see the global rule in kiosk.css).

import type { CSSProperties, ReactNode } from 'react';

/** Soft drifting colour behind every screen. */
export function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <span className="aurora__blob aurora__blob--a" />
      <span className="aurora__blob aurora__blob--b" />
      <span className="aurora__blob aurora__blob--c" />
    </div>
  );
}

/**
 * The voice orb: grows with the visitor's voice while listening, swirls while the kiosk speaks,
 * breathes while connecting.
 */
export function VoiceOrb({ mode, level, children }: { mode: 'listening' | 'speaking' | 'waiting' | 'off'; level: number; children: ReactNode }) {
  const scale = mode === 'listening' ? 1 + Math.min(1, level) * 0.32 : 1;
  return (
    <div className={`orb orb--${mode}`} style={{ '--orb-scale': scale } as CSSProperties}>
      <span className="orb__ring" />
      <span className="orb__ring orb__ring--2" />
      <span className="orb__core">{children}</span>
    </div>
  );
}

/** Text that reveals word by word as the transcript streams in. Old words stay put. */
export function WordReveal({ text }: { text: string }) {
  const words = text.split(/(\s+)/);
  return (
    <>
      {words.map((w, i) =>
        /^\s+$/.test(w) ? (
          w
        ) : (
          <span key={i} className="word">
            {w}
          </span>
        ),
      )}
    </>
  );
}

const CONFETTI_COLORS = ['#2F5BFF', '#16A34A', '#FF9F43', '#7C3AED', '#E11D48', '#06B6D4'];

/** A one-off burst of paper confetti (pure CSS, ~60 pieces). */
export function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 60 }, (_, i) => {
        const left = (i * 37) % 100;
        const delay = (i % 12) * 0.07;
        const drift = ((i * 53) % 200) - 100;
        const spin = 360 + ((i * 97) % 720);
        const size = 10 + ((i * 7) % 12);
        return (
          <i
            key={i}
            style={
              {
                left: `${left}%`,
                width: size,
                height: size * 0.45,
                background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
                animationDelay: `${delay}s`,
                '--drift': `${drift}px`,
                '--spin': `${spin}deg`,
              } as CSSProperties
            }
          />
        );
      })}
    </div>
  );
}

/** Expanding rings for a moment of success (scan read, form printed). */
export function SuccessBurst() {
  return (
    <div className="burst" aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  );
}
