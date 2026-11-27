import type { LanguageInfo } from '../languages.ts';
import { LogoWave, PersonIcon } from './icons.tsx';

interface HeaderProps {
  title: string;
  subtitle: string;
  language?: LanguageInfo;
  onCallStaff: () => void;
}

export function Header({ title, subtitle, language, onCallStaff }: HeaderProps) {
  return (
    <header className="header">
      <div className="header__brand">
        <div className="header__logo">
          <LogoWave />
        </div>
        <div className="header__text">
          <span className="header__title">{title}</span>
          <span className="header__subtitle">{subtitle}</span>
        </div>
      </div>
      <div className="header__actions">
        {language && (
          <span className="lang-pill" style={{ fontFamily: language.font }} aria-label={`Language: ${language.english}`}>
            {language.native}
          </span>
        )}
        <button type="button" className="call-staff" onClick={onCallStaff}>
          <PersonIcon />
          Call staff
        </button>
      </div>
    </header>
  );
}
