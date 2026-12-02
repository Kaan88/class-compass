import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { listAdminCharacters, removeAdminCharacter, REMOVE_CHARACTER_CONFIRM } from '../../../shared/contracts/classPointCharacters.ts';
import { pictureRef } from '../../../shared/classPoints.ts';
import { pickText } from '../../../shared/i18n/index.ts';
import { call } from '../../lib/api.ts';
import { errorText } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { ConfirmDestructive } from '../../ui/Dialog.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import { Toggle } from '../../ui/Fields.tsx';

const KEY = ['sensitive', 'admin', 'characterPictures'] as const;

export default function CharacterPicturesAdmin() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  // S51 review: every teacher holds 60 built-in pictures, so the list shows uploads until the administrator asks for the rest.
  const [builtIn, setBuiltIn] = useState(false);
  const list = useQuery({ queryKey: [...KEY, builtIn], queryFn: () => call(listAdminCharacters, { builtIn }), enabled: open, placeholderData: keepPreviousData });
  const removing = list.data?.pictures.find((p) => p.id === selected);
  return (
    <section className="cc-card cc-stack" aria-labelledby="character-pictures-admin-title">
      <h2 className="cc-h2" id="character-pictures-admin-title">{t('classPoints.character.adminTitle')}</h2>
      <Button onPress={() => setOpen(!open)} aria-expanded={open} aria-controls="character-pictures-admin-list">{t(open ? 'classPoints.character.hideList' : 'classPoints.character.showList')}</Button>
      <div id="character-pictures-admin-list" hidden={!open} className="cc-stack">
        {open ? (
          <>
            <p>{t('classPoints.character.adminHint')}</p>
            {list.isLoading ? <p role="status">{t('common.loading')}</p> : null}
            {list.error ? <Alert>{errorText(t, list.error)}</Alert> : null}
            {list.data ? (
              <Toggle label={t('classPoints.character.showBuiltIn')} isSelected={builtIn} onChange={setBuiltIn}
                description={builtIn ? undefined : t('classPoints.character.builtInHidden', { count: list.data.builtInCount })} />
            ) : null}
            {list.data?.pictures.length === 0 ? <p>{t(builtIn ? 'classPoints.character.emptyLibrary' : 'classPoints.character.noUploads')}</p> : null}
            {list.data?.pictures.length ? (
              <ul className="cc-character-library">
                {list.data.pictures.map((p) => (
                  <li className="cc-card cc-stack" key={p.id}>
                    <h3 id={`admin-character-${p.id}`} className="cc-h3">{pickText(p.name, locale)}</h3>
                    <p>{p.ownerName}</p>
                    <p className="cc-muted" data-testid="character-ref">{t('classPoints.character.ref', { ref: pictureRef(p.id) })}</p>
                    <p className="cc-muted">{t(p.builtIn ? 'classPoints.character.builtInKind' : 'classPoints.character.uploadedKind')}{p.archived ? ` · ${t('classPoints.character.archivedStatus')}` : ''}</p>
                    <Button aria-describedby={`admin-character-${p.id}`} variant="danger-outline" onPress={() => setSelected(p.id)}>{t('classPoints.character.remove')}</Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
      {removing ? (
        <ConfirmDestructive isOpen onOpenChange={(o) => !o && setSelected(null)} title={t('classPoints.character.removeTitle', { name: pickText(removing.name, locale) })}
          description={`${t('classPoints.character.removeHint')} ${t('classPoints.character.ref', { ref: pictureRef(removing.id) })}`} confirmText={REMOVE_CHARACTER_CONFIRM} actionLabel={t('classPoints.character.remove')}
          onConfirm={async () => {
            await call(removeAdminCharacter, { pictureId: removing.id, confirm: REMOVE_CHARACTER_CONFIRM });
            await qc.invalidateQueries({ queryKey: KEY });
          }} />
      ) : null}
    </section>
  );
}
