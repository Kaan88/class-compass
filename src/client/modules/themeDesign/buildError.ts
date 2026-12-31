import '../../../shared/i18n/areas/theming.ts';
import { BuildTextField } from '../../../shared/contracts/themeBuilds.ts';
import { ApiError } from '../../lib/api.ts';
import { errorText, reasonOf } from '../../lib/errors.ts';
import type { useI18n } from '../../lib/i18n.tsx';

export function buildError(t: ReturnType<typeof useI18n>['t'], error: unknown, teacher = false): string {
  const reason = reasonOf(error) ?? (error instanceof ApiError ? error.code : null);
  if (teacher) {
    if (reason === 'BUILD_CHANGED' || reason === 'THEME_REVISION_CHANGED') return t('themeDesign.changed');
    if (reason === 'BUILD_PICTURE_BUSY') return t('themeDesign.pictureWork');
    if (reason === 'BUILD_MAKER_CHANGED') return t('themeDesign.failure.makerChanged');
    if (reason === 'BUILD_NOTE_CHANGED') return t('themeDesign.wordsChanged');
  }
  switch (reason) {
    case 'NAME_IN_PROMPT': {
      const parsed = BuildTextField.safeParse(error instanceof ApiError
        ? (error.details as { field?: unknown } | null)?.field : undefined);
      return parsed.success ? t('themes.build.error.NAME_IN_FIELD', { field: t(`themes.build.${parsed.data}`) })
        : t('themes.build.error.NAME_IN_PROMPT');
    }
    case 'THEME_DRAFT_LIMIT':
    case 'THEME_DRAFTS_SCHOOL_LIMIT': {
      const limit = error instanceof ApiError ? (error.details as { limit?: unknown } | null)?.limit : undefined;
      if (typeof limit !== 'number') return t('themeDesign.blocked.waiting');
      return teacher ? t(reason === 'THEME_DRAFT_LIMIT' ? 'themeDesign.waitingOwn' : 'themeDesign.waitingSchool', { limit }) : t(`error.${reason}`, { limit });
    }
    case 'AI_PICTURES_DAY_LIMIT': return t('themeDesign.blocked.today');
    case 'AI_PICTURES_MONTH_LIMIT': return t('themeDesign.blocked.month');
    case 'AI_PICTURES_TEACHER_MONTH_LIMIT': return t('themeDesign.blocked.teacherMonth');
    case 'AI_PICTURES_BUILD_LIMIT': return t(teacher ? 'themeDesign.blocked.build' : 'themeDesign.adminBlocked.build');
    case 'THEME_KEY_TAKEN':
    case 'BUILD_PICTURE_DERIVED':
    case 'BUILD_PICTURE_UNUSABLE':
    case 'BUILD_PICTURE_CUT_OFF':
    case 'BUILD_PICTURE_UPLOAD':
    case 'BUILD_PICTURE_SIZE':
    case 'BUILD_PICTURE_FORMAT':
    case 'BUILD_PICTURE_BACKGROUND':
    case 'BUILD_PICTURE_BUSY':
    case 'BUILD_CHANGED':
    case 'BUILD_LIMIT_CHANGED':
    case 'BUILD_MAKER_CHANGED':
    case 'BUILD_NOTE_CHANGED':
    case 'BUILD_TEXTS_CHANGED':
    case 'THEME_REVISION_CHANGED':
      return t(`themes.build.error.${reason}`);
    default:
      // Generic reason strings can require parameters not supplied by this endpoint.
      return errorText((key) => {
        const message = t(key);
        return /\{\w+\}/u.test(message) ? t('common.error') : message;
      }, error);
  }
}
