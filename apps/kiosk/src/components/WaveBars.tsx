const WEIGHTS = [0.55, 0.9, 0.7, 1, 0.6, 0.8];
const DELAYS = ['-0.1s', '-0.4s', '-0.7s', '-0.2s', '-0.9s', '-0.5s'];

interface WaveBarsProps {
  /** 'level' follows the mic; 'animate' runs the design's idle/speaking wave. */
  mode: 'level' | 'animate' | 'still';
  level?: number;
  color?: string;
  count?: number;
}

export function WaveBars({ mode, level = 0, color = '#2F5BFF', count = 6 }: WaveBarsProps) {
  return (
    <div className="wave" aria-hidden="true">
      {WEIGHTS.slice(0, count).map((weight, i) => (
        <span
          key={i}
          className={mode === 'animate' ? 'wave__bar wave__bar--animate' : 'wave__bar'}
          style={{
            background: color,
            animationDelay: DELAYS[i],
            transform: mode === 'level' ? `scaleY(${0.18 + Math.min(1, level) * weight * 0.82})` : mode === 'still' ? 'scaleY(0.3)' : undefined,
          }}
        />
      ))}
    </div>
  );
}
