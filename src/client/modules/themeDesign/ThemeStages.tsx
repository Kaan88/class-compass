import { useEffect, useRef } from 'react';
import { picturesAvailable, type BuildPicturesLeft } from '../../../shared/contracts/themeBuilds.ts';
import '../../../shared/i18n/areas/assistantChat.ts';
import { useI18n } from '../../lib/i18n.tsx';
import type { MessageKey } from '../../../shared/i18n/index.ts';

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

export function ThemeMascot({ image, state, ready, total }: { image?: string | null; state: 'empty' | 'working' | 'ready' | 'failed' | 'base' | 'none'; ready: number; total: number }) {
  const { t } = useI18n();
  const status = state === 'base' ? t('themeDesign.usingBaseMascot')
    : state === 'none' ? t('themeDesign.noRestingMascot') : t(`assistantChat.flow.mascot.${state}`);
  return <>
    <p role="status">{status} {t('assistantChat.flow.progress', { ready, total })}</p>
    {image ? <img src={image} alt={t('themes.build.picture.mascot.idle')} decoding="async"
      style={{ display: 'block', width: 'min(100%, 12rem)', height: 'auto' }} /> : null}
  </>;
}

export function pictureLabel(t: ReturnType<typeof useI18n>['t'], id: string) {
  return t(`themes.build.picture.${id.replace(/\.\d+$/u, '')}` as MessageKey, { number: Number(/\d+$/u.exec(id)?.[0] ?? 0) + 1 });
}

type AdjustableLimit = 'build' | 'todayLimit' | 'monthLimit';
const canRaise = (reason: string): reason is AdjustableLimit => reason === 'build' || reason === 'todayLimit' || reason === 'monthLimit';

export function PictureBlock({ reason, teacher = false }: { reason: string; teacher?: boolean }) {
  const { t } = useI18n();
  return !teacher && canRaise(reason)
    ? <>{t(`themeDesign.adminBlocked.${reason}`)} <a href="/admin/ai-tools">{t('themes.build.readiness.link')}</a></>
    : t(`themeDesign.blocked.${reason}` as MessageKey);
}

export function PictureAllowance({ left }: { left: BuildPicturesLeft }) {
  const { t } = useI18n();
  const count = picturesAvailable(left);
  return <div>
    <p>{t(count === left.teacherMonth ? 'themeDesign.leftOwn' : count === 1 ? 'themeDesign.leftOne' : 'themeDesign.left', { count })}</p>
    {left.teacherMonth === undefined ? <details className="cc-disclosure">
      <summary>{t('themeDesign.limitDetails')}</summary>
      <p>{t('themes.build.left', { today: left.today, month: left.month, build: left.build })}</p>
    </details> : null}
  </div>;
}
