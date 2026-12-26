/**
 * "This could not be saved now. Nothing is lost. Try again." (S47d, D-275): shown by the page shell
 * while a save could not reach the server (`run.ts`). The screen under it keeps what the child typed,
 * chose or recorded; Try again does the screen's own Save again. It sits at the bottom of the screen,
 * in view beside the Save button the child just pressed, and is announced (role alert); no error toast
 * is shown with it (one at the bottom of the screen would cover it). A Leave that could not reach the
 * server says so in its own words: the child has not left yet (S49, D-290).
 */
import { useI18n } from '../lib/i18n.tsx';
import { Button } from '../ui/Button.tsx';
import { IconCloudOff } from '../ui/icons.tsx';
import { setSaveFailure, useSaveFailure } from './run.ts';

export function SaveFailed() {
  const { t } = useI18n();
  const failure = useSaveFailure();
  if (!failure) return null;
  return (
    <div className="cc-student__failed" role="alert" data-testid="student-save-failed" data-cc-solid="">
      <p className="cc-row">
        <IconCloudOff />
        <span>{t(failure.leave ? 'student.leaveFailed' : 'student.saveFailed')}</span>
      </p>
      <Button
        variant="primary"
        size="big"
        className="cc-student-wide"
        onPress={() => {
          setSaveFailure(null);
          failure.retry();
        }}
      >
        {t('student.retry.button')}
      </Button>
    </div>
  );
}
