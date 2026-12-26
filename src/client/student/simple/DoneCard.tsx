/**
 * The well-done card of the Simple layout (S47c, D-271): after a save, in place of the screen the save
 * returned to, "Great job, {name}!" / "Harikasın, {name}!" with the child's avatar, a big tick, what was
 * saved and that the teacher can see it. OK shows the screen under it (where the child started); Full
 * shows a "Saved" line instead (D-270). The h1 takes the focus like every screen's title.
 * A lazy chunk (budget D-151), preloaded with the Simple screens.
 */
import type { StudentPage } from '../../../shared/contracts/goals.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { IconCheck } from '../../ui/icons.tsx';
import { Avatar } from '../../ui/Students.tsx';
import './simple.css';

export function DoneCard({ page, message, titleId, onOk }: { page: StudentPage; message: string; titleId: string; onOk: () => void }) {
  const { t } = useI18n();
  return (
    <section className="cc-stack cc-simple-done" aria-labelledby={titleId} data-testid="student-done" data-cc-solid="">
      <div className="cc-simple-done__pics">
        <Avatar
          name={page.student.fullName}
          hue={page.student.avatarHue}
          initials={page.student.initials}
          size="lg"
          spec={page.avatar.spec ?? (page.avatar.fallback === 'generated' ? page.avatar.generated : null)}
          pictureUrl={page.avatar.picture.approvedUrl}
        />
        <span className="cc-simple-done__tick" aria-hidden="true">
          <IconCheck />
        </span>
      </div>
      <h1 id={titleId} className="cc-h1 cc-simple-done__title" tabIndex={-1}>
        {t('student.done.title', { name: page.student.fullName })}
      </h1>
      <p className="cc-simple-done__what" role="status">
        {message}
      </p>
      <p className="cc-muted">{t('student.done.teacherSees')}</p>
      <Button variant="primary" size="big" className="cc-student-wide" onPress={onOk} data-testid="student-done-ok">
        {t('student.done.ok')}
      </Button>
    </section>
  );
}
