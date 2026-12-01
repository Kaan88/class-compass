import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { pictureRef } from '../../../shared/classPoints.ts';
import * as C from '../../../shared/contracts/classPointCharacters.ts';
import type { LocalizedTextValue } from '../../../shared/contracts/define.ts';
import { ACCEPT_HINT } from '../../../shared/contracts/files.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { call, upload, urlFor } from '../../lib/api.ts';
import { errorText } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { useRun } from '../../lib/useRun.ts';
import { Button } from '../../ui/Button.tsx';
import { ConfirmDestructive, DialogActions, Modal } from '../../ui/Dialog.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { Select, Toggle, TextField } from '../../ui/Fields.tsx';
import { FilePick } from '../../ui/FilePick.tsx';
import { LangFields, useEditorLocales } from '../../ui/LangFields.tsx';
import { IconCheck, IconImage, IconMinus, IconUpload } from '../../ui/icons.tsx';
import { OffHint } from '../../ui/OffHint.tsx';
import { CHARACTER_LIBRARY_KEY as LIBRARY_KEY } from './classPointsClient.ts';

const hasName = (name: LocalizedTextValue) => Boolean(name.en?.trim() || name.tr?.trim());

/** What the server answered for each file of a batch (S45): which pictures were added, which were not and why, in words. */
function BatchResults({ results }: { results: C.CharacterBatchResult[] }) {
  const { t, locale } = useI18n();
  const added = results.filter((r) => r.picture).length;
  // The upload button that had the focus is gone with the tick (FR3): the focus goes to the answer, never back to the page's top.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [results]);
  return (
    <div className="cc-character-results cc-stack" role="status" data-testid="character-batch-results">
      <h3 className="cc-h3" tabIndex={-1} ref={heading}>{t('classPoints.character.batch.title')}</h3>
      <p>{t('classPoints.character.batch.summary', { added, failed: results.length - added })}</p>
      <ul>
        {results.map((r, i) => (
          <li key={i} data-ok={r.picture ? 'true' : 'false'}>
            {r.picture ? <IconCheck /> : <IconMinus />}
            <span>
              {r.file ? <><strong>{r.file}</strong>{' '}</> : null}
              {r.picture ? t('classPoints.character.batch.added', { name: pickText(r.picture.name, locale) }) : t(`classPoints.character.batch.reason.${r.reason ?? 'FAILED'}`, { max: C.CHARACTER_BATCH.maxPictures })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PictureUpload() {
  const { t } = useI18n();
  const locales = useEditorLocales();
  const run = useRun();
  const [name, setName] = useState<LocalizedTextValue>({});
  const [file, setFile] = useState<File | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<C.CharacterBatchResult[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  // After one picture went up the tick is asked again and its upload button is gone: the focus waits on the tick (FR3).
  const tick = useRef<HTMLInputElement>(null);
  const [uploadedOne, setUploadedOne] = useState(0);
  useEffect(() => {
    if (uploadedOne) tick.current?.focus();
  }, [uploadedOne]);
  const tooMany =files.length > C.CHARACTER_BATCH.maxPictures;
  const reset = () => {
    setFile(null);
    setFiles([]);
    setName({});
    setConfirmed(false); // The tick is given again for the next picture or batch.
  };
  async function save() {
    if (!file || !confirmed || !hasName(name)) return;
    setBusy(true);
    const done = await run(() => upload(C.uploadCharacter, { ...name, confirmed }, file), { success: t('classPoints.character.uploaded'), invalidate: [LIBRARY_KEY] });
    setBusy(false);
    if (!done) return;
    reset();
    setUploadedOne((n) => n + 1);
  }
  async function saveMany() {
    if (!files.length || tooMany || !confirmed) return;
    setBusy(true);
    setResults(null);
    // One request and one tick for the whole batch; the answer lists every file. The names go into the languages the name fields show.
    const done = await run(() => upload(C.uploadCharacterBatch, { confirmed, en: locales.includes('en'), tr: locales.includes('tr') }, files), { invalidate: [LIBRARY_KEY] });
    setBusy(false);
    if (!done) return;
    setResults(done.results);
    reset();
  }
  return (
    <section className="cc-card cc-stack" aria-labelledby="cc-character-upload">
      <h2 id="cc-character-upload" className="cc-h2">{t('classPoints.character.upload')}</h2>
      <p>{t('classPoints.character.rules')}</p>
      <p className="cc-muted">{t('classPoints.character.fileHint')}</p>
      <label className="cc-character-check">
        <input ref={tick} type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy} />
        <span>{t('classPoints.character.confirm')}</span>
      </label>
      {confirmed ? (
        <>
          <div className="cc-stack" role="group" aria-labelledby="cc-character-upload-one">
            <h3 id="cc-character-upload-one" className="cc-h3">{t('classPoints.character.one')}</h3>
            <LangFields label={t('classPoints.character.name')} value={name} onChange={setName} locales={locales} maxLength={C.CHARACTER_NAME_MAX} />
            <div className="cc-row cc-wrap cc-character-upload-row">
              <FilePick id="cc-character-file" label={t('classPoints.character.pickFile')} icon={<IconImage />} accept={ACCEPT_HINT.character_picture} onFiles={(picked) => setFile(picked[0] ?? null)} {...(file ? { status: file.name } : {})} />
              <Button variant="primary" size="big" onPress={() => void save()} isDisabled={!file || !hasName(name) || busy}><IconUpload />{t('classPoints.character.uploadOne')}</Button>
            </div>
          </div>
          <div className="cc-stack" role="group" aria-labelledby="cc-character-upload-many">
            <h3 id="cc-character-upload-many" className="cc-h3">{t('classPoints.character.many')}</h3>
            <p className="cc-muted">{t('classPoints.character.manyHint', { max: C.CHARACTER_BATCH.maxPictures })}</p>
            <div className="cc-row cc-wrap cc-character-upload-row">
              <FilePick id="cc-character-files" testId="character-batch-files" label={t('classPoints.character.pickMany')} icon={<IconImage />} accept={C.CHARACTER_BATCH_ACCEPT} multiple onFiles={setFiles}
                {...(files.length ? { status: t(tooMany ? 'classPoints.character.tooMany' : 'classPoints.character.chosen', { count: files.length, max: C.CHARACTER_BATCH.maxPictures }) } : {})} />
              <Button variant="primary" size="big" onPress={() => void saveMany()} isDisabled={!files.length || tooMany || busy}><IconUpload />{t('classPoints.character.uploadMany')}</Button>
            </div>
          </div>
        </>
      ) : null}
      {busy ? <p role="status">{t('classPoints.character.uploading')}</p> : null}
      {results ? <BatchResults results={results} /> : null}
    </section>
  );
}

function PictureEditor({ picture, groups, onClose }: { picture: C.LibraryPicture; groups: C.CharacterOption[]; onClose: () => void }) {
  const { t, locale } = useI18n();
  const locales = useEditorLocales();
  const run = useRun();
  const [name, setName] = useState(picture.name);
  const [group, setGroup] = useState(picture.characterId ?? '');
  const [stage, setStage] = useState(String(picture.stage ?? ''));
  const [starting, setStarting] = useState(picture.starting);
  const [busy, setBusy] = useState(false);
  const n = Number(stage);
  const valid = !group || (Number.isInteger(n) && n >= 1 && n <= C.CHARACTER_STAGE_MAX);
  const save = async () => {
    setBusy(true);
    const result = await run(() => call(C.editCharacter, { pictureId: picture.id, name, characterId: group || null, stage: group ? n : null, starting, archived: picture.archived }), {
      success: t('save.saved'), invalidate: [LIBRARY_KEY],
    });
    setBusy(false);
    if (result) onClose();
  };
  return (
    <Modal isOpen onOpenChange={(open) => !open && !busy && onClose()} title={t('classPoints.character.edit')} testId="character-edit">
      <div className="cc-stack">
        <LangFields label={t('classPoints.character.name')} value={name} onChange={setName} locales={locales} maxLength={C.CHARACTER_NAME_MAX} />
        <Toggle label={t('classPoints.character.starting')} isSelected={starting} onChange={setStarting} description={t('classPoints.character.startingHint')} />
        <Select label={t('classPoints.character.group')} value={group} onChange={setGroup} items={[{ id: '', label: t('classPoints.character.noGroup') }, ...groups.map((r) => ({ id: r.id, label: pickText(r.name, locale) }))]} />
        {group ? <TextField label={t('classPoints.character.stageNumber')} value={stage} onChange={setStage} inputMode="numeric" maxLength={2} /> : null}
      </div>
      <DialogActions>
        <Button onPress={onClose} isDisabled={busy}>{t('common.cancel')}</Button>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy || !hasName(name) || !valid}>{t('common.save')}</Button>
      </DialogActions>
    </Modal>
  );
}

function GroupEditor({ group, onClose }: { group: C.CharacterOption | null; onClose: () => void }) {
  const { t } = useI18n();
  const locales = useEditorLocales();
  const run = useRun();
  const [name, setName] = useState<LocalizedTextValue>(group?.name ?? {});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const result = await run(() => group ? call(C.renameCharacterGroup, { groupId: group.id, name }) : call(C.createCharacterGroup, { name }), {
      success: t('save.saved'), invalidate: [LIBRARY_KEY],
    });
    setBusy(false);
    if (result) onClose();
  };
  return (
    <Modal isOpen onOpenChange={(open) => !open && !busy && onClose()} title={t(group ? 'classPoints.character.renameGroup' : 'classPoints.character.makeGroup')}>
      {group ? null : <p>{t('classPoints.character.groupHint')}</p>}
      <LangFields label={t('classPoints.character.group')} value={name} onChange={setName} locales={locales} maxLength={C.CHARACTER_NAME_MAX} />
      <DialogActions>
        <Button onPress={onClose} isDisabled={busy}>{t('common.cancel')}</Button>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy || !hasName(name)}>{t('common.save')}</Button>
      </DialogActions>
    </Modal>
  );
}

export function CharacterLibrary() {
  const { t, locale } = useI18n();
  const run = useRun();
  const qc = useQueryClient();
  const [groupEdit, setGroupEdit] = useState<C.CharacterOption | 'new' | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<C.CharacterOption | null>(null);
  const [editing, setEditing] = useState<C.LibraryPicture | null>(null);
  const [removing, setRemoving] = useState<C.LibraryPicture | null>(null);
  const [context, setContext] = useState('');
  const query = useQuery({ queryKey: LIBRARY_KEY, queryFn: () => call(C.listCharacters, {}) });
  const data = query.data;
  const nameOf = (p: C.CharacterOption) => pickText(p.name, locale);
  const contextNames = new Map(data?.contexts.map((r) => [r.id, t('classPoints.character.contextLabel', { cls: r.className, subject: pickText(r.subjectName, locale) })]));
  const archive = (p: C.LibraryPicture) => run(() => call(C.editCharacter, { pictureId: p.id, name: p.name, starting: p.starting, characterId: p.characterId, stage: p.stage, archived: !p.archived }), {
    success: t('save.saved'), invalidate: [LIBRARY_KEY],
  });
  const shown = data?.pictures.filter((p) => !context || (!p.archived && p.starting) || p.uses.some((u) => u.contextId === context)) ?? [];
  const displayPictures = (pictures: C.LibraryPicture[], staged = false) => (
    <ul className="cc-character-library">
      {pictures.map((p) => (
        <li key={p.id} className="cc-card cc-stack">
          <img className="cc-character-art" src={urlFor(C.teacherCharacterImage, { pictureId: p.id })} alt="" loading="lazy" />
          {staged ? <h4 id={`character-picture-${p.id}`} className="cc-h3">{nameOf(p)}</h4> : <h3 id={`character-picture-${p.id}`} className="cc-h3">{nameOf(p)}</h3>}
          {p.characterId && p.stage !== null ? (
            <p>{t('classPoints.character.stageLabel', { name: nameOf(data!.groups.find((g) => g.id === p.characterId) ?? p), stage: p.stage })}</p>
          ) : null}
          <p className="cc-muted" data-testid="character-ref">{t('classPoints.character.ref', { ref: pictureRef(p.id) })}</p>
          {p.starting && !p.archived ? <p className="cc-chip">{t('classPoints.character.starting')}</p> : null}
          {p.archived ? <p className="cc-muted">{t('classPoints.character.archivedHint')}</p> : null}
          {p.uses.length ? (
            <ul className="cc-character-uses">
              {p.uses.map((u) => <li key={u.contextId}>{t('classPoints.character.used', { context: contextNames.get(u.contextId) ?? '', count: u.count })}</li>)}
            </ul>
          ) : null}
          <div className="cc-row cc-wrap">
            <Button aria-describedby={`character-picture-${p.id}`} onPress={() => setEditing(p)}>{t('classPoints.character.edit')}</Button>
            <Button aria-describedby={`character-picture-${p.id}`} variant={p.archived ? 'secondary' : 'danger-outline'} onPress={() => void archive(p)}>{t(p.archived ? 'classPoints.character.restore' : 'classPoints.character.archive')}</Button>
            {p.archived ? <Button aria-describedby={`character-picture-${p.id}`} variant="danger-outline" onPress={() => setRemoving(p)}>{t('classPoints.character.remove')}</Button> : null}
          </div>
        </li>
      ))}
    </ul>
  );
  const active = shown.filter((p) => !p.archived);
  const archived = shown.filter((p) => p.archived);
  const standalone = active.filter((p) => p.characterId === null);
  const grouped = data?.groups.flatMap((g) => {
    const stages = active.filter((p) => p.characterId === g.id).sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0));
    return !context || stages.length ? [{ group: g, stages }] : [];
  }) ?? [];
  return (
    <main className="cc-page cc-stack" data-testid="character-library">
      <h1 className="cc-h1">{t('classPoints.character.library')}</h1>
      <p>{t('classPoints.character.libraryHint')}</p>
      {query.isLoading ? <p role="status">{t('common.loading')}</p> : null}
      {query.error ? <Alert>{errorText(t, query.error)}</Alert> : null}
      {data ? (
        <>
          {data.uploadsEnabled ? <PictureUpload /> : <OffHint who="adminModules" testId="character-uploads-off">{t('classPoints.character.uploadsOff')}</OffHint>}
          <div className="cc-row cc-wrap cc-character-tools">
            <Button onPress={() => setGroupEdit('new')}>{t('classPoints.character.makeGroup')}</Button>
            <Select label={t('classPoints.character.filter')} value={context} items={[{ id: '', label: t('classPoints.character.allClasses') }, ...[...contextNames].map(([id, label]) => ({ id, label }))]} onChange={setContext} />
          </div>
          <section className="cc-stack" aria-labelledby="active-characters">
            <h2 className="cc-h2" id="active-characters">{t('classPoints.character.available')}</h2>
            {grouped.map(({ group, stages }) => (
              <section className="cc-stack" aria-labelledby={`character-group-${group.id}`} key={group.id}>
                <h3 id={`character-group-${group.id}`} className="cc-h3">{nameOf(group)}</h3>
                <div className="cc-row cc-wrap">
                  <Button aria-describedby={`character-group-${group.id}`} onPress={() => setGroupEdit(group)}>{t('classPoints.character.renameGroup')}</Button>
                  <Button aria-describedby={`character-group-${group.id}`} variant="danger-outline" onPress={() => setDeletingGroup(group)}>{t('classPoints.character.deleteGroup')}</Button>
                </div>
                {stages.length ? displayPictures(stages, true) : <p className="cc-muted">{t('classPoints.character.noActiveStages')}</p>}
              </section>
            ))}
            {standalone.length ? displayPictures(standalone) : null}
            {!active.length ? <p>{t('classPoints.character.emptyLibrary')}</p> : null}
          </section>
          {archived.length ? <section className="cc-stack" aria-labelledby="archived-characters">
            <h2 className="cc-h2" id="archived-characters">{t('classPoints.character.archived')}</h2>
            {displayPictures(archived)}
          </section> : null}
          {groupEdit ? <GroupEditor group={groupEdit === 'new' ? null : groupEdit} onClose={() => setGroupEdit(null)} /> : null}
          {editing ? <PictureEditor picture={editing} groups={data.groups} onClose={() => setEditing(null)} /> : null}
        </>
      ) : null}
      {removing ? (
        <ConfirmDestructive isOpen onOpenChange={(open) => !open && setRemoving(null)} title={t('classPoints.character.removeTitle', { name: nameOf(removing) })}
          description={`${t('classPoints.character.removeHint')} ${t('classPoints.character.ref', { ref: pictureRef(removing.id) })}`} confirmText={C.REMOVE_CHARACTER_CONFIRM} actionLabel={t('classPoints.character.remove')}
          onConfirm={async () => {
            await call(C.removeOwnCharacter, { pictureId: removing.id, confirm: C.REMOVE_CHARACTER_CONFIRM });
            await qc.invalidateQueries({ queryKey: LIBRARY_KEY });
          }} />
      ) : null}
      {deletingGroup ? (
        <ConfirmDestructive isOpen onOpenChange={(open) => !open && setDeletingGroup(null)} title={t('classPoints.character.deleteGroupTitle', { name: nameOf(deletingGroup) })}
          description={t('classPoints.character.deleteGroupHint')} confirmText={C.REMOVE_CHARACTER_CONFIRM} actionLabel={t('classPoints.character.deleteGroup')}
          onConfirm={async () => {
            await call(C.deleteCharacterGroup, { groupId: deletingGroup.id, confirm: C.REMOVE_CHARACTER_CONFIRM });
            await qc.invalidateQueries({ queryKey: LIBRARY_KEY });
          }} />
      ) : null}
    </main>
  );
}
