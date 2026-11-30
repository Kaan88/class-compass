import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { classroomCharacterImage, classroomCharacterOptions } from '../../../shared/contracts/classPointCharacters.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { call, urlFor } from '../../lib/api.ts';
import { errorText } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { getOutbox } from '../../lib/outbox-client.ts';
import { Button } from '../../ui/Button.tsx';
import { Alert, OutboxAttentionTray, OutboxSaveBadge } from '../../ui/Feedback.tsx';
import { IconCheck, IconImage } from '../../ui/icons.tsx';
import { awaitOrQueued } from '../lessons/lessonClient.ts';
import { characterOptionsKey, OPEN_REVALIDATE_MS, useRefetchOnPictureChange } from './classPointsClient.ts';

/** Can be embedded in the tapped card or a reward screen without nesting dialogs. */
export function CharacterChooser({ contextId, lessonId, studentId, onClose, onChosen }: {
  contextId: string; lessonId: string; studentId: string; onClose: () => void; onChosen?: () => void;
}) {
  const { t, locale } = useI18n();
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'queued' | 'failed' | null>(null);
  const q = useQuery({
    queryKey: characterOptionsKey(contextId, lessonId, studentId),
    queryFn: () => call(classroomCharacterOptions, { contextId, lessonId, studentId }),
    refetchOnMount: 'always',
    refetchInterval: OPEN_REVALIDATE_MS, // a picture an administrator removes while this is open stops being offered
  });
  useRefetchOnPictureChange(contextId, studentId, q.refetch);
  const selected = picked ?? q.data?.current?.id ?? null;
  const valid = q.data?.options.some((p) => p.id === selected) ?? false;
  useEffect(() => { heading.current?.focus(); }, []);
  const save = async () => {
    if (!selected || !valid) return;
    if (selected === q.data?.current?.id) return (onChosen ?? onClose)();
    setBusy(true);
    setNotice(null);
    try {
      const opId = await getOutbox().enqueue('classPoints.chooseCharacter', { contextId, lessonId, studentId, pictureId: selected }, { contextId, lessonId });
      if ((await awaitOrQueued(opId)).queued) setNotice('queued');
      else (onChosen ?? onClose)();
    } catch {
      setNotice('failed');
      void q.refetch();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="cc-stack cc-character-chooser" aria-labelledby={title}>
      <h3 id={title} className="cc-h3" tabIndex={-1} ref={heading}>{t('classPoints.character.choose')}</h3>
      {q.isLoading ? <p role="status">{t('common.loading')}</p> : null}
      {q.error ? <Alert>{errorText(t, q.error)}</Alert> : null}
      {q.data?.options.length === 0 ? <p>{t('classPoints.character.emptyChoice')}</p> : null}
      {q.data?.options.length ? (
        <div className="cc-character-choices" role="group" aria-labelledby={title}>
          {q.data.options.map((p) => (
            <Button key={p.id} variant={selected === p.id ? 'primary' : 'secondary'} aria-pressed={selected === p.id} onPress={() => setPicked(p.id)} isDisabled={busy || notice === 'queued'}>
              <img className="cc-character-art" src={urlFor(classroomCharacterImage, { contextId, pictureId: p.id })} alt="" />
              <span>{pickText(p.name, locale)}</span>
              {selected === p.id ? <IconCheck /> : <IconImage />}
            </Button>
          ))}
        </div>
      ) : null}
      {notice === 'failed' ? <Alert>{t('classPoints.character.choiceFailed')}</Alert> : null}
      {notice === 'queued' ? <p role="status">{t('classPoints.character.choiceQueued')}</p> : null}
      <div className="cc-row cc-wrap">
        <Button variant="primary" onPress={() => void save()} isDisabled={!valid || busy || notice === 'queued'}>{t('classPoints.character.keep')}</Button>
        <Button onPress={onClose}>{t(notice === 'queued' ? 'common.close' : 'classPoints.character.later')}</Button>
        <OutboxSaveBadge />
      </div>
      <OutboxAttentionTray />
    </section>
  );
}
