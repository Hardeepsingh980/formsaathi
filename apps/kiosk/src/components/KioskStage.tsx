import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Aurora } from './Motion.tsx';

const WIDTH = 1080;
const HEIGHT = 1920;

/**
 * The screens are designed at 1080×1920 (portrait kiosk). On the real kiosk this is 1:1;
 * on a laptop the whole stage scales down to fit the window.
 */
export function KioskStage({ children }: { children: ReactNode }) {
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  return (
    <div className="stage-viewport">
      <div style={{ width: WIDTH * scale, height: HEIGHT * scale, position: 'relative' }}>
        <div className="stage" style={{ transform: `scale(${scale})` }}>
          <Aurora />
          {children}
        </div>
      </div>
    </div>
  );
}
