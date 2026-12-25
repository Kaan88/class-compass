/**
 * D-357: a teacher signs in on a classroom screen with a signed-in phone. Two browsers: the screen
 * (1536 × 703, a common classroom laptop's window) and a phone. The QR code is read from the screen's
 * picture, as a camera would. The yes, the no, a code of another screen, a code that ran out, a phone that
 * must sign in first, a device in classroom mode and an administrator; a screen that is not the teacher's and
 * tries to sign the teacher's phone out and to add an AI connection, and an answer that is cut off on its way to the screen. The school's switch is put back off.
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

const shot = async (page: Page, name: string, fullPage = true) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage, scale: 'css' });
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
      // The button is in the window of a classroom laptop without scrolling, whole, like the main button above it.
      await expect(screen.getByRole('button', { name: m['phone.signIn'] })).toBeInViewport({ ratio: 1 });
      await shot(screen, `screen-login-${lang}`, false);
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
      await expect(phone.getByTestId('signin-for-screen')).toHaveText(m['phone.signInFirst']);
      await fits(phone);
      await shot(phone, `phone-login-${lang}`);
      await phone.getByLabel(/^(Username|Kullanıcı adı)$/u).fill('english');
      await phone.getByLabel(/^(Password|Şifre)$/u).fill(PASSWORD);
      await submitSignIn(phone);
      await expect(phone).toHaveURL(/\/approve-screen$/u);
      if (lang === 'tr') {
        await api(phone, 'PATCH', '/api/auth/preferences', { locale: 'tr' });
        await phone.reload();
      }
      await expect(phone.getByTestId('phone-code')).toHaveText(shown.code);
      await fits(phone);
      await axe(phone);
      await shot(phone, `phone-ask-${lang}`);
      // Yes without the tick: the page says what is missing and goes there.
      await phone.getByRole('button', { name: m['phone.yes'] }).click();
      await expect(phone.getByText(m['phone.tickFirst'].replace('{code}', shown.code))).toBeVisible();
      await expect(phone.getByRole('checkbox')).toBeFocused();
      await axe(phone);
      await shot(phone, `phone-tick-first-${lang}`);
      // Opened, and nothing more: the screen still waits.
      await signedOut(screen);

      await sayYes(phone, m);
      await expect(phone.getByTestId('approve-done')).toBeVisible();
      await expect(screen).toHaveURL(/\/teacher$/u);
      await expect(phone.getByText(m['phone.screenSignedIn'])).toBeVisible();
      await fits(phone);
      await axe(phone);
      await shot(phone, `phone-approved-${lang}`);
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

for (const [lang, m, locale] of [['en', en, 'en-GB'], ['tr', tr, 'tr-TR']] as const) {
  test(`"Not my screen" on the phone signs exactly that screen out (${lang})`, async ({ browser }) => {
    await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
    const screen = await newScreen(browser, locale);
    const phone = await newPhone(browser, locale);
    try {
      await login(phone, 'english');
      await api(phone, 'PATCH', '/api/auth/preferences', { locale: lang });
      const shown = await showCode(screen, m);
      await phone.goto(shown.url);
      await sayYes(phone, m);
      await expect(phone.getByText(m['phone.screenSignedIn'])).toBeVisible();
      expect((await api(screen, 'GET', '/api/auth/me')).status).toBe(200);
      await phone.getByRole('button', { name: m['phone.undo'] }).click();
      await expect(phone.getByText(m['phone.signedOut'])).toBeVisible();
      await expect(phone.getByRole('button', { name: m['phone.undo'] })).toHaveCount(0);
      await fits(phone);
      await axe(phone);
      await shot(phone, `phone-undone-${lang}`);
      await signedOut(screen);
      expect((await api(phone, 'GET', '/api/auth/me')).status).toBe(200);
    } finally {
      await api(phone, 'PATCH', '/api/auth/preferences', { locale: 'en' });
      await screen.context().close();
      await phone.context().close();
    }
  });
}

test('a screen won by a relayed code cannot sign the teacher out, and the teacher ends it from the phone (N1)', async ({ browser }) => {
  await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
  const attacker = await newScreen(browser);
  const phone = await newPhone(browser);
  try {
    await login(phone, 'english');
    const shown = await showCode(attacker);
    await phone.goto(shown.url);
    await sayYes(phone);
    await expect(phone.getByText(en['phone.screenSignedIn'])).toBeVisible();

    // The attacker goes for the teacher's phone: without the PIN nothing happens, by the page or by the API.
    await attacker.goto('/teacher/profile');
    const section = attacker.getByTestId('sessions');
    const mine = (await api(attacker, 'GET', '/api/auth/sessions')).body as { proof: string; sessions: Array<{ id: string; current: boolean }> };
    expect(mine.proof).toBe('pin');
    const bare = await api(attacker, 'POST', '/api/auth/sessions/end-others', { currentSessionId: mine.sessions.find((s) => s.current)!.id });
    expect([bare.status, bare.body.error.details.reason]).toEqual([400, 'PHONE_PIN_NEEDED']);
    await section.getByRole('button', { name: en['sessions.signOutOthers'] }).click();
    const dialog = attacker.getByRole('dialog');
    await dialog.getByLabel(PHONE_FIELD).fill('0000');
    await dialog.getByRole('button', { name: en['sessions.signOutOthers'] }).click();
    await expect(dialog.getByText(new RegExp(`^${en['pin.wrong']}`, 'u'))).toBeVisible();
    await expect(dialog.getByLabel(PHONE_FIELD)).toBeFocused();
    await axe(attacker);
    await fits(attacker);
    await shot(attacker, 'screen-sign-out-others-en', false);
    await dialog.getByRole('button', { name: en['common.cancel'] }).click();
    // One device asks as well.
    await section.getByRole('button', { name: /^Sign out / }).first().click();
    await expect(attacker.getByRole('dialog').getByLabel(PHONE_FIELD)).toBeVisible();
    expect((await api(phone, 'GET', '/api/auth/me')).status).toBe(200);
    await attacker.getByRole('dialog').getByRole('button', { name: en['common.cancel'] }).click();

    // Nor does it leave an AI connection behind, which would stay and receive the teacher's chats.
    await api(admin, 'PUT', '/api/admin/ai-connection-settings', { teacherConnectionsAllowed: true });
    await attacker.reload();
    await attacker.getByTestId('ai-own-connections').getByTestId('ai-conn-add').click();
    const form = attacker.getByTestId('ai-conn-dialog');
    await form.getByLabel(/^Name/u).fill('Somebody else’s account');
    await form.getByLabel(/^API key/u).fill('sk-fake-somebody-else');
    await form.getByLabel(/Models, one per line/u).fill('fake-model');
    await form.getByTestId('ai-conn-kvkk').check();
    await form.getByLabel(PHONE_FIELD).fill('0000');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByText(new RegExp(`^${en['pin.wrong']}`, 'u'))).toBeVisible();
    await expect(form.getByLabel(PHONE_FIELD)).toBeFocused();
    // The buttons stay at the bottom of a long form: the message must not lie under them.
    const covered = () => form.getByRole('alert').evaluate((e) => {
      const r = e.getBoundingClientRect();
      return [r.top + 2, r.bottom - 2].some((y) => !e.contains(document.elementFromPoint(r.left + r.width / 2, y)));
    });
    await expect.poll(covered).toBe(false);
    await axe(attacker);
    await fits(attacker);
    await shot(attacker, 'screen-ai-connection-en', false);
    expect((await api(attacker, 'GET', '/api/teacher/ai-connections')).body).toMatchObject({ proof: 'pin', connections: [] });

    // The teacher's way back is still there.
    await phone.getByRole('button', { name: en['phone.undo'] }).click();
    await expect(phone.getByText(en['phone.signedOut'])).toBeVisible();
    await signedOut(attacker);
  } finally {
    await api(admin, 'PUT', '/api/admin/ai-connection-settings', { teacherConnectionsAllowed: false });
    await attacker.context().close();
    await phone.context().close();
  }
});

for (const [lang, m, locale] of [['en', en, 'en-GB'], ['tr', tr, 'tr-TR']] as const) {
  test(`the phone was signed out after its yes: it says that the screen may still be signed in, through the sign-in, and one press opens the list (N1, ${lang})`, async ({ browser }) => {
    await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
    const attacker = await newScreen(browser, locale);
    const phone = await newPhone(browser, locale);
    try {
      await login(phone, 'english');
      await api(phone, 'PATCH', '/api/auth/preferences', { locale: lang });
      const shown = await showCode(attacker, m);
      await phone.goto(shown.url);
      await sayYes(phone, m);
      await expect(phone.getByText(m['phone.screenSignedIn'])).toBeVisible();
      // Somebody who also saw the PIN signs the phone out.
      const mine = (await api(attacker, 'GET', '/api/auth/sessions')).body.sessions as Array<{ id: string; current: boolean }>;
      expect((await api(attacker, 'POST', '/api/auth/sessions/end-others', { currentSessionId: mine.find((s) => s.current)!.id, pin: PIN })).status).toBe(200);
      await signedOut(phone);

      await phone.getByRole('button', { name: m['phone.undo'] }).click();
      await expect(phone).toHaveURL(/\/login\?next=%2Fapprove-screen$/u);
      await expect(phone.getByTestId('signin-screen-left')).toContainText(m['phone.maybeSignedIn']);
      await fits(phone);
      await axe(phone);
      await shot(phone, `phone-left-login-${lang}`);
      await phone.getByLabel(/^(Username|Kullanıcı adı)$/u).fill('english');
      await phone.getByLabel(/^(Password|Şifre)$/u).fill(PASSWORD);
      await submitSignIn(phone);
      await expect(phone.getByTestId('approve-left')).toContainText(m['phone.maybeSignedIn']);
      await fits(phone);
      await axe(phone);
      await shot(phone, `phone-left-${lang}`);

      // One press: the list, in view, with the screen in it.
      await phone.getByRole('link', { name: m['phone.openSessions'] }).click();
      const heading = phone.getByRole('heading', { name: m['sessions.title'] });
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport({ ratio: 1 });
      await shot(phone, `phone-left-list-${lang}`, false);
      expect((await api(attacker, 'GET', '/api/auth/me')).status).toBe(200);
      await phone.getByTestId('session-row').filter({ hasText: m['sessions.method.phone'] }).first().getByRole('button').click();
      await expect(phone.getByText(m['sessions.signedOut'])).toBeVisible();
      await signedOut(attacker);
    } finally {
      await api(phone, 'PATCH', '/api/auth/preferences', { locale: 'en' });
      await attacker.context().close();
      await phone.context().close();
    }
  });
}

test('the answer with the session is cut off on the way: the screen finds out that it is signed in (N2)', async ({ browser }) => {
  await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
  const screen = await newScreen(browser);
  const phone = await newPhone(browser);
  try {
    await login(phone, 'english');
    const shown = await showCode(screen);
    let cut = 0;
    await screen.route('**/api/auth/phone/collect', async (route) => {
      const response = await route.fetch();
      if (!(await response.text()).includes('signed_in')) return route.fulfill({ response });
      cut += 1;
      return route.fulfill({ response, body: '{"status":"sig' });
    });
    await phone.goto(shown.url);
    await sayYes(phone);
    await expect(screen).toHaveURL(/\/teacher$/u);
    expect(cut).toBe(1);
    expect((await api(screen, 'GET', '/api/auth/me')).status).toBe(200);
    await expect(phone.getByText(en['phone.screenSignedIn'])).toBeVisible();
  } finally {
    await screen.context().close();
    await phone.context().close();
  }
});

test('a lost connection: the screen says so and goes on, and the phone offers to try again in the app’s language', async ({ browser }) => {
  await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
  const screen = await newScreen(browser, 'tr-TR');
  const phone = await newPhone(browser);
  try {
    const shown = await showCode(screen, tr);
    await screen.route('**/api/auth/phone/collect', (r) => r.abort());
    await expect(screen.getByText(tr['phone.lost'])).toBeVisible();
    await fits(screen, true);
    await axe(screen);
    await shot(screen, 'screen-lost-tr');
    await screen.unroute('**/api/auth/phone/collect');
    await expect(screen.getByText(tr['phone.waiting'])).toBeVisible();

    await login(phone, 'english');
    // Not even the check of the session gets through.
    await phone.route('**/api/auth/me', (r) => r.abort());
    await phone.goto(shown.url);
    await expect(phone.getByText(en['phone.notOpened'])).toBeVisible();
    await expect(phone.getByText('Something went wrong')).toHaveCount(0);
    await fits(phone);
    await shot(phone, 'phone-not-opened-en');
    await phone.unroute('**/api/auth/me');
    await phone.getByRole('button', { name: en['phone.tryAgain'] }).click();
    await expect(phone.getByTestId('phone-code')).toHaveText(shown.code);
  } finally {
    await screen.context().close();
    await phone.context().close();
  }
});

test('large text and narrow windows: the characters stay on one line, the box keeps its size, and a computer keeps the button', async ({ browser }) => {
  await api(admin, 'PUT', '/api/admin/sign-in-policy/phone', { enabled: true });
  // Both projects are touch boards; this computer has a mouse.
  const screen = await (await browser.newContext({ hasTouch: false, isMobile: false, locale: 'en-GB' })).newPage();
  const phone = await newPhone(browser);
  try {
    // 640 px wide with a mouse is a laptop at a high zoom, not a phone.
    for (const width of [640, 768, 1536]) {
      await screen.setViewportSize({ width, height: 703 });
      await screen.goto('/login');
      await expect(screen.getByRole('button', { name: en['phone.signIn'] })).toBeVisible();
    }
    const shown = await showCode(screen);
    await login(phone, 'english');
    // Twice the app's own size, which is not the browser's 16 px.
    const large = async (page: Page) => page.addStyleTag({ content: `html { font-size: ${2 * (await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize)))}px !important; }` });
    /** One line, inside its card. */
    const oneLine = async (page: Page) => {
      const code = await page.getByTestId('phone-code').evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const card = el.closest('.cc-card')!.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return { lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size, inside: box.left >= card.left && box.right <= card.right, cut: el.scrollWidth - el.clientWidth, high: Number.parseFloat(getComputedStyle(el).fontSize) };
      });
      expect(code).toMatchObject({ lines: 1, inside: true });
      expect(code.cut).toBeLessThanOrEqual(0);
      return code.high;
    };
    for (const width of [360, 390]) {
      await phone.setViewportSize({ width, height: 800 });
      // The same address again would keep the document, and with it the larger text of the width before.
      await phone.goto('about:blank');
      await phone.goto(shown.url);
      await expect(phone.getByTestId('phone-code')).toHaveText(shown.code);
      const box = phone.getByRole('checkbox');
      expect(await oneLine(phone)).toBeGreaterThanOrEqual(47);
      const normal = (await box.boundingBox())!.width;
      await large(phone);
      expect(await oneLine(phone)).toBeGreaterThanOrEqual(47);
      // The box grows with the text instead of shrinking to 13 px.
      expect((await box.boundingBox())!.width).toBeGreaterThanOrEqual(1.9 * normal);
      expect(normal).toBeGreaterThanOrEqual(19);
      await phone.getByTestId('phone-code').scrollIntoViewIfNeeded();
      await shot(phone, `phone-large-text-${width}-en`, false);
      await box.scrollIntoViewIfNeeded();
      await shot(phone, `phone-large-text-${width}-box-en`, false);
    }
    await large(screen);
    await oneLine(screen);
    await screen.setViewportSize({ width: 768, height: 703 });
    await oneLine(screen);
  } finally {
    await screen.context().close();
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
