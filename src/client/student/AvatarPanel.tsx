/**
 * "My avatar" on the student page (S13c items 9 and 11, D-124): the avatar now, the way to the child's
 * own picture, and the avatar creator, which the teacher's editor shares (`avatars/AvatarCreator.tsx`,
 * S17c, D-169, D-355). The server checks the spec again (catalogue keys only) and refuses changes while
 * the teacher has paused them.
 *
 * S47c (D-272): `mode="simple"` (the Simple layout) offers the ready-made avatars family by family and
 * "Surprise me" (another ready-made of the family), Undo and Save, and "Use my own picture" with the
 * teacher's approval as in Full; making one from parts stays in Full. That is a choice of the page
 * only: the server takes any valid avatar either way. The default is Full.
 * S47 review (D-267, D-270, D-271): on the student page a save ends with `onSaved` (the page's "Saved"
 * line in Full, the well-done card in Simple) and the focus on the screen's title, never a toast; Undo
 * with nothing to undo says so and Save pressed again while saving is ignored (`aria-busy`): no grey
 * buttons.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { describeAvatar, type AvatarSpecValue } from '../../shared/avatars.ts';
import { studentSetAvatar, type StudentAvatarInfo } from '../../shared/contracts/avatars.ts';
import { AvatarArt } from '../avatars/AvatarArt.tsx';
import { AvatarCreator, useAvatarDraft } from '../avatars/AvatarCreator.tsx';
import { call } from '../lib/api.ts';
import { errorText, reasonOf } from '../lib/errors.ts';
import { showToast } from '../lib/toast.ts';
import { useI18n } from '../lib/i18n.tsx';
import { Button } from '../ui/Button.tsx';
import { IconClock, IconImage } from '../ui/icons.tsx';
import { STUDENT_PAGE_KEY } from './keys.ts';
import { couldNotReach, setSaveFailure } from './run.ts';

/** `titleId`: the screen's h1 names the panel (S14d "My avatar" screen), so the panel has no heading of its own. */
/** S24 (D-184): the way to "Use my own picture" and what is happening with it (the screen itself is lazy). */
function OwnPictureEntry({ info, onPicture }: { info: StudentAvatarInfo['picture']; onPicture: () => void }) {
  const { t } = useI18n();
  if (info.state === 'off') return null;
  // A class that does not take pictures offers nothing to do, unless there is a picture to manage.
  if (info.state === 'classOff' && !info.pending && !info.approvedUrl && !info.refused) return null;
  return (
    <div className="cc-row" data-testid="avatar-picture-entry">
      {info.pending ? (
        <p className="cc-muted">
          <IconClock /> {t('avatar.picture.waiting')}
        </p>
      ) : info.approvedUrl ? (
        <p className="cc-muted">{t('avatar.picture.inUse')}</p>
      ) : null}
      <Button className="cc-push-right" onPress={onPicture} data-testid="avatar-picture-open">
        <IconImage />
        {t('avatar.picture.entry')}
      </Button>
    </div>
  );
}

/** `subjectId` (S47, D-262): the subject page the panel was opened from; the server checks its My avatar tile. */
export function AvatarPanel({
  info,
  name,
  titleId,
  onPicture,
  subjectId,
  mode = 'full',
  onSaved,
}: {
  info: StudentAvatarInfo;
  name: string;
  titleId?: string;
  onPicture?: () => void;
  subjectId?: string;
  /** The subject's layout (S47c, D-272): Simple has no "Make my own". */
  mode?: 'simple' | 'full';
  /** How a save ends on the page (S47 review): the "Saved" line or the well-done card; without it a toast. */
  onSaved?: (line: string) => void;
}) {
  const simple = mode === 'simple';
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  // Kept here, not in the creator: closing and opening it again keeps what the child made.
  const making = useAvatarDraft(info.spec ?? info.generated);
  const save = useMutation({
    mutationFn: (spec: AvatarSpecValue) => call(studentSetAvatar, { spec, subjectId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: STUDENT_PAGE_KEY });
      // While their own picture is in use the saved avatar is not shown yet: say so (review fix).
      const line = info.picture.approvedUrl ? t('avatar.savedForLater') : t('avatar.saved');
      setOpen(false);
      if (!onSaved) {
        showToast({ message: line, kind: 'success' });
        return;
      }
      onSaved(line);
      // The pressed Save is gone with the creator: the focus goes to the screen's title (or the card's).
      if (titleId) requestAnimationFrame(() => document.getElementById(titleId)?.focus({ preventScroll: true }));
    },
    // As every student save (CONVENTIONS, D-275; S49, D-298): no answer keeps the avatar being made and offers Try again in
    // place; a refusal says why (a lock, a part not earned, the tile off: "Your teacher has switched this off for now.").
    onMutate: () => setSaveFailure(null),
    onError: (e, spec) => {
      if (couldNotReach(e)) return setSaveFailure({ retry: () => save.mutate(spec) });
      showToast({ message: reasonOf(e) === 'AVATAR_LOCKED' ? t('avatar.lockedByTeacher') : reasonOf(e) === 'AVATAR_PART_LOCKED' ? t('avatar.partLocked') : errorText(t, e), kind: 'error' });
    },
  });
  const current = info.spec ?? (info.fallback === 'generated' ? info.generated : null);
  return (
    <section className="cc-card cc-stack cc-avatar-panel" aria-labelledby={titleId ?? 'my-avatar'} data-testid="student-avatar" data-cc-solid="">
      <div className="cc-row">
        {info.picture.approvedUrl ? (
          <span className="cc-avatar cc-avatar--lg cc-avatar--picture" aria-hidden="true">
            <img src={info.picture.approvedUrl} alt="" />
          </span>
        ) : current ? (
          <AvatarArt spec={current} size={titleId ? 96 : 64} title={describeAvatar(current, locale)} />
        ) : null}
        {/* What the picture is for, then the one action under it (brief section 3, S47 fifth review). */}
        <div className="cc-stack cc-avatar-panel__now">
          {titleId ? null : (
            <h2 id="my-avatar" className="cc-h2">
              {t('avatar.title')}
            </h2>
          )}
          {info.picture.approvedUrl || current ? (
            <p className="cc-muted" data-testid="avatar-class-sees">
              {t('avatar.classSees')}
            </p>
          ) : null}
          {info.locked ? <p className="cc-muted">{t('avatar.lockedByTeacher')}</p> : null}
          {!info.locked ? (
            <span>
              <Button onPress={() => setOpen((o) => !o)} aria-expanded={open} data-testid="avatar-change">
                {open ? t('common.close') : t('avatar.change')}
              </Button>
            </span>
          ) : null}
        </div>
      </div>
      {onPicture ? <OwnPictureEntry info={info.picture} onPicture={onPicture} /> : null}
      {open && !info.locked ? (
        <AvatarCreator
          making={making}
          earned={info.earned}
          pictureInUse={info.picture.approvedUrl !== null}
          name={name}
          words={{
            makeOwn: t('avatar.makeOwn'),
            save: t('avatar.save'),
            unlockWith: (badge) => t('avatar.unlockWith', { badge }),
            pictureInUse: t('avatar.picture.savedForLater'),
          }}
          simple={simple}
          saving={save.isPending}
          onSave={(spec) => save.mutate(spec)}
        />
      ) : null}
    </section>
  );
}
