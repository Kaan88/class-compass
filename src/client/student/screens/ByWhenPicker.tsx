/**
 * "By when?" on the child's own open goal (S48, D-284): one tap sets the day (in a week, in two weeks,
 * in a month, counted from today on this device); Full also offers a day picker with Save, and a day
 * that is set can be taken away ("No day"). The server checks the day again (today to a year ahead, the
 * class's calendar). A Save with no day chosen says so instead of doing nothing (D-267). Loaded only when
 * a child opens it (a lazy chunk, budget D-151).
 */
import { useRef, useState } from 'react';
import { addDaysIso, addMonthIso, localToday } from '../../../shared/byWhen.ts';
import { useI18n } from '../../lib/i18n.tsx';
import { Button } from '../../ui/Button.tsx';
import { TextField } from '../../ui/Fields.tsx';
import { IconCalendar, IconCheck, IconX } from '../../ui/icons.tsx';

export interface ByWhenPickerProps {
  /** The day set now, or null. */
  current: string | null;
  /** Simple: the quick choices only (no day picker). */
  simple: boolean;
  /** Sends the day (null takes it away); resolves true when it was saved. */
  onSave: (day: string | null) => Promise<boolean>;
  onCancel: () => void;
}

export default function ByWhenPicker({ current, simple, onSave, onCancel }: ByWhenPickerProps) {
  const { t } = useI18n();
  const today = localToday();
  const [day, setDay] = useState(current ?? '');
  const [hint, setHint] = useState<string>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const focusBox = () => box.current?.querySelector('input')?.focus();
  const send = async (value: string | null) => {
    if (busy) return;
    setBusy(true);
    try {
      await onSave(value);
    } finally {
      setBusy(false);
    }
  };
  const saveTyped = () => {
    // No day yet: say what is missing where the child looks (no dead button, D-267).
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(day)) {
      setHint(t('student.byWhen.pickFirst'));
      focusBox();
      return;
    }
    if (day < today) {
      setHint(t('error.DATE_IN_PAST'));
      focusBox();
      return;
    }
    void send(day);
  };
  const quick: Array<[string, string]> = [
    [t('student.byWhen.week'), addDaysIso(today, 7)],
    [t('student.byWhen.twoWeeks'), addDaysIso(today, 14)],
    [t('student.byWhen.month'), addMonthIso(today)],
  ];
  return (
    <section className="cc-card cc-stack cc-student-bywhen-pick" aria-labelledby="student-bywhen-q" data-testid="student-bywhen-picker" aria-busy={busy || undefined} data-cc-solid="">
      <h2 id="student-bywhen-q" className="cc-h2">
        {t('student.byWhen.question')}
      </h2>
      <div className="cc-student-bywhen-pick__quick">
        {quick.map(([label, value]) => (
          <Button key={label} size="big" onPress={() => void send(value)}>
            <IconCalendar />
            {label}
          </Button>
        ))}
      </div>
      {simple ? null : (
        <div className="cc-stack" ref={box}>
          <TextField
            label={t('student.byWhen.pick')}
            type="date"
            value={day}
            onChange={(v) => {
              setDay(v);
              setHint(undefined);
            }}
            errorMessage={hint}
          />
          <Button variant="primary" onPress={saveTyped}>
            <IconCheck />
            {t('student.byWhen.save')}
          </Button>
        </div>
      )}
      <div className="cc-row">
        {current ? (
          <Button variant="ghost" onPress={() => void send(null)}>
            <IconX />
            {t('student.byWhen.remove')}
          </Button>
        ) : null}
        <Button variant="ghost" onPress={onCancel}>
          {t('student.byWhen.cancel')}
        </Button>
      </div>
    </section>
  );
}
