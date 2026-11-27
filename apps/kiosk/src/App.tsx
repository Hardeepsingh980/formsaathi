import { useCallback, useEffect, useState } from 'react';
import { fallbackKioskConfig, fetchKioskConfig, fetchTemplates, type KioskConfig } from './api.ts';
import { DevPanel } from './components/DevPanel.tsx';
import { KioskStage } from './components/KioskStage.tsx';
import { RealScanPrompt } from './components/RealScanPrompt.tsx';
import { PdfPreviewModal, SimScannerModal } from './components/SimModals.tsx';
import type { FormTemplate } from './form/types.ts';
import { previewSnapshot } from './preview.ts';
import { LANGUAGES, type LanguageCode } from './languages.ts';
import { fontFor, t } from './strings.ts';
import { VisitScreen } from './screens/VisitScreen.tsx';
import { TOUR, Welcome } from './screens/Welcome.tsx';
import { visit } from './visit/controller.ts';
import { useVisit } from './visit/useVisit.ts';

// ?preview=service|scan|details|digits|confirm|print shows a screen with sample data (no mic, no key).
const previewName = new URLSearchParams(location.search).get('preview');
// ?hardware=real|sim overrides the admin setting for this screen only, so a kiosk PC with a
// scanner and printer can share a server with demo screens that simulate them.
const hardwareParam = new URLSearchParams(location.search).get('hardware');
const hardwareOverride = hardwareParam === 'real' || hardwareParam === 'sim' ? hardwareParam : null;

export function App() {
  const [kiosk, setKiosk] = useState<KioskConfig>(fallbackKioskConfig);
  const [templates, setTemplates] = useState<FormTemplate[]>([]);
  const snap = useVisit();

  useEffect(() => {
    Promise.all([fetchKioskConfig(), fetchTemplates()])
      .then(([config, list]) => {
        setKiosk(config);
        setTemplates(list);
        visit.configure(list, hardwareOverride ?? config.hardwareMode);
      })
      .catch((err: unknown) => console.warn('[kiosk] could not load config/templates:', err));
  }, []);

  const onPdfOpen = useCallback((open: boolean) => visit.setHold(open), []);

  const preview = previewName ? previewSnapshot(previewName, templates) : null;
  const shown = preview ?? snap;
  const detected = shown.captions.detectedLang as LanguageCode | undefined;
  const lang: LanguageCode = detected && detected in LANGUAGES ? detected : kiosk.defaultLanguage;
  const hardwareMode = hardwareOverride ?? kiosk.hardwareMode;

  return (
    <KioskStage>
      {shown.status === 'idle' ? (
        <Welcome kiosk={kiosk} onStart={() => visit.start()} onCallStaff={() => visit.callStaff('button')} />
      ) : (
        <VisitScreen snap={shown} kiosk={kiosk} />
      )}
      {shown.staffCalled && (
        <div className="toast" role="status">
          <span className="toast__bell" aria-hidden="true">
            🔔
          </span>
          <span style={{ fontFamily: fontFor(lang) }}>{t('staffComing', lang)}</span>
          <span className="toast__sub">Staff has been asked to come and help you.</span>
        </div>
      )}
      {hardwareMode === 'real' && <RealScanPrompt lang={lang} />}
      {hardwareMode === 'sim' && (
        <>
          <SimScannerModal />
          <PdfPreviewModal onOpenChange={onPdfOpen} />
          <DevPanel />
        </>
      )}
      {preview && <TourBar current={previewName ?? ''} />}
    </KioskStage>
  );
}

/** Shown over the sample-data screens: step between them or go back to the real kiosk. */
function TourBar({ current }: { current: string }) {
  return (
    <nav className="tour-bar" aria-label="Sample screens">
      <span className="tour-bar__label">Sample data</span>
      {TOUR.map((s) => (
        <a key={s.id} href={`?preview=${s.id}`} className={s.id === current ? 'tour-bar__link is-current' : 'tour-bar__link'}>
          {s.label}
        </a>
      ))}
      <a href="./" className="tour-bar__link tour-bar__exit">
        Exit
      </a>
    </nav>
  );
}
