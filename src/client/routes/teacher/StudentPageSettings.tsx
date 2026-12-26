/**
 * Class setup → Student page (S47, D-260 to D-262): the layout (Simple or Full), the tiles on home and
 * their order for each layout, the Simple options and Listen of one class+subject, the class's avatar
 * switches, and what the school sets (read only, with notes, D-233). Every change is saved at once; the
 * row is shared by every teacher of the class+subject. A tile switched off is a feature switched off for
 * the children of that subject, on the server too.
 */
import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Av from '../../../shared/contracts/avatars.ts';
import * as School from '../../../shared/contracts/school.ts';
import * as P from '../../../shared/contracts/studentPageSettings.ts';
import { pickText, type MessageKey } from '../../../shared/i18n/index.ts';
import {
  SIMPLE_MAX_TILES,
  SIMPLE_WAYS,
  TILE_MODULE,
  simpleCapRefuses,
  simpleTilesOn,
  simpleWaysOn,
  wayAllowedBySchool,
  type SimpleWay,
  type StudentLayout,
  type StudentPageSettings,
  type StudentTile,
} from '../../../shared/studentPage.ts';
import { call } from '../../lib/api.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { SENSITIVE } from '../../lib/queryClient.ts';
import { useRun } from '../../lib/useRun.ts';
import { Button, buttonClass } from '../../ui/Button.tsx';
import { Alert, EmptyState } from '../../ui/Feedback.tsx';
import { Select, Toggle } from '../../ui/Fields.tsx';
import { IconDown, IconLock, IconUp } from '../../ui/icons.tsx';
import { OffHint } from '../../ui/OffHint.tsx';
import { themeOf } from '../../themes/registry.ts';
import { simpleLookApplies } from '../../themes/simpleLook.ts';

const panelKey = (contextId: string) => [SENSITIVE, 'teacher', 'student-page', contextId] as const;

/** The child's tile names (the student page's own words). */
export const TILE_LABEL: Record<StudentTile, MessageKey> = {
  newGoal: 'student.tile.newGoal',
  howIsItGoing: 'student.tile.howIsItGoing',
  showMyWork: 'student.tile.showMyWork',
  points: 'student.tile.points',
  achievements: 'student.tile.achievements',
  homework: 'student.tile.homework',
  avatar: 'student.tile.avatar',
};
const MODULE_LABEL = { goals: 'module.goals', classPoints: 'module.classPoints', achievements: 'module.achievements', homework: 'module.homework' } as const satisfies Record<string, MessageKey>;
const WAY_LABEL: Record<SimpleWay, MessageKey> = { camera: 'studentPage.way.camera', voice: 'studentPage.way.voice', text: 'studentPage.way.text', video: 'studentPage.way.video' };

function moveIn(order: readonly StudentTile[], tile: StudentTile, by: -1 | 1, visible: readonly StudentTile[]): StudentTile[] {
  // Moves among the tiles the list shows (Simple's New goal is an option, not a row): swap with the next shown neighbour.
  const at = visible.indexOf(tile);
  const other = visible[at + by];
  if (other === undefined) return [...order];
  const next = [...order];
  const i = next.indexOf(tile);
  const j = next.indexOf(other);
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

function Panel({ contextId, theme }: { contextId: string; theme: string }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const run = useRun();
  const q = useQuery({ queryKey: panelKey(contextId), queryFn: () => call(P.getStudentPageSettings, { contextId }) });
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
  if (!q.data) return <p className="cc-muted">{t('common.loading')}</p>;
  const { settings, view, owned } = q.data;
  const writable = owned.classWritable;
  const simple = settings.layout === 'simple';
  const set = settings[settings.layout];
  const availability = {
    modules: { goals: owned.modules.goals === 'on', classPoints: owned.modules.classPoints === 'on', achievements: owned.modules.achievements === 'on', homework: owned.modules.homework === 'on' },
    media: { photos: owned.media.photos, audio: owned.media.audio, video: owned.media.video },
  };
  const save = async (next: StudentPageSettings) => {
    // Simple shows six tiles at most, counting My goals: a change that brings a tile in over that is
    // refused here as on the server (a way switched on can bring Show my work in too).
    if (simpleCapRefuses(settings, next, availability)) {
      setLimit(t('error.TOO_MANY_TILES'));
      return;
    }
    setLimit('');
    setBusy(true);
    const r = await run(() => call(P.setStudentPageSettings, { contextId, settings: next }), { success: t('save.saved') });
    setBusy(false);
    if (r) qc.setQueryData(panelKey(contextId), r);
  };
  const withTiles = (patch: Partial<StudentPageSettings['simple']>) => ({ ...settings, [settings.layout]: { ...set, ...patch } });
  // Simple: New goal is the option "Children can add a goal", not a row.
  const rows = set.order.filter((k) => !(simple && k === 'newGoal'));
  const onCount = simple ? 1 + simpleTilesOn(settings, availability).length : null;
  const toggleTile = (tile: StudentTile, on: boolean) => void save(withTiles({ on: { ...set.on, [tile]: on } }));
  // Simple: Show my work is not given to children while no way to show work is on (S47 review).
  const noWays = simple && simpleWaysOn(settings, availability).length === 0;
  const setAvatar = (patch: { locked?: boolean; uploads?: boolean }) =>
    void run(() => call(Av.setAvatarSettings, { classId: owned.classId, ...patch }), { success: t('save.saved'), invalidate: [panelKey(contextId)] });
  const disabled = !writable || busy;
  const layoutName = (l: StudentLayout) => t(l === 'simple' ? 'studentPage.layout.simple' : 'studentPage.layout.full');
  return (
    <div className="cc-stack" data-testid="student-page-panel" data-layout={settings.layout}>
      {!writable ? <Alert kind="warning">{t('studentPage.readOnly')}</Alert> : null}
      <section className="cc-card cc-stack" aria-labelledby="sp-layout">
        <h2 id="sp-layout" className="cc-h2">
          {t('studentPage.layout')}
        </h2>
        <div className="cc-sp-layouts" role="group" aria-labelledby="sp-layout">
          {(['simple', 'full'] as const).map((l) => (
            <Button key={l} className="cc-sp-layout" variant={settings.layout === l ? 'primary' : 'secondary'} aria-pressed={settings.layout === l} isDisabled={disabled} onPress={() => void save({ ...settings, layout: l })} data-testid={`sp-layout-${l}`}>
              <span className="cc-stack">
                <strong>{layoutName(l)}</strong>
                <span>{t(l === 'simple' ? 'studentPage.layout.simpleHint' : 'studentPage.layout.fullHint')}</span>
              </span>
            </Button>
          ))}
        </div>
        <p className="cc-muted">{t('studentPage.layout.hint')}</p>
        <p className="cc-muted">{t('studentPage.layout.started', { layout: layoutName(owned.startLayout) })}</p>
      </section>

      <section className="cc-card cc-stack" aria-labelledby="sp-tiles" data-testid="sp-tiles">
        <h2 id="sp-tiles" className="cc-h2">
          {t('studentPage.tiles')}
        </h2>
        {onCount !== null ? (
          <p className="cc-chip" data-testid="sp-tile-count">
            {t('studentPage.tilesCount', { n: onCount, max: SIMPLE_MAX_TILES })}
          </p>
        ) : null}
        <ul className="cc-stack cc-sp-tiles">
          <li className="cc-row cc-sp-tile" data-tile="goals">
            <IconLock />
            <span className="cc-stack">
              <strong>{t('student.tile.goals')}</strong>
              <span className="cc-muted">{t('studentPage.goalsLocked')}</span>
            </span>
          </li>
          {rows.map((tile, i) => {
            const name = t(TILE_LABEL[tile]);
            const mod = TILE_MODULE[tile];
            const modState = mod ? owned.modules[mod] : 'on';
            const waysOff = tile === 'showMyWork' && noWays && modState === 'on' && set.on[tile];
            const over = modState === 'on' && set.on[tile] && !view.tiles.includes(tile) && simple && !waysOff;
            return (
              <li key={tile} className="cc-row cc-sp-tile" data-tile={tile} data-testid="sp-tile">
                <span className="cc-stack cc-sp-tile__name">
                  {modState === 'on' ? (
                    <Toggle label={name} isSelected={set.on[tile]} isDisabled={disabled} onChange={(v) => toggleTile(tile, v)} />
                  ) : (
                    <>
                      <strong>{name}</strong>
                      <OffHint who={modState === 'school' ? 'adminModules' : 'you'} testId="sp-tile-off">
                        {t('studentPage.moduleOff', { name: t(MODULE_LABEL[mod!]) })}
                      </OffHint>
                    </>
                  )}
                  {over ? <span className="cc-muted">{t('studentPage.overLimit')}</span> : null}
                  {waysOff ? (
                    <span className="cc-muted" data-testid="sp-no-ways">
                      {t('studentPage.noWays')}
                    </span>
                  ) : null}
                </span>
                <span className="cc-push-right cc-row">
                  <Button size="small" isDisabled={disabled || i === 0} onPress={() => void save(withTiles({ order: moveIn(set.order, tile, -1, rows) }))} aria-label={t('studentPage.moveUp', { name })} data-testid="sp-tile-up">
                    <IconUp />
                  </Button>
                  <Button size="small" isDisabled={disabled || i === rows.length - 1} onPress={() => void save(withTiles({ order: moveIn(set.order, tile, 1, rows) }))} aria-label={t('studentPage.moveDown', { name })} data-testid="sp-tile-down">
                    <IconDown />
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="cc-field__error" role="status" data-testid="sp-limit">
          {limit}
        </p>
        <p className="cc-muted">{t('studentPage.offMeansOff')}</p>
      </section>

      <section className="cc-card cc-stack" aria-labelledby="sp-options" data-testid="sp-options">
        <h2 id="sp-options" className="cc-h2">
          {t('studentPage.options')}
        </h2>
        {simple ? (
          <>
            <div className="cc-stack">
              <span id="sp-faces">{t('studentPage.faces')}</span>
              <div className="cc-row" role="group" aria-labelledby="sp-faces">
                {([3, 5] as const).map((n) => (
                  <Button key={n} variant={settings.faces === n ? 'primary' : 'secondary'} aria-pressed={settings.faces === n} isDisabled={disabled} onPress={() => void save({ ...settings, faces: n })} data-testid={`sp-faces-${n}`}>
                    {t('studentPage.facesCount', { n })}
                  </Button>
                ))}
              </div>
              <span className="cc-field__hint">{t('studentPage.facesHint')}</span>
            </div>
            {owned.modules.goals === 'on' ? (
              <>
                <Toggle label={t('studentPage.addGoal')} description={t('studentPage.addGoalHint')} isSelected={settings.simple.on.newGoal} isDisabled={disabled} onChange={(v) => void save({ ...settings, simple: { ...settings.simple, on: { ...settings.simple.on, newGoal: v } } })} />
                <Toggle label={t('studentPage.ownGoal')} isSelected={settings.ownGoal} isDisabled={disabled || !settings.simple.on.newGoal} onChange={(v) => void save({ ...settings, ownGoal: v })} />
              </>
            ) : null}
            <fieldset className="cc-stack cc-sp-ways">
              <legend>{t('studentPage.ways')}</legend>
              <span className="cc-field__hint">{t('studentPage.waysHint')}</span>
              {SIMPLE_WAYS.map((w) => {
                const school = wayAllowedBySchool(w, availability.media);
                return (
                  <Toggle
                    key={w}
                    label={t(WAY_LABEL[w])}
                    isSelected={school && settings.ways[w]}
                    isDisabled={disabled || !school}
                    description={school ? undefined : t('studentPage.wayOffSchool')}
                    onChange={(v) => void save({ ...settings, ways: { ...settings.ways, [w]: v } })}
                  />
                );
              })}
              {owned.media.audio ? <span className="cc-field__hint">{t('studentPage.sayWhyHint')}</span> : null}
            </fieldset>
          </>
        ) : (
          <p className="cc-muted">{t('studentPage.fullHint')}</p>
        )}
        <Toggle label={t('studentPage.listen')} description={t('studentPage.listenHint')} isSelected={settings.listen} isDisabled={disabled} onChange={(v) => void save({ ...settings, listen: v })} />
      </section>

      <section className="cc-card cc-stack" aria-labelledby="sp-avatar" data-testid="sp-avatar">
        <h2 id="sp-avatar" className="cc-h2">
          {t('studentPage.avatar')}
        </h2>
        <p className="cc-muted">{t('studentPage.avatarHint')}</p>
        {owned.media.avatarPictures ? (
          <Toggle label={t('studentPage.sendPicture')} description={t('studentPage.sendPictureHint')} isSelected={owned.avatar.uploads} isDisabled={!writable} onChange={(v) => setAvatar({ uploads: v })} />
        ) : (
          <OffHint who="adminModules">{t('studentPage.picturesOffSchool')}</OffHint>
        )}
        <Toggle label={t('studentPage.pauseAvatar')} isSelected={owned.avatar.locked} isDisabled={!writable} onChange={(v) => setAvatar({ locked: v })} />
      </section>

      <section className="cc-card cc-stack" aria-labelledby="sp-school" data-testid="sp-school">
        <h2 id="sp-school" className="cc-h2">
          {t('studentPage.school')}
        </h2>
        <p className="cc-muted">{t('studentPage.schoolHint')}</p>
        <dl className="cc-sp-school">
          {(['photos', 'audio', 'video', 'documents'] as const).map((m) => (
            <div key={m} className="cc-row">
              <dt>{t(`studentPage.media.${m}`)}</dt>
              <dd className="cc-chip" data-on={owned.media[m] ? '' : undefined}>
                {t(owned.media[m] ? 'common.on' : 'common.off')}
              </dd>
            </div>
          ))}
          <div className="cc-row">
            <dt>{t('studentPage.movement')}</dt>
            <dd className="cc-chip" data-on={owned.animations ? '' : undefined}>
              {t(owned.animations ? 'common.on' : 'common.off')}
            </dd>
          </div>
          {/* Simple look (S56f, D-330): shown only for a picture theme until S58a, like its switch. */}
          {simpleLookApplies(themeOf(theme)) ? (
            <div className="cc-row">
              <dt>{t('studentPage.simpleLook')}</dt>
              <dd className="cc-chip" data-on={owned.simpleLook ? '' : undefined}>
                {t(owned.simpleLook ? 'common.on' : 'common.off')}
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="cc-muted">{t('studentPage.movementHint')}</p>
        <Link to="/teacher/$page" params={{ page: 'classes' }} className={buttonClass('secondary', 'md')}>
          {t('teacher.classSettings')}
        </Link>
      </section>
    </div>
  );
}

export function StudentPageSettingsPage() {
  const { t, locale } = useI18n();
  const contexts = useQuery({ queryKey: ['classroom', 'contexts'], queryFn: () => call(School.myContexts, {}) });
  const list = contexts.data?.contexts ?? [];
  const [selected, setSelected] = useState('');
  const ctx = list.find((c) => c.id === selected) ?? list[0];
  if (contexts.isSuccess && list.length === 0) return <EmptyState title={t('classroom.noClasses.title')} body={t('classroom.noClasses.body')} />;
  return (
    <main className="cc-page cc-stack">
      <h1 className="cc-h1">{t('teacher.studentPage')}</h1>
      <p className="cc-muted">{t('studentPage.intro')}</p>
      {/* D-260 by design: one class's settings answer for a subject; said here so a teacher of a mixed group is not surprised (S49, D-298). */}
      <p className="cc-muted" data-testid="student-page-two-classes">{t('studentPage.twoClasses')}</p>
      {ctx ? (
        <>
          <Select label={t('teacher.chooseClass')} value={ctx.id} onChange={setSelected} items={list.map((c) => ({ id: c.id, label: `${c.className} · ${pickText(c.subjectName, locale)}` }))} />
          <Panel key={ctx.id} contextId={ctx.id} theme={ctx.theme} />
        </>
      ) : null}
    </main>
  );
}
