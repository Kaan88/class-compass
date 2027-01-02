import { useId, useLayoutEffect, useMemo, useState } from 'react';
import type { BuildPicture, ThemeBuild } from '../../../../shared/contracts/themeBuilds.ts';
import { BUILD_SPRITES, teacherBuildPicture } from '../../../../shared/contracts/themeBuilds.ts';
import type { PictureManifest } from '../../../../shared/themePackage/bundle.ts';
import type { LookSettings } from '../../../../shared/themePackage/customLook.ts';
import { urlFor } from '../../../lib/api.ts';
import { useI18n } from '../../../lib/i18n.tsx';
import { borrowedBuildPicture, buildPreview, ownPicture } from '../../../routes/admin/ThemeBuildPreview.tsx';
import { ClassroomSample } from '../../../routes/admin/Themes.tsx';
import { CelebrationPreview } from '../../../themes/Celebration.tsx';
import { definitionFromPackage, previewKey } from '../../../themes/custom.tsx';
import { DecoLevelScope, themeOf, ThemeProvider } from '../../../themes/index.tsx';
import { removeCustomTheme, setCustomTheme } from '../../../themes/registry.ts';

export type EditorArt = {
  pictures: Pick<BuildPicture, 'id' | 'choice' | 'sha' | 'autoFlap'>[];
  bandColor: string | null;
  builtinCopy?: true;
  restored?: PictureManifest;
};

export function editorFloatPictures(look: LookSettings, art: EditorArt | undefined, role: 'admin' | 'teacher', id: string) {
  const base = themeOf(look.base);
  if (!art) return base.pictures['ambient.sprites'] ?? [];
  return Array.from({ length: BUILD_SPRITES }, (_, index) => {
    const key = 'ambient.sprites.' + index;
    const picture = art.pictures.find((item) => item.id === key);
    if (picture?.choice === 'none') return undefined;
    return (picture?.choice === 'own' && picture.sha ?
      role === 'admin' ? ownPicture(id, picture) : urlFor(teacherBuildPicture, { id, picture: picture.id, sha: picture.sha }) :
      undefined) ?? borrowedBuildPicture(base, key, null, art.restored);
  });
}

export function useEditorDefinition(look: LookSettings, art: EditorArt | undefined, role: 'admin' | 'teacher', id: string, copyMotion?: ThemeBuild['copyMotion']) {
  const local = useId().replace(/[^a-z0-9]/giu, '').toLowerCase();
  const key = previewKey(`editor-${local}`);
  return useMemo(() => {
    const base = definitionFromPackage({ ...look, format: 'class-compass-theme', version: 2, key: 'new-theme' }, 'preview', key);
    return base && art ? buildPreview(base, id, art.pictures, art.bandColor, null,
      role === 'admin' ? ownPicture : (build, picture) =>
        picture.sha ? urlFor(teacherBuildPicture, { id: build, picture: picture.id, sha: picture.sha }) : undefined,
      true, copyMotion, art.restored) : base;
  }, [art, id, key, look, role, copyMotion]);
}

export function EditorPreview({ definition, playing, floats }: {
  definition: ReturnType<typeof useEditorDefinition>; playing: number; floats: boolean;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState<string | null>(null);
  const key = definition?.key;
  useLayoutEffect(() => () => { if (key) removeCustomTheme(key); }, [key]);
  useLayoutEffect(() => {
    if (definition) setCustomTheme(definition);
    setShown(definition?.key ?? null);
  }, [definition]);
  return <details className="cc-disclosure cc-look-sample" open>
    <summary>{t('lookEditor.preview')}</summary>
    {definition && shown === key ? <DecoLevelScope.Provider value={{ preview: definition.level }}>
      <ThemeProvider theme={definition.key} className="cc-theme-preview-area cc-stack" testId="theme-editor-preview">
        <ClassroomSample motion={floats ? 'full' : 'still'} />
        <div hidden={playing === 0}><CelebrationPreview play={playing} /></div>
      </ThemeProvider>
    </DecoLevelScope.Provider> : null}
  </details>;
}
