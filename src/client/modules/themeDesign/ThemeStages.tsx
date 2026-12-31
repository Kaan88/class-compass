import { useEffect, useRef } from 'react';
import type { BuildPicturesLeft } from '../../../shared/contracts/themeBuilds.ts';
import '../../../shared/i18n/areas/assistantChat.ts';
import { useI18n } from '../../lib/i18n.tsx';

export type ThemeStep = 'stepDesign' | 'stepMascot' | 'stepOther' | 'stepSave';

export function ThemeStepHeading({ step, focus = false, teacher = false, level = 3 }: { step: ThemeStep; focus?: boolean; teacher?: boolean; level?: 2 | 3 }) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focus) heading.current?.focus(); }, [focus, step]);
  const Heading = level === 2 ? 'h2' : 'h3';
  return <Heading className="cc-h3" ref={heading} tabIndex={-1}>
    {teacher && step === 'stepSave' ? t('themeDesign.stepSend') : t(`assistantChat.flow.${step}`)}
  </Heading>;
}

export function ThemeMascot({ image, state, ready, total }: { image?: string | null; state: 'empty' | 'working' | 'ready' | 'failed'; ready: number; total: number }) {
  const { t } = useI18n();
  return <>
    <p role="status">{t(`assistantChat.flow.mascot.${state}`)} {t('assistantChat.flow.progress', { ready, total })}</p>
    {image ? <img src={image} alt={t('themes.build.picture.mascot.idle')} decoding="async"
      style={{ display: 'block', width: 'min(100%, 12rem)', height: 'auto' }} /> : null}
  </>;
}

export function PictureAllowance({ left }: { left: BuildPicturesLeft }) {
  const { t } = useI18n();
  return <p>{t('themes.build.left', left)} {left.teacherMonth === undefined ? null : t('themeDesign.teacherLeft', { count: left.teacherMonth })}</p>;
}
