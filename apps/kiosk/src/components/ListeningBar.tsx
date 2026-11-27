import type { ReactNode } from 'react';
import type { VisitStatus } from '../visit/controller.ts';
import { MicIcon, SpeakerIcon } from './icons.tsx';
import { VoiceOrb } from './Motion.tsx';
import { WaveBars } from './WaveBars.tsx';

interface ListeningBarProps {
  status: VisitStatus;
  speaking: boolean;
  micLevel: number;
  hint: string;
  action?: ReactNode;
}

export function ListeningBar({ status, speaking, micLevel, hint, action }: ListeningBarProps) {
  let title = 'Listening…';
  let subtitle = hint;
  let icon = <MicIcon />;
  let wave = <WaveBars mode="level" level={micLevel} />;
  let mode: 'listening' | 'speaking' | 'waiting' | 'off' = 'listening';

  if (status === 'connecting' || status === 'reconnecting') {
    title = status === 'connecting' ? 'Connecting…' : 'Reconnecting…';
    subtitle = status === 'connecting' ? 'Getting the microphone and voice ready' : 'One moment, your details are safe';
    mode = 'waiting';
    wave = <WaveBars mode="still" />;
  } else if (status === 'live' && speaking) {
    title = 'Speaking…';
    subtitle = 'You can talk any time to interrupt';
    icon = <SpeakerIcon />;
    mode = 'speaking';
    wave = <WaveBars mode="animate" />;
  } else if (status === 'ended' || status === 'error') {
    title = 'Not listening';
    subtitle = 'Nothing from this conversation is kept';
    mode = 'off';
    wave = <WaveBars mode="still" color="#CDD5E1" />;
  }

  return (
    <footer className={`bar bar--${mode}`}>
      <VoiceOrb mode={mode} level={micLevel}>
        {icon}
      </VoiceOrb>
      <div className="bar__text">
        <span className="bar__title">{title}</span>
        <span className="bar__subtitle">{subtitle}</span>
      </div>
      {wave}
      {action}
    </footer>
  );
}
