import { useId, useState, type CSSProperties } from 'react';
import type { ThemeLook } from '../../../shared/contracts/themeBuilds.ts';
import type { z } from 'zod';
import { FONT_PRESETS } from '../../../shared/themePackage/presets.ts';
import { makeSoundPack, muteCues } from '../../../shared/themePackage/sound.ts';
import { getDisplay } from '../../lib/display.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { sounds, syncSoundSwitches } from '../../themes/index.tsx';
import { Button } from '../../ui/Button.tsx';
import { OutlineLayers } from '../../ui/OutlineFrame.tsx';

export function LookPreview({ look, hasPictures = false }: { look: z.infer<typeof ThemeLook>; hasPictures?: boolean }) {
  const { t } = useI18n();
  const id = useId();
  const [audioOff, setAudioOff] = useState(false);
  const { sample, letters, frame } = look;
  const vars = {
    '--cc-surface': sample?.surface ?? 'var(--cc-bg)',
    '--cc-text': sample?.text ?? 'inherit',
    '--cc-border': sample?.border ?? 'currentColor',
    '--cc-border-strong': sample?.border ?? 'currentColor',
    '--cc-accent': sample?.button,
    '--cc-accent-soft': sample?.bar,
    '--cc-accent-text': sample?.buttonText,
  } as CSSProperties;
  return <div className="cc-stack" data-testid="theme-look-preview">
    <p id={id}>{t(hasPictures ? 'themeDesign.sample' : 'themeDesign.sampleBeforePictures')}</p>
    <div role="group" aria-labelledby={id} data-look={look.scheme} className="cc-stack"
      style={{ ...vars, maxInlineSize: '24rem', padding: '0.85rem', borderRadius: 'var(--cc-radius)',
        colorScheme: look.scheme, background: sample?.bg ?? 'var(--cc-bg)', color: 'var(--cc-text)',
        fontFamily: FONT_PRESETS[letters.body], fontWeight: letters.weightBody, letterSpacing: `${letters.trackingBody ?? 0}em` }}>
      <div style={{ background: 'var(--cc-accent-soft)', padding: '0.55em', borderRadius: '0.4em',
        fontFamily: FONT_PRESETS[letters.display], fontWeight: letters.weightHeading }}>{t('themeDesign.sampleClass')}</div>
      <div data-cc-framed={frame ? '' : undefined} className="cc-stack" style={{ position: 'relative', padding: '1em',
        background: frame ? undefined : 'var(--cc-surface)' }}>
        {frame ? <OutlineLayers outline={frame} trim /> : null}
        <div className="cc-row"><strong>{t('themeDesign.sampleChild')}</strong><span>{t('themeDesign.samplePoints')}</span></div>
        <div><span style={{ display: 'inline-block', borderRadius: '0.4em', padding: '0.55em',
          background: 'var(--cc-accent)', color: 'var(--cc-accent-text)' }}>{t('themeDesign.sampleButton')}</span></div>
      </div>
    </div>
    {look.sounds ? <div className="cc-row">{(['lessonStart', 'lessonEnd', 'timeUp'] as const).map((event) =>
      <Button key={event} onPress={() => {
        if (!look.sounds) return;
        const { overrides, ...sound } = look.sounds;
        syncSoundSwitches(getDisplay());
        setAudioOff(!sounds.play(muteCues(makeSoundPack(sound, overrides), sound.muted)[event]));
      }}>{t(`sound.${event}`)}</Button>)}</div> : null}
    {audioOff ? <p role="status">{t('themeDesign.soundOff')}</p> : null}
  </div>;
}
