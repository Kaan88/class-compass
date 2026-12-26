/**
 * "Show my work" (S14d, D-151; GOL-4, D-014, D-119): the shared `EvidenceAdder` in its `steps` layout
 * (how → which goal, "For all my learning" for none → the work and a few words with sentence
 * starters), then the work already added. Picture and voice choices appear only while the admin media
 * flags allow them; there is still one upload pipeline.
 * S47 (Full, D-270): the ways come in four groups; after Save the child is back at the first step with a
 * "Saved" line, and the work is in the list below.
 * S47c (Simple, D-271): only the teacher's ways the school allows, as big tiles; with one goal the work
 * is for it (no goal step), with two or more the goal is asked; after Save the well-done card says it
 * and OK shows home, where the child started.
 */
import { useI18n } from '../../lib/i18n.tsx';
import * as G from '../../../shared/contracts/goals.ts';
import type { StudentGoalsSection } from '../../../shared/contracts/goals.ts';
import { call, upload } from '../../lib/api.ts';
import { EvidenceAdder } from '../../modules/goals/EvidenceAdder.tsx';
import { EvidenceView, goalText } from '../../modules/goals/shared.tsx';
import { IconTrash } from '../../ui/icons.tsx';
import { InlineConfirmButton } from '../../ui/InlineConfirm.tsx';
import { startersOf, useSaveCheck, useStudentRun } from '../common.tsx';
import { SentenceStarters } from '../SentenceStarters.tsx';
import type { ScreenProps } from '../sections.tsx';
import { FULL_VIEW } from '../../../shared/studentPage.ts';
import '../simple/simple.css';

export function ShowMyWork({ data, subjectId, media, nav, go, finish, view = FULL_VIEW }: ScreenProps<StudentGoalsSection>) {
  const { t, locale } = useI18n();
  const run = useStudentRun();
  const check = useSaveCheck(data);
  const live = data.goals.filter((g) => g.status !== 'archived');
  const simple = view.layout === 'simple';
  // Simple: with one goal the work is for that goal (no goal step).
  const only = simple && live.length === 1 ? live[0]! : null;
  return (
    <div className="cc-stack">
      {data.canWrite ? (
        <EvidenceAdder
          layout="steps"
          step={nav.step}
          onStep={(n, replace) => go({ screen: 'showMyWork', subject: subjectId, step: n }, { replace })}
          onDone={(goalId) =>
            simple
              ? finish({ screen: 'home', subject: subjectId }, t(goalId ? 'student.goals.workAdded' : 'student.work.saved'), { card: true })
              : finish({ screen: 'showMyWork', subject: subjectId }, t('student.work.saved'))
          }
          idPrefix={`evidence-${subjectId}`}
          goals={only ? [] : live.map((g) => ({ id: g.id, label: goalText(g, locale) }))}
          {...(only ? { fixedGoal: { id: only.id, label: goalText(only, locale) } } : {})}
          {...(simple ? { simple: true, ways: view.ways ?? [] } : {})}
          media={media}
          upload={(kind, file, name, onProgress) => upload(G.studentUploadFile, { kind }, file, name, onProgress)}
          add={(input) => call(G.studentAddEvidence, { subjectId, ...input })}
          // The "Saved" line on the first step says it (D-270); no toast on top of it.
          run={(fn, _success, retry) => run(fn, undefined, retry)}
          check={check}
          starters={({ kind, goalId, value, onChange, target }) => (
            <SentenceStarters starters={startersOf(data, kind, locale, live.find((g) => g.id === goalId)?.category.id ?? null)} value={value} onChange={onChange} target={target} />
          )}
        />
      ) : (
        <p className="cc-card cc-muted" data-cc-solid="">{t('student.readOnly')}</p>
      )}
      {nav.step <= 1 ? (
        <section className="cc-stack" aria-labelledby={`my-work-${subjectId}`} data-cc-solid="">
          <h2 id={`my-work-${subjectId}`} className="cc-h2">
            {t('student.work.mine')}
          </h2>
          {data.evidence.length === 0 ? <p className="cc-muted">{t('student.work.none')}</p> : null}
          <ul className="cc-stack" data-testid="student-evidence">
            {data.evidence.map((e) => (
              <EvidenceView
                key={e.id}
                item={e}
                fileUrl={G.studentFileUrl}
                actions={
                  data.canWrite && e.authorType === 'student' ? (
                    <div>
                      <InlineConfirmButton
                        size="small"
                        variant="ghost"
                        message={t('student.confirm.delete')}
                        confirmLabel={t('student.confirm.yes')}
                        cancelLabel={t('student.confirm.no')}
                        onConfirm={() => void run(() => call(G.studentDeleteEvidence, { evidenceId: e.id }), t('student.toast.deleted'))}
                      >
                        <IconTrash />
                        {t('student.delete')}
                      </InlineConfirmButton>
                    </div>
                  ) : null
                }
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
