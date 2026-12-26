/**
 * Render the production mail composers with fictional data and capture the review matrix.
 * Run with node scripts/email-previews.ts --out <dir> (requires Playwright Chromium).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { authEmail } from '../src/server/lib/authEmail.ts';
import { emailLinks } from '../src/server/lib/emails.ts';
import { digestMail } from '../src/server/modules/notifications/digest.ts';
import { lessonAutoEndedMail } from '../src/server/modules/notifications/lessonEmails.ts';
import { signInSummaryMail } from '../src/server/modules/notifications/signInSummary.ts';

const [, , flag, directory] = process.argv;
if (flag !== '--out' || !directory || process.argv.length !== 4) throw new Error('Usage: node scripts/email-previews.ts --out <dir>');
const out = path.resolve(directory);
await mkdir(out, { recursive: true });

const origin = 'https://school.example.org';
// Footer links of the optional emails (S56i, D-352), signed with a preview-only pepper for a fictional account.
const previewConfig = { SECRET_PEPPER: 'preview-only-pepper-not-a-secret', origins: { main: origin } } as const;
const PREVIEW_USER = '00000000-0000-7000-8000-000000000001';
const teacherLinks = (kind: 'digest' | 'lessonAutoEnded') => emailLinks(previewConfig, PREVIEW_USER, 'teacher', kind);
const variants = [600, 375].flatMap((width) => (['light', 'dark'] as const).map((colorScheme) => ({ width, colorScheme, label: `${width}-${colorScheme}` })));
const header = [
  '# Class Compass email previews',
  '',
  'Fictional examples rendered with the application templates. The screenshots show Chromium in light and dark mode.',
  '',
  `| Email | HTML | ${variants.map((v) => v.label.replace('-', ' ')).join(' | ')} |`,
  `| ${Array.from({ length: variants.length + 2 }, () => '---').join(' | ')} |`,
];
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const rows: string[] = [];
  for (const locale of ['en', 'tr'] as const) {
    const teacher = { locale, displayName: locale === 'en' ? 'Mira Willow' : 'Miray Uslu', role: 'teacher' as const };
    const admin = { ...teacher, role: 'admin' as const };
    const code = '123456';
    const signInLink = `${origin}/signin-link#token=preview-only`;
    const startedAt = Date.UTC(2026, 11, 3, 1, 49);
    const mail = {
      'unfinished-lesson': lessonAutoEndedMail(origin, locale, {
        lessonId: 'fictional-lesson',
        classLabel: locale === 'en' ? '4-C · English' : '4-C · İngilizce',
        startedAt, endedAt: startedAt, until: Date.UTC(2026, 11, 4, 21), timezone: 'Europe/Istanbul',
        missing: ['email.lesson.step.secretReveal', 'email.lesson.step.assistant', 'email.lesson.step.goal', 'email.lesson.step.reflection'],
      }, teacherLinks('lessonAutoEnded')),
      'password-reset': authEmail(origin, teacher, { kind: 'reset', link: `${origin}/reset-password#token=preview-only` }),
      invite: authEmail(origin, teacher, { kind: 'invite', login: 'mira@example.org', link: `${origin}/invite#token=preview-only` }),
      'sign-in': authEmail(origin, teacher, { kind: 'signin', link: signInLink, code }),
      'sign-in-shared-address': authEmail(origin, teacher, { kind: 'signin', link: signInLink, code, choose: true }),
      'confirm-sign-in-method': authEmail(origin, teacher, { kind: 'methodcode', code }),
      'confirm-password-policy': authEmail(origin, admin, { kind: 'policycode', code }),
      'confirm-email-address': authEmail(origin, teacher, { kind: 'emailchange', code }),
      'email-address-changed': authEmail(origin, teacher, { kind: 'emailchanged' }),
      'daily-digest': digestMail(locale, teacher.displayName, {
        total: 5, byCategory: { goalCreated: 2, evidenceText: 3 }, byStudent: [], covered: [],
      }, false, origin, teacherLinks('digest')),
      'admin-sign-in-summary': signInSummaryMail(locale, {
        total: 4, counts: { password: 3, pinPause: 1 },
        window: { from: Date.UTC(2026, 11, 2, 4), to: Date.UTC(2026, 11, 3, 4) }, timezone: 'Europe/Istanbul',
      }, origin, emailLinks(previewConfig, PREVIEW_USER, 'admin', 'signInSummary')),
    };
    for (const [kind, message] of Object.entries(mail)) {
      const base = `${kind}-${locale}`;
      const htmlFile = path.join(out, `${base}.html`);
      await writeFile(htmlFile, message.html, 'utf8');
      await page.goto(pathToFileURL(htmlFile).href);
      for (const { width, colorScheme, label } of variants) {
        await page.setViewportSize({ width, height: 360 });
        await page.emulateMedia({ colorScheme });
        const fit = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
        if (!fit) throw new Error(`${base} overflows at ${width}px in ${colorScheme} mode`);
        await page.screenshot({ path: path.join(out, `${base}-${label}.png`), fullPage: true });
      }
      rows.push(`| ${kind} (${locale.toUpperCase()}) | [HTML](${base}.html) | ${variants.map((v) => `[PNG](${base}-${v.label}.png)`).join(' | ')} |`);
    }
  }
  await writeFile(path.join(out, 'index.md'), [...header, ...rows, ''].join('\n'), 'utf8');
} finally {
  await browser.close();
}
