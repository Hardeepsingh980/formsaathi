import type { LanguageCode } from '../languages.ts';
import { fontFor, t } from '../strings.ts';
import { useRealHardware } from '../visit/useVisit.ts';

/** Real flatbed scanner: the visitor places the card, closes the lid and taps "Scan now". */
export function RealScanPrompt({ lang }: { lang: LanguageCode }) {
  const real = useRealHardware();
  if (!real.scanRequest && !real.scanning) return null;
  const font = { fontFamily: fontFor(lang) };

  return (
    <div className="scan-prompt" role="dialog" aria-label="Scanner">
      {real.scanning ? (
        <p className="scan-prompt__text scan-prompt__text--busy" style={font} role="status">
          <span className="scan-prompt__spinner" aria-hidden="true" />
          {t('scanningNow', lang)}
        </p>
      ) : (
        <>
          <p className="scan-prompt__text" style={font}>
            {t('placeCard', lang)}
          </p>
          <button type="button" className="btn btn--primary scan-prompt__go" style={font} onClick={() => real.scanRequest?.go()}>
            {t('scanNow', lang)}
          </button>
        </>
      )}
    </div>
  );
}
