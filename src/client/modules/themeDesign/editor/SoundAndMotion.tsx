import { useState } from 'react';
import { ILLUSTRATIONS, SOUND_EVENTS, type SoundEvent } from '../../../../shared/themePackage/tokens.ts';
import { makeSoundPack, soundPackProblems } from '../../../../shared/themePackage/sound.ts';
import { ThemePackage } from '../../../../shared/themePackage/schema.ts';
import type { AmbientMove } from '../../../../shared/themePackage/schema.ts';
import { SOUND_WORKING_RANGES } from '../../../../shared/themePackage/limits.ts';
import { getDisplay } from '../../../lib/display.ts';
import { useI18n } from '../../../lib/i18n.tsx';
import { sounds, syncSoundSwitches } from '../../../themes/index.tsx';
import { Button } from '../../../ui/Button.tsx';
import { fieldName, optionName } from './feedback.tsx';
import { LookField, LookRange, Pin, type FieldProps } from './LookFields.tsx';

export function SoundControls(props: FieldProps) {
  const { t } = useI18n();
  const [notice, setNotice] = useState('');
  const { look, set, defaults } = props;
  const pack = look.sounds;
  const [custom, setCustom] = useState(pack);
  const sample = (['soundTest', 'lessonStart', 'lessonEnd'] as const).find((event) => !pack?.muted?.includes(event));
  const mute = (event: SoundEvent, off: boolean) => {
    if (!pack) return;
    const muted = [...new Set(pack.muted ?? [])].filter((old) => old !== event);
    if (off) muted.push(event);
    set('sounds.muted', muted.length ? muted : undefined);
  };
  const play = (event: SoundEvent) => {
    const parsed = ThemePackage.shape.sounds.safeParse(pack);
    if (!parsed.success || !parsed.data) return;
    const { overrides, ...params } = parsed.data;
    const cues = makeSoundPack(params, overrides);
    if (soundPackProblems(cues).length) { setNotice(t('lookEditor.soundInvalid')); return; }
    syncSoundSwitches(getDisplay());
    setNotice(sounds.play(cues[event]) ? t('lookEditor.soundPlaying') : t('themeDesign.soundOff'));
  };
  return <>
    <label className="cc-look-check"><input type="checkbox" checked={!pack} onChange={() => {
      if (pack) setCustom(pack);
      set('sounds', pack ? null : custom ?? defaults.sounds);
    }} />{t('lookEditor.noSounds')}</label>
    <Pin path="sounds" {...props} />
    {pack ? <>
      <div className="cc-look-fields">
        <LookField path="sounds.style" {...props} />
        <LookField path="sounds.scale" {...props} />
        <LookRange path="sounds.root" step={1} range={SOUND_WORKING_RANGES.root} words={['lookEditor.range.low', 'lookEditor.range.middle', 'lookEditor.range.high']} {...props} />
        <LookRange path="sounds.tempo" step={0.01} range={SOUND_WORKING_RANGES.tempo} words={['lookEditor.range.slow', 'lookEditor.range.middle', 'lookEditor.range.fast']} {...props} />
        <LookRange path="sounds.gain" step={0.001} range={SOUND_WORKING_RANGES.gain} words={['lookEditor.range.quiet', 'lookEditor.range.middle', 'lookEditor.range.loud']} {...props} />
      </div>
      <div><Button isDisabled={!sample} onPress={() => { if (sample) play(sample); }}>{t('lookEditor.listenSample')}</Button></div>
      <p role="status">{notice}</p>
      <ul className="cc-look-sounds">{SOUND_EVENTS.map((event) => <li className="cc-row" key={event}>
        <label className="cc-look-check"><input type="checkbox" checked={!pack.muted?.includes(event)}
          onChange={(e) => mute(event, !e.currentTarget.checked)} />{t(`sound.${event}`)}</label>
        <Button isDisabled={pack.muted?.includes(event)} aria-label={t('lookEditor.listenTo', { event: t(`sound.${event}`) })}
          onPress={() => play(event)}>{t('lookEditor.listen')}</Button>
      </li>)}</ul>
      <Pin path="sounds.muted" {...props} />
      <details className="cc-disclosure"><summary>{t('lookEditor.all')}</summary>
        <div className="cc-look-fields">
          {['root', 'tempo', 'gain', 'wave'].map((key) => <LookField key={key} path={'sounds.' + key} {...props} />)}
          {SOUND_EVENTS.map((event) => <details key={event} className="cc-disclosure"><summary>{t(`sound.${event}`)}</summary>
            <LookField path={'sounds.overrides.' + event} {...props} />
          </details>)}
        </div>
      </details>
    </> : null}
  </>;
}

const ambient = ThemePackage.shape.ambient.unwrap().shape;
const moves = ambient.moves.unwrap().element.options;
export function MoveControls({ sprites, play, toggleFloats, floats, copyMove, ...props }: FieldProps & {
  sprites?: readonly (string | undefined)[] | undefined; play: () => void; toggleFloats: () => void; floats: boolean;
  copyMove?: { get: (index: number) => AmbientMove | undefined; set: (index: number, move: AmbientMove | '') => void } | undefined;
}) {
  const { t } = useI18n();
  return <>
    <div className="cc-look-fields">
      <LookField path="ambient.density" {...props} />
      <LookField path="level" {...props} />
      {sprites?.map((url, index) => {
        return <div key={index} className="cc-look-sprite">
          {url ? <img src={url} alt="" /> : null}
          <label>{t('lookEditor.floatNumber', { number: index + 1 })}
            <select value={(copyMove ? copyMove.get(index) : props.look.ambient?.moves?.[index]) ?? ''} onChange={(e) => {
              const chosen = e.currentTarget.value as AmbientMove | '';
              if (copyMove) { copyMove.set(index, chosen); return; }
              const current = [...(props.look.ambient?.moves ?? [])];
              if (chosen) {
                while (current.length <= index) current.push('automatic');
                current[index] = chosen;
              } else if (index === current.length - 1) current.pop();
              else if (index < current.length) current[index] = props.look.ambient?.behaviour ?? 'automatic';
              props.set('ambient.moves', current.length ? current : undefined);
            }}>
              <option value="">{t('lookEditor.useDefault')}</option>
              {moves.map((move) => <option key={move} value={move}>{optionName(t, move)}</option>)}
            </select>
          </label>
        </div>;
      })}
      <Pin path="ambient.moves" {...props} />
      <LookField path="motion.celebrate.preset" {...props} />
    </div>
    <div className="cc-row">
      <Button onPress={toggleFloats} aria-pressed={floats}>{t('lookEditor.playFloats')}</Button>
      <Button onPress={play}>{t('themes.preview.playCelebration')}</Button>
    </div>
    <details className="cc-disclosure"><summary>{t('lookEditor.all')}</summary>
      <div className="cc-look-fields">
        {['ambient.behaviour', 'patternOpacity', 'celebration.style', 'motion.celebrate.durationMs',
          'motion.celebrate.easing', 'motion.threshold'].map((path) => <LookField key={path} path={path} {...props} />)}
      </div>
    </details>
  </>;
}

export function BoxControls(props: FieldProps) {
  const { t } = useI18n();
  const outline = props.look.outline ?? props.defaults.outline;
  return <>
    <div className="cc-look-fields">
      <LookField path="outline.edge" {...props} />
      <LookRange path="outline.radius" step={0.5} words={['lookEditor.range.square', 'lookEditor.range.soft', 'lookEditor.range.round']} {...props} />
      <LookRange path="outline.border.weight" step={0.1} words={['lookEditor.range.thin', 'lookEditor.range.middle', 'lookEditor.range.thick']} {...props} />
      <LookField path="outline.shadow" {...props} />
      {outline?.trim && props.look.outline?.trim ? <LookField path="outline.trim.preset" {...props} /> :
        <label className="cc-look-check"><input type="checkbox" checked={false} onChange={() => props.set('outline.trim', {
          preset: 'solid', token: 'accent', token2: 'deco-1', weight: 2, opacity: 0.45, offset: 5,
        })} />{fieldName(t, 'outline.trim')}</label>}
      <label className="cc-look-check"><input type="checkbox" checked={Boolean(outline?.cornerAccent)} onChange={(e) =>
        props.set('outline.cornerAccent', e.currentTarget.checked ? { boxes: ['routine'], dialogs: [], side: 'right', size: 32, dx: 0, dy: 0 } : null)} />
        {fieldName(t, 'outline.cornerAccent')}</label>
      <Pin path="outline.cornerAccent" {...props} />
    </div>
    <details className="cc-disclosure"><summary>{t('lookEditor.all')}</summary>
      <div className="cc-look-fields">
        {['outline', 'shape', 'icons', 'stickerRim', 'sets', ...ILLUSTRATIONS.map((name) => 'illustrationMascots.' + name)].map((path) =>
          <LookField key={path} path={path} {...props} />)}
      </div>
    </details>
  </>;
}
