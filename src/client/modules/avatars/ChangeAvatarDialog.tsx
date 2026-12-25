/**
 * "Change avatar" on the teacher's Avatars page (D-355): the student page's avatar creator in a dialog,
 * with words for a teacher acting for a child. It also works while changes are paused for the class. A
 * save that fails keeps the dialog and the avatar being made and says why beside the buttons (in a toast
 * when the teacher has closed the dialog meanwhile); while the child's own picture is in use the creator
 * says that the class keeps seeing it.
 */
import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AvatarSpecValue } from '../../../shared/avatars.ts';
import * as Av from '../../../shared/contracts/avatars.ts';
import { AVATARS_KEY } from '../../avatars/AvatarDirectory.tsx';
import { AvatarCreator, useAvatarDraft } from '../../avatars/AvatarCreator.tsx';
import { call } from '../../lib/api.ts';
import { errorText, reasonOf } from '../../lib/errors.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { SENSITIVE } from '../../lib/queryClient.ts';
import { isLocked, ME_KEY, type Me } from '../../lib/session.ts';
import { showToast } from '../../lib/toast.ts';
import { Button } from '../../ui/Button.tsx';
import { Modal } from '../../ui/Dialog.tsx';
import { Alert } from '../../ui/Feedback.tsx';
import './changeAvatar.css';

interface Student {
  id: string;
  name: string;
}

function Editor({ student, info, onSaved }: { student: Student; info: Av.TeacherStudentAvatar; onSaved: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { name } = student;
  const making = useAvatarDraft(info.spec ?? info.generated);
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const reason = (e: unknown) => (reasonOf(e) === 'AVATAR_PART_LOCKED' ? t('avatar.teacher.partLocked') : errorText(t, e));
  // An answer that comes after the lock or a sign-out names no child on the screen shown now (PIN-3).
  const mayName = () => {
    const me = qc.getQueryData<Me | null>(ME_KEY) ?? null;
    return me !== null && !isLocked(me);
  };
  const save = useMutation({
    mutationFn: (spec: AvatarSpecValue) => call(Av.setStudentAvatar, { studentId: student.id, spec }),
    // Offline it fails at once and says so, instead of waiting unseen for the connection.
    networkMode: 'always',
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: AVATARS_KEY });
      if (mayName()) showToast({ message: t(r.pictureInUse ? 'avatar.teacher.savedForLater' : 'avatar.teacher.saved', { name }), kind: 'success' });
    },
    // Closed while saving: there is no place left beside the buttons, so a toast says it.
    onError: (e) => {
      if (!open.current && mayName()) showToast({ message: t('avatar.teacher.notSaved', { name, reason: reason(e) }), kind: 'error' });
    },
  });
  return (
    <AvatarCreator
      making={making}
      earned={info.earned}
      pictureInUse={info.pictureInUse}
      name={name}
      words={{
        makeOwn: t('avatar.teacher.makeOwn'),
        save: t('avatar.teacher.save'),
        unlockWith: (badge) => t('avatar.teacher.unlockWith', { badge }),
        pictureInUse: t('avatar.teacher.pictureInUse', { name }),
      }}
      saving={save.isPending}
      // Per call: it does not run once this editor is gone, so a late answer never closes a dialog opened since.
      // At once (flushSync): closed in a later render, the page behind can still be inert when the focus goes
      // back to the row's button, and the focus is lost.
      onSave={(spec) => save.mutate(spec, { onSuccess: () => flushSync(onSaved) })}
      problem={save.isError ? <Alert>{reason(save.error)}</Alert> : null}
    />
  );
}

export function ChangeAvatarDialog({ student, onClose }: { student: Student; onClose: () => void }) {
  const { t } = useI18n();
  // Never from the cache: the creator starts from the avatar as it is now.
  const q = useQuery({
    queryKey: [SENSITIVE, 'teacher', 'studentAvatar', student.id],
    queryFn: () => call(Av.getStudentAvatar, { studentId: student.id }),
    gcTime: 0,
    // Offline it fails at once and offers Try again, instead of "Loading…" for as long as it lasts.
    networkMode: 'always',
  });
  return (
    <Modal isOpen onOpenChange={(open) => (open ? null : onClose())} title={t('avatar.teacher.title', { name: student.name })} size="wide" closeButton outsideCloses={false} testId="change-avatar">
      <div className="cc-change-avatar">
        {q.data ? (
          <Editor student={student} info={q.data} onSaved={onClose} />
        ) : q.isError ? (
          <div className="cc-stack">
            <Alert>{errorText(t, q.error)}</Alert>
            <span>
              <Button onPress={() => void q.refetch()}>{t('attention.retry')}</Button>
            </span>
          </div>
        ) : (
          <p className="cc-muted" role="status">
            {t('common.loading')}
          </p>
        )}
      </div>
    </Modal>
  );
}
