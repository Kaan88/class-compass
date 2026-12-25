/**
 * D-357: a teacher signs in on a classroom screen with a signed-in phone. Two browsers: the screen
 * (1536 × 703, a common classroom laptop's window) and a phone. The QR code is read from the screen's
 * picture, as a camera would. The yes, the no, a code of another screen, a code that ran out, a phone that
 * must sign in first, a device in classroom mode and an administrator. The school's switch is put back off.
 * With PHONE_SHOTS_DIR set the main screens are also saved there. Fictional demo accounts only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test, type Browser, type Page } from '@playwright/test';
import jsQRImport from 'jsqr';
import { en, tr } from '../tests/messages.ts';
import { api, ensurePin, login, PASSWORD, PIN, submitSignIn } from './helpers.ts';

type Decode = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;
// jsqr is a CommonJS bundle: its default export is the decoder at runtime, typed as a namespace under NodeNext.
const jsQR = ((jsQRImport as unknown as { default?: Decode }).default ?? jsQRImport) as unknown as Decode;

const CLOCK = process.env.CC_TEST_CLOCK_FILE ?? path.join(os.tmpdir(), `cc-e2e-clock-${process.env.E2E_PORT}`);
const SHOTS = process.env.PHONE_SHOTS_DIR;
const PHONE_FIELD = /^(Your PIN|PIN kodunuz)/u;

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true, scale: 'css' });
};
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
async function axe(page: Page) {
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}
/** Nothing is cut off or needs a scroll sideways; `whole`: nor downwards. */
async function fits(page: Page, whole = false) {
  const over = await page.evaluate(() => ({ x: document.documentElement.scrollWidth - innerWidth, y: document.documentElement.scrollHeight - innerHeight }));
  expect(over.x).toBeLessThanOrEqual(0);
  if (whole) expect(over.y).toBeLessThanOrEqual(0);
}

async function newScreen(browser: Browser, locale = 'en-GB'): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1536, height: 703 }, locale });
  return context.newPage();
}
async function newPhone(browser: Browser, locale = 'en-GB'): Promise<Page> {
  const context = await browser.newContext({ ...devices['Pixel 7'], locale });
  return context.newPage();
}
/** Opens the QR code on the screen and reads its address from the picture. */
async function showCode(screen: Page, m: Record<'phone.signIn' | 'phone.newCode', string> = en) {
  if (!screen.url().includes('/login')) await screen.goto('/login');
  await screen.getByRole('button', { name: new RegExp(`^(${m['phone.signIn']}|${m['phone.newCode']})$`, 'u') }).click();
  return readCode(screen);
}
async function readCode(screen: Page) {
  const code = (await screen.getByTestId('phone-code').innerText()).trim();
  await settled(screen);
  const png = (await screen.locator('.cc-phone-signin .cc-qr').screenshot()).toString('base64');
  const raster = await screen.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return { data: [...g.getImageData(0, 0, c.width, c.height).data], w: c.width, h: c.height };
  }, png);
  const url = jsQR(Uint8ClampedArray.from(raster.data), raster.w, raster.h)?.data;
  expect(url, 'a camera can read the code').toMatch(/^http:\/\/127\.0\.0\.1:\d+\/approve-screen#t=[A-Za-z0-9_-]{22}$/u);
  return { code, url: url! };
}
async function sayYes(phone: Page, m: typeof en | typeof tr = en) {
  await phone.getByRole('checkbox').check();
  await phone.getByLabel(PHONE_FIELD).fill(PIN);
  await phone.getByRole('button', { name: m['phone.yes'] }).click();
}
const signedOut = async (page: Page) => expect((await api(page, 'GET', '/api/auth/me')).status).toBe(401);

let admin: Page;
test.beforeAll(async ({ browser }) => {
  admin = await (await browser.newContext()).newPage();
  await login(admin, 'admin');
  const teacher = await (await browser.newContext()).newPage();
  await login(teacher, 'english');
  await ensurePin(teacher);
  await teacher.context().close();
});
test.afterAll(async () => {
  fs.writeFileSync(CLOCK, '0');
  await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: false });
  await admin.context().close();
});

test('an administrator switches it on; until then the sign-in page does not offer it', async ({ browser }) => {
  const screen = await newScreen(browser);
  try {
    await screen.goto('/login');
    await expect(screen.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(screen.getByRole('button', { name: en['phone.signIn'] })).toHaveCount(0);
    expect((await api(screen, 'POST', '/api/auth/phone/start', {})).status).toBe(404);
    await admin.goto('/admin/users');
    const section = admin.getByTestId('phone-signin-policy');
    await section.getByText(en['users.phoneSwitch']).click();
    await expect(admin.getByText(en['users.phoneChangedOn'])).toBeVisible();
    await expect(section.getByRole('switch')).toBeChecked();
    await screen.reload();
    await expect(screen.getByRole('button', { name: en['phone.signIn'] })).toBeVisible();
  } finally {
    await screen.context().close();
  }
});

for (const [lang, m, locale] of [['en', en, 'en-GB'], ['tr', tr, 'tr-TR']] as const) {
  test(`yes: the phone signs in first, shows the screen’s characters, and the screen opens the teacher’s home (${lang})`, async ({ browser }) => {
    await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
    const screen = await newScreen(browser, locale);
    const phone = await newPhone(browser, locale);
    const requested: string[] = [];
    phone.on('request', (r) => requested.push(r.url()));
    try {
      await screen.goto('/login');
      const shown = await showCode(screen, m);
      await fits(screen, true);
      await axe(screen);
      // Big enough for the middle of a classroom: at 1536 × 703 the characters are over 4 rem high and the code over 350 px wide.
      expect((await screen.locator('.cc-phone-signin .cc-qr').boundingBox())!.width).toBeGreaterThan(350);
      expect(Number.parseFloat(await screen.getByTestId('phone-code').evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThan(64);
      await shot(screen, `screen-code-${lang}`);

      // The phone is not signed in: the usual sign-in, without the token in its address, then back here.
      await phone.goto(shown.url);
      await expect(phone).toHaveURL(/\/login\?next=%2Fapprove-screen$/u);
      // The phone does not offer itself to itself.
      await expect(phone.getByRole('button', { name: m['phone.signIn'] })).toHaveCount(0);
      await phone.getByLabel(/^(Username|Kullanıcı adı)$/u).fill('english');
      await phone.getByLabel(/^(Password|Şifre)$/u).fill(PASSWORD);
      await submitSignIn(phone);
      await expect(phone).toHaveURL(/\/approve-screen$/u);
      if (lang === 'tr') {
        await api(phone, 'PATCH', '/api/auth/preferences', { locale: 'tr' });
        await phone.reload();
      }
      await expect(phone.getByTestId('phone-code')).toHaveText(shown.code);
      await expect(phone.getByRole('button', { name: m['phone.yes'] })).toBeDisabled();
      await fits(phone);
      await axe(phone);
      await shot(phone, `phone-ask-${lang}`);
      // Opened, and nothing more: the screen still waits.
      await signedOut(screen);

      await sayYes(phone, m);
      await expect(phone.getByTestId('approve-done')).toBeVisible();
      await axe(phone);
      await shot(phone, `phone-approved-${lang}`);
      await expect(screen).toHaveURL(/\/teacher$/u);
      expect((await api(screen, 'GET', '/api/auth/me')).body.role).toBe('teacher');
      // The token was in no address that reached the server.
      const token = shown.url.split('#t=')[1]!;
      expect(requested.filter((u) => u.includes(token) && !u.includes('#'))).toEqual([]);
      expect(await phone.evaluate(() => sessionStorage.length + Number(location.hash.length > 0))).toBe(0);

      // Listed on the phone by its name, and signed out from there.
      await phone.goto('/teacher/profile');
      const row = phone.getByTestId('session-row').filter({ hasText: m['sessions.method.phone'] }).first();
      await expect(row).toBeVisible();
      await row.getByRole('button').click();
      await expect(phone.getByText(m['sessions.signedOut'])).toBeVisible();
      await signedOut(screen);
    } finally {
      await api(phone, 'PATCH', '/api/auth/preferences', { locale: 'en' });
      await screen.context().close();
      await phone.context().close();
    }
  });
}

test('no, a code that ran out, and the code of another screen: nobody is signed in and the screen offers a new code', async ({ browser }) => {
  await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
  const screen = await newScreen(browser);
  const other = await newScreen(browser);
  const phone = await newPhone(browser);
  try {
    await login(phone, 'english');
    // No.
    await screen.goto('/login');
    const first = await showCode(screen);
    await phone.goto(first.url);
    await phone.getByRole('button', { name: en['phone.no'], exact: true }).click();
    await expect(phone.getByTestId('approve-refused')).toBeVisible();
    await expect(screen.getByText(en['phone.denied'])).toBeVisible();
    await expect(screen.getByTestId('phone-code')).toHaveCount(0);
    await expect(screen.getByRole('button', { name: en['phone.newCode'] })).toBeFocused();
    await axe(screen);
    await shot(screen, 'screen-denied-en');
    await signedOut(screen);

    // A swapped code: the phone shows the other screen's characters, not this one's; the teacher says no.
    const mine = await showCode(screen);
    expect(mine.code).not.toBe(first.code);
    await other.goto('/login');
    const theirs = await showCode(other);
    await phone.goto(theirs.url);
    await expect(phone.getByTestId('phone-code')).toHaveText(theirs.code);
    expect(theirs.code).not.toBe(mine.code);
    // The characters of the teacher's own screen do not open the other one, even with the right PIN.
    const wrong = await api(phone, 'POST', '/api/auth/phone/approve', { token: theirs.url.split('#t=')[1], code: mine.code, pin: PIN });
    expect([wrong.status, wrong.body.error.details.reason]).toEqual([401, 'PHONE_SIGN_IN_INVALID']);
    await expect(other.getByText(en['phone.denied'])).toBeVisible();
    await signedOut(other);
    await signedOut(screen);
    // The page that still asks about it learns that it is over.
    await sayYes(phone);
    await expect(phone.getByTestId('approve-stopped')).toContainText(en['phone.gone']);

    // Two minutes later the code of this screen is over too, on both sides.
    await expect(screen.getByTestId('phone-code')).toHaveText(mine.code);
    fs.writeFileSync(CLOCK, String(2 * 60_000 + 1000));
    await expect(screen.getByText(en['phone.expired'])).toBeVisible();
    await expect(screen.getByTestId('phone-code')).toHaveCount(0);
    await phone.goto(mine.url);
    await expect(phone.getByTestId('approve-stopped')).toContainText(en['phone.gone']);
    await fits(phone);
    await signedOut(screen);

    // And the next one works.
    const last = await showCode(screen);
    await phone.goto(last.url);
    await sayYes(phone);
    await expect(screen).toHaveURL(/\/teacher$/u);
  } finally {
    fs.writeFileSync(CLOCK, '0');
    await screen.context().close();
    await other.context().close();
    await phone.context().close();
  }
});

test('a device in classroom mode and an administrator are told why they cannot approve', async ({ browser }) => {
  await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
  const screen = await newScreen(browser);
  const phone = await newPhone(browser);
  const office = await newPhone(browser);
  try {
    await screen.goto('/login');
    const shown = await showCode(screen);
    await login(phone, 'english');
    expect((await api(phone, 'POST', '/api/classroom/enter', {})).status).toBe(200);
    await phone.goto(shown.url);
    await expect(phone.getByText(en['phone.classroomMode'])).toBeVisible();
    await expect(phone.getByRole('button', { name: en['phone.yes'] })).toHaveCount(0);
    await login(office, 'admin');
    await office.goto(shown.url);
    await expect(office.getByTestId('approve-admin')).toBeVisible();
    await fits(office);
    await axe(office);
    await shot(office, 'phone-administrator-en');
    // Nobody answered: the screen still shows its code.
    await expect(screen.getByTestId('phone-code')).toHaveText(shown.code);
    await signedOut(screen);
  } finally {
    await screen.context().close();
    await phone.context().close();
    await office.context().close();
  }
});
