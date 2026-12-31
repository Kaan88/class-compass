import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { eq } from 'drizzle-orm';
import * as C from '../../../shared/contracts/auth.ts';
import * as Own from '../../../shared/contracts/ownAccount.ts';
import * as P from '../../../shared/contracts/phoneSignIn.ts';
import { submitCommands } from '../../../shared/contracts/commands.ts';
import type { SignInFailureKind } from '../../../shared/signInAlerts.ts';
import { sessions, users } from '../../db/schema.ts';
import type { AppDeps, RequestContext } from '../../lib/context.ts';
import { requireUser } from '../../lib/context.ts';
import { executeCommand } from '../../lib/commands.ts';
import { AppError } from '../../lib/errors.ts';
import { rawRoute, route, sessionCookieName, type Handler } from '../../lib/http.ts';
import { emailResetEnabled } from '../../lib/mailer.ts';
import { testSignal } from '../../lib/testSignal.ts';
import { setUserSetting } from '../../lib/userSettings.ts';
import { getSchoolSettings } from '../school/policy.ts';
import { notFound } from '../../lib/errors.ts';
import * as svc from './service.ts';
import * as email from './emailSignIn.ts';
import * as google from './google.ts';
import * as passkey from './passkeys.ts';
import * as phone from './phoneSignIn.ts';
import { CHOICE_TTL_MS, type ProviderResult } from './providerSignIn.ts';
import * as sso from './sso.ts';
import { countSignInError } from './signInAlerts.ts';

function setSessionCookie(deps: AppDeps, reply: FastifyReply, token: string, maxAgeMs: number) {
  reply.setCookie(sessionCookieName(deps), token, {
    path: '/',
    httpOnly: true,
    secure: deps.config.isProd,
    sameSite: 'lax',
    maxAge: Math.floor(maxAgeMs / 1000),
  });
}

function freshMe(ctx: RequestContext) {
  const user = ctx.db.select().from(users).where(eq(users.id, requireUser(ctx).id)).get()!;
  const session = ctx.db.select().from(sessions).where(eq(sessions.id, ctx.session!.id)).get()!;
  return svc.toMe(ctx.db, user, session, ctx.now());
}

export function registerAuthRoutes(app: FastifyInstance, deps: AppDeps) {
  // S43 (D-231): a refusal of a public sign-in route is counted (a number, nothing about who) for the administrators' daily summary.
  const counted =
    <I extends z.ZodType, O extends z.ZodType>(kind: SignInFailureKind, handler: Handler<I, O>): Handler<I, O> =>
    async (ctx, input, http) => {
      try {
        return await handler(ctx, input, http);
      } catch (err) {
        countSignInError(ctx.db, kind, err, ctx.now());
        throw err;
      }
    };
  // Use validated input or the authenticated session, never a raw cookie or an unparsed body as a key.
  const limitBy = (max: number, scope: string) => {
    const keys = new WeakMap<FastifyRequest, string>();
    const limit = app.createRateLimit({ max, timeWindow: '1 minute', keyGenerator: (req) => keys.get(req)! });
    return async (req: FastifyRequest, key: string) => {
      keys.set(req, `${scope}:${key}`);
      const result = await limit(req);
      if (!result.isAllowed && result.isExceeded) throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.');
    };
  };
  const loginByName = limitBy(deps.config.loginRateLimit, 'login');
  const pinBySession = limitBy(deps.config.pinUnlockRateLimit, 'pin-session');
  // Many classroom sessions of one account must not multiply its PIN guessing budget.
  const pinByAccount = limitBy(deps.config.pinUnlockRateLimit, 'pin-account');
  // The cookies of Google (S31, D-208) and of the sign-in server (S34, D-213) that bind a provider's answer to the browser that asked, and the lists to choose from (D-216).
  const googleCookie = { path: google.GOOGLE_COOKIE_PATH, httpOnly: true, secure: deps.config.isProd, sameSite: 'lax' as const };
  const ssoCookie = { path: sso.SSO_COOKIE_PATH, httpOnly: true, secure: deps.config.isProd, sameSite: 'lax' as const };
  // The lists after an email link or code (S48, D-282) and after a passkey (D-283).
  const emailChoiceCookie = { path: email.EMAIL_CHOICE_COOKIE_PATH, httpOnly: true, secure: deps.config.isProd, sameSite: 'lax' as const };
  const passkeyChoiceCookie = { path: passkey.PASSKEY_COOKIE_PATH, httpOnly: true, secure: deps.config.isProd, sameSite: 'strict' as const };
  route(
    app,
    deps,
    C.login,
    counted('password', async (ctx, input, { req, reply }) => {
      await loginByName(req, JSON.stringify([ctx.ip, svc.loginNameHash(ctx.config.SECRET_PEPPER, input.login)]));
      const { user, session, token } = await svc.login(ctx, input.login, input.password);
      setSessionCookie(deps, reply, token, svc.SESSION_ABSOLUTE_MS);
      return svc.toMe(ctx.db, user, session, ctx.now());
    }),
    { rateLimit: { max: 6 * deps.config.loginRateLimit, timeWindow: '1 minute' } },
  );

  route(app, deps, C.logout, (ctx, _i, { reply }) => {
    svc.revokeSession(ctx.db, ctx.session!.id, ctx.now());
    reply.clearCookie(sessionCookieName(deps), { path: '/' });
    // A list of accounts to choose from (D-216) does not outlive the sign-out on this browser.
    reply.clearCookie(google.GOOGLE_CHOICE_COOKIE, googleCookie);
    reply.clearCookie(sso.SSO_CHOICE_COOKIE, ssoCookie);
    reply.clearCookie(email.EMAIL_CHOICE_COOKIE, emailChoiceCookie);
    reply.clearCookie(passkey.PASSKEY_CHOICE_COOKIE, passkeyChoiceCookie);
    return { ok: true as const };
  });

  // S56a (D-323): the test-only signal for the theme review tool, never outside NODE_ENV=test.
  route(app, deps, C.me, (ctx) => ({ ...svc.toMe(ctx.db, requireUser(ctx), ctx.session!, ctx.now()), ...testSignal(deps.config) }));

  // Both ask for the current password: a per-address limit besides the per-account count (S40, D-228).
  const reauthLimit = { rateLimit: { max: deps.config.reauthRateLimit, timeWindow: '15 minutes' } };
  route(
    app,
    deps,
    C.changePassword,
    async (ctx, input) => {
      await svc.changePassword(ctx, requireUser(ctx), ctx.session!, input.currentPassword, input.newPassword);
      return { ok: true as const };
    },
    reauthLimit,
  );

  route(
    app,
    deps,
    C.setPin,
    async (ctx, input) => {
      await svc.setPin(ctx, requireUser(ctx), ctx.session!, input.currentPassword, input.pin);
      return { ok: true as const };
    },
    reauthLimit,
  );

  route(app, deps, C.enterClassroom, (ctx) => {
    svc.enterClassroom(ctx, requireUser(ctx), ctx.session!);
    return { classroomMode: true as const };
  });

  route(app, deps, C.leaveClassroom, (ctx) => {
    svc.leaveClassroom(ctx, ctx.session!);
    return { ok: true as const };
  });

  route(
    app,
    deps,
    C.unlockPin,
    async (ctx, input, { req }) => {
      const user = requireUser(ctx);
      await pinBySession(req, ctx.session!.id);
      await pinByAccount(req, user.id);
      return { unlockedUntil: await svc.unlockPin(ctx, user, ctx.session!, input.pin) };
    },
  );

  route(app, deps, C.lockNow, (ctx) => {
    svc.lockNow(ctx, ctx.session!);
    return { ok: true as const };
  });

  route(app, deps, C.updatePreferences, (ctx, input) => {
    const user = requireUser(ctx);
    const patch: Partial<typeof users.$inferInsert> = { updatedAt: ctx.now() };
    if (input.locale) patch.locale = input.locale;
    if (input.textScale) patch.textScale = input.textScale;
    ctx.db.update(users).set(patch).where(eq(users.id, user.id)).run();
    // S22d (D-178): a preference of this account only (no audit row), kept as a user setting.
    if (input.density) setUserSetting(ctx.db, user.id, 'area.density', input.density, ctx.now());
    return freshMe(ctx);
  });

  // D-359: a preference of this account only (no audit row).
  route(app, deps, C.answerTour, (ctx, input) => {
    setUserSetting(ctx.db, requireUser(ctx).id, 'tour.offer', input.answer, ctx.now());
    return { ok: true as const };
  });

  route(app, deps, C.passwordResetAvailable, (ctx) => ({ emailResetEnabled: emailResetEnabled(ctx), emailLinkEnabled: emailResetEnabled(ctx), passwordsOff: getSchoolSettings(ctx.db).passwordsOff, googleSignInEnabled: google.googleSignInEnabled(ctx), passkeysEnabled: passkey.passkeysEnabled(ctx), phoneSignInEnabled: phone.phoneSignInEnabled(ctx.db), sso: sso.ssoPublicInfo(ctx), defaultLocale: getSchoolSettings(ctx.db).defaultLocale }));
  route(
    app,
    deps,
    C.requestPasswordReset,
    (ctx, input) => {
      svc.requestPasswordReset(ctx, input.email);
      return { ok: true as const };
    },
    { rateLimit: { max: 5, timeWindow: '15 minutes' } },
  );
  route(
    app,
    deps,
    C.completePasswordReset,
    async (ctx, input) => {
      await svc.completePasswordReset(ctx, input.token, input.newPassword);
      return { ok: true as const };
    },
    { rateLimit: { max: 10, timeWindow: '15 minutes' } },
  );

  // ---------------------------------------------------------------- invites and email-link sign-in (S13b, D-108)
  const signedIn = (ctx: RequestContext, reply: FastifyReply, r: { user: Parameters<typeof svc.toMe>[1]; session: Parameters<typeof svc.toMe>[2]; token: string }) => {
    setSessionCookie(deps, reply, r.token, svc.SESSION_ABSOLUTE_MS);
    return svc.toMe(ctx.db, r.user, r.session, ctx.now());
  };
  // Google, the sign-in server or an email link or code proved the person: signed in, or several accounts to choose from (D-216, D-282).
  const providerFinished = (ctx: RequestContext, reply: FastifyReply, r: ProviderResult | email.EmailSignInResult, choiceCookie: string, cookieOptions: { path: string; httpOnly: boolean; secure: boolean; sameSite: 'lax' | 'strict' }) => {
    if (r.kind === 'signed_in') return signedIn(ctx, reply, r.signedIn);
    reply.setCookie(choiceCookie, r.cookie, { ...cookieOptions, maxAge: Math.floor(CHOICE_TTL_MS / 1000) });
    return { choose: r.choose };
  };
  route(app, deps, C.inspectInvite, (ctx, input) => email.inspectInvite(ctx, input.token), { rateLimit: { max: 30, timeWindow: '15 minutes' } });
  route(
    app,
    deps,
    C.acceptInvite,
    async (ctx, input, { reply }) => {
      const r = await email.acceptInvite(ctx, ctx.ip, input);
      if (r.status === 'check_email') return { status: r.status, me: null, requestId: r.requestId };
      return { status: r.status, me: signedIn(ctx, reply, r), requestId: null };
    },
    { rateLimit: { max: 10, timeWindow: '15 minutes' } },
  );
  route(
    app,
    deps,
    C.requestEmailLink,
    (ctx, input, { reply }) => {
      // A list left from an earlier link is not this request's (D-282).
      reply.clearCookie(email.EMAIL_CHOICE_COOKIE, emailChoiceCookie);
      return { ok: true as const, requestId: email.requestEmailLink(ctx, input.email).requestId };
    },
    { rateLimit: { max: 10, timeWindow: '15 minutes' } },
  );
  route(app, deps, C.completeEmailLink, counted('emailLink', (ctx, input, { reply }) => providerFinished(ctx, reply, email.completeEmailLink(ctx, input.token), email.EMAIL_CHOICE_COOKIE, emailChoiceCookie)), {
    rateLimit: { max: 20, timeWindow: '15 minutes' },
  });
  route(app, deps, C.completeEmailCode, counted('emailCode', (ctx, input, { reply }) => providerFinished(ctx, reply, email.completeEmailCode(ctx, input.requestId, input.code), email.EMAIL_CHOICE_COOKIE, emailChoiceCookie)), {
    rateLimit: { max: 20, timeWindow: '15 minutes' },
  });
  route(
    app,
    deps,
    C.chooseEmailAccount,
    counted('emailLink', (ctx, input, { req, reply }) => {
      const spent = () => reply.clearCookie(email.EMAIL_CHOICE_COOKIE, emailChoiceCookie);
      const r = email.chooseEmailAccount(ctx, req.cookies?.[email.EMAIL_CHOICE_COOKIE], input.userId, spent);
      spent();
      return signedIn(ctx, reply, r);
    }),
    { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  );
  route(
    app,
    deps,
    C.startEmailLinkMethod,
    async (ctx, input) => {
      const user = requireUser(ctx);
      await svc.assertReauth(ctx, user, ctx.session!, input.currentPassword);
      email.startEmailLinkMethod(ctx, user, ctx.session!);
      return { ok: true as const };
    },
    { rateLimit: { max: 5, timeWindow: '15 minutes' } },
  );
  route(app, deps, C.confirmEmailLinkMethod, (ctx, input) => email.confirmEmailLinkMethod(ctx, requireUser(ctx), ctx.session!, input.code), { rateLimit: { max: 10, timeWindow: '15 minutes' } });
  // Changing the own address (S35, D-214): the pending address lives in a sealed cookie of this browser.
  const emailChangeCookie = { path: email.EMAIL_CHANGE_COOKIE_PATH, httpOnly: true, secure: deps.config.isProd, sameSite: 'strict' as const };
  route(
    app,
    deps,
    C.startEmailChange,
    async (ctx, input, { reply }) => {
      const user = requireUser(ctx);
      email.assertEmailChangeAllowed(ctx);
      await svc.assertReauth(ctx, user, ctx.session!, input.currentPassword);
      const started = email.startEmailChange(ctx, user, ctx.session!, input.email);
      reply.setCookie(email.EMAIL_CHANGE_COOKIE, started.cookie, { ...emailChangeCookie, maxAge: Math.floor(email.EMAIL_LINK_MS / 1000) });
      return { ok: true as const };
    },
    { rateLimit: { max: 5, timeWindow: '15 minutes' } },
  );
  route(app, deps, C.cancelEmailChange, (ctx, _input, { req, reply }) => {
    email.cancelEmailChange(ctx, requireUser(ctx), ctx.session!, req.cookies?.[email.EMAIL_CHANGE_COOKIE]);
    reply.clearCookie(email.EMAIL_CHANGE_COOKIE, emailChangeCookie);
    return { ok: true as const };
  });
  route(app, deps, C.ownEmail, (ctx, _input, { req }) => email.emailChangeStatus(ctx, requireUser(ctx), ctx.session!, req.cookies?.[email.EMAIL_CHANGE_COOKIE]));
  route(
    app,
    deps,
    C.confirmEmailChange,
    (ctx, input, { req, reply }) => {
      const me = email.confirmEmailChange(ctx, requireUser(ctx), ctx.session!, req.cookies?.[email.EMAIL_CHANGE_COOKIE], input.code);
      reply.clearCookie(email.EMAIL_CHANGE_COOKIE, emailChangeCookie);
      return me;
    },
    { rateLimit: { max: 10, timeWindow: '15 minutes' } },
  );
  // Sign in with Google (S31, D-208): the cookie binds Google's answer to the browser that asked.
  route(
    app,
    deps,
    C.startGoogleSignIn,
    (ctx, _i, { reply }) => {
      const started = google.startGoogleSignIn(ctx);
      // A list left from an earlier try is not this one's (D-216).
      reply.clearCookie(google.GOOGLE_CHOICE_COOKIE, googleCookie);
      reply.setCookie(google.GOOGLE_COOKIE, started.cookie, { ...googleCookie, maxAge: Math.floor(google.GOOGLE_STATE_TTL_MS / 1000) });
      return { authorizeUrl: started.authorizeUrl };
    },
    { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  );
  route(
    app,
    deps,
    C.completeGoogleSignIn,
    counted('google', async (ctx, input, { req, reply }) => {
      // One try per start: the cookie goes whether or not the sign-in works.
      reply.clearCookie(google.GOOGLE_COOKIE, googleCookie);
      return providerFinished(ctx, reply, await google.completeGoogleSignIn(ctx, req.cookies?.[google.GOOGLE_COOKIE], input), google.GOOGLE_CHOICE_COOKIE, googleCookie);
    }),
    { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  );
  route(
    app,
    deps,
    C.chooseGoogleAccount,
    counted('google', (ctx, input, { req, reply }) => {
      const spent = () => reply.clearCookie(google.GOOGLE_CHOICE_COOKIE, googleCookie);
      const r = google.chooseGoogleAccount(ctx, req.cookies?.[google.GOOGLE_CHOICE_COOKIE], input.userId, spent);
      spent();
      return signedIn(ctx, reply, r);
    }),
    { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  );
  // The operator's own sign-in server (S34, D-213): the same shape as Google's two steps.
  route(
    app,
    deps,
    C.startSsoSignIn,
    async (ctx, _i, { reply }) => {
      const started = await sso.startSsoSignIn(ctx);
      reply.clearCookie(sso.SSO_CHOICE_COOKIE, ssoCookie);
      reply.setCookie(sso.SSO_COOKIE, started.cookie, { ...ssoCookie, maxAge: Math.floor(sso.SSO_STATE_TTL_MS / 1000) });
      return { authorizeUrl: started.authorizeUrl };
    },
    { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  );
  route(
    app,
    deps,
    C.completeSsoSignIn,
    counted('sso', async (ctx, input, { req, reply }) => {
      reply.clearCookie(sso.SSO_COOKIE, ssoCookie);
      return providerFinished(ctx, reply, await sso.completeSsoSignIn(ctx, req.cookies?.[sso.SSO_COOKIE], input), sso.SSO_CHOICE_COOKIE, ssoCookie);
    }),
    { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  );
  route(
    app,
    deps,
    C.chooseSsoAccount,
    counted('sso', (ctx, input, { req, reply }) => {
      const spent = () => reply.clearCookie(sso.SSO_CHOICE_COOKIE, ssoCookie);
      const r = sso.chooseSsoAccount(ctx, req.cookies?.[sso.SSO_CHOICE_COOKIE], input.userId, spent);
      spent();
      return signedIn(ctx, reply, r);
    }),
    { rateLimit: { max: 20, timeWindow: '15 minutes' } },
  );
  // An image only: never run as a page, never guessed to be another type, and cached for a short time.
  rawRoute(app, deps, C.ssoIcon, (ctx, _i, { reply }) => {
    const icon = sso.ssoIcon(ctx);
    if (!icon) throw notFound('Icon');
    return reply
      .header('Content-Type', icon.type)
      .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'public, max-age=3600')
      .send(icon.body);
  });
  // Passkeys (S33, D-210): the challenge of each step lives in a sealed cookie, for one try.
  const passkeyCookie = { path: passkey.PASSKEY_COOKIE_PATH, httpOnly: true, secure: deps.config.isProd, sameSite: 'strict' as const };
  const passkeyMaxAge = Math.floor(passkey.PASSKEY_CHALLENGE_TTL_MS / 1000);
  const passkeyLimit = { rateLimit: { max: 30, timeWindow: '15 minutes' } };
  // Starting a sign-in only makes a challenge (no database, no account named); the sign-in page starts
  // one for passkey autofill (D-232) at every visit and every 4 minutes, and a school's teachers share one
  // address, so this limit is generous: the guessing limit is on finishing.
  const passkeyStartLimit = { rateLimit: { max: 300, timeWindow: '15 minutes' } };
  route(app, deps, C.passkeyOffer, (ctx) => ({ offer: passkey.shouldOfferPasskey(ctx, requireUser(ctx), ctx.session!) }));
  route(app, deps, C.dismissPasskeyOffer, (ctx) => {
    passkey.dismissPasskeyOffer(ctx, requireUser(ctx));
    return { ok: true as const };
  });
  // The person's own sessions (S39, D-227): only their own, never another person's.
  // No limit per address here: somebody on the school's network could use it up and keep the owner from ending
  // their session. Only a session made with a phone types a proof (D-357), and the PIN and the password have
  // their own counts, per session and per account.
  const proof = (ctx: RequestContext) => svc.proofOfPhoneSession(requireUser(ctx), ctx.session!, ctx.now());
  route(app, deps, Own.listOwnSessions, (ctx) => ({ sessions: svc.listOwnSessions(ctx.db, requireUser(ctx).id, ctx.session!.id, ctx.now()), proof: proof(ctx) }));
  route(app, deps, Own.endOwnSession, async (ctx, input) => {
    await svc.endOwnSession(ctx, requireUser(ctx), ctx.session!, input.sessionId, input);
    return { ok: true as const };
  });
  route(app, deps, Own.endOtherOwnSessions, async (ctx, input) => ({ ended: await svc.endOtherOwnSessions(ctx, requireUser(ctx), ctx.session!, input.currentSessionId, input) }));

  route(app, deps, Own.listPasskeys, (ctx) => ({ passkeys: passkey.listPasskeys(ctx.db, requireUser(ctx).id), proof: proof(ctx) }));
  route(
    app,
    deps,
    C.startPasskeyRegistration,
    async (ctx, input, { reply }) => {
      const user = requireUser(ctx);
      await svc.assertReauth(ctx, user, ctx.session!, input.currentPassword);
      const started = await passkey.startRegistration(ctx, user, ctx.session!);
      reply.setCookie(passkey.PASSKEY_REG_COOKIE, started.cookie, { ...passkeyCookie, maxAge: passkeyMaxAge });
      return { options: started.options as unknown as Record<string, unknown> };
    },
    passkeyLimit,
  );
  route(
    app,
    deps,
    C.finishPasskeyRegistration,
    async (ctx, input, { req, reply }) => {
      reply.clearCookie(passkey.PASSKEY_REG_COOKIE, passkeyCookie);
      return passkey.finishRegistration(ctx, requireUser(ctx), ctx.session!, req.cookies?.[passkey.PASSKEY_REG_COOKIE], input.response, input.name);
    },
    passkeyLimit,
  );
  route(app, deps, Own.removePasskey, async (ctx, input) => {
    await passkey.removePasskey(ctx, requireUser(ctx), ctx.session!, input.passkeyId, input);
    return { ok: true as const };
  });
  route(
    app,
    deps,
    C.startPasskeySignIn,
    async (ctx, _i, { reply }) => {
      const started = await passkey.startSignIn(ctx);
      reply.setCookie(passkey.PASSKEY_SIGNIN_COOKIE, started.cookie, { ...passkeyCookie, maxAge: passkeyMaxAge });
      return { options: started.options as unknown as Record<string, unknown> };
    },
    passkeyStartLimit,
  );
  route(
    app,
    deps,
    C.finishPasskeySignIn,
    counted('passkey', async (ctx, input, { req, reply }) => {
      reply.clearCookie(passkey.PASSKEY_SIGNIN_COOKIE, passkeyCookie);
      const r = await passkey.finishSignIn(ctx, req.cookies?.[passkey.PASSKEY_SIGNIN_COOKIE], input.response);
      if (r.kind === 'signed_in') return signedIn(ctx, reply, r.signedIn);
      // The passkey's own account and "another account on this address" (D-283, D-288).
      reply.setCookie(passkey.PASSKEY_CHOICE_COOKIE, r.cookie, { ...passkeyChoiceCookie, maxAge: Math.floor(CHOICE_TTL_MS / 1000) });
      return { choose: r.choose, otherAccounts: r.otherAccounts };
    }),
    passkeyLimit,
  );
  route(
    app,
    deps,
    C.choosePasskeyAccount,
    counted('passkey', (ctx, input, { req, reply }) => {
      const spent = () => reply.clearCookie(passkey.PASSKEY_CHOICE_COOKIE, passkeyChoiceCookie);
      const r = passkey.choosePasskeyAccount(ctx, req.cookies?.[passkey.PASSKEY_CHOICE_COOKIE], input, spent);
      if (r.kind === 'emailed') return { requestId: r.requestId };
      spent();
      return signedIn(ctx, reply, r.signedIn);
    }),
    passkeyLimit,
  );
  // Signing in on a screen with the phone (D-357): the screen's secret lives only in this strict cookie, with the
  // `__Host-` name in production, so no other site or subdomain can plant one (session fixation).
  const phoneCookie = { path: '/', httpOnly: true, secure: deps.config.isProd, sameSite: 'strict' as const };
  const phoneCookieName = phone.phoneCookieName(deps);
  route(
    app,
    deps,
    P.startPhoneSignIn,
    (ctx, _i, { req, reply }) => {
      const { secret, ...started } = phone.startPhoneSignIn(ctx, req.cookies?.[phoneCookieName]);
      reply.setCookie(phoneCookieName, secret, { ...phoneCookie, maxAge: Math.floor(phone.PHONE_SIGN_IN_MS / 1000) });
      return started;
    },
    { rateLimit: { max: phone.PHONE_STARTS_PER_ADDRESS, timeWindow: '15 minutes' } },
  );
  route(
    app,
    deps,
    P.collectPhoneSignIn,
    counted('phone', (ctx, input, { req, reply }) => {
      const r = phone.collectPhoneSignIn(ctx, req.cookies?.[phoneCookieName], input.requestId);
      if (r.status === 'waiting') return r;
      reply.clearCookie(phoneCookieName, phoneCookie);
      if (r.status === 'denied') return r;
      return { status: 'signed_in' as const, me: signedIn(ctx, reply, r.signedIn) };
    }),
    // A screen asks every two seconds and a school's screens share one address.
    { rateLimit: { max: phone.PHONE_POLLS_PER_ADDRESS, timeWindow: '1 minute' } },
  );
  route(
    app,
    deps,
    P.cancelPhoneSignIn,
    (ctx, input, { req, reply }) => {
      if (phone.cancelPhoneSignIn(ctx, req.cookies?.[phoneCookieName], input.requestId)) reply.clearCookie(phoneCookieName, phoneCookie);
      return { ok: true as const };
    },
    { rateLimit: { max: 2 * phone.PHONE_STARTS_PER_ADDRESS, timeWindow: '15 minutes' } },
  );
  const phoneAnswerLimit = { rateLimit: { max: phone.PHONE_ANSWERS_PER_ADDRESS, timeWindow: '15 minutes' } };
  route(app, deps, P.inspectPhoneSignIn, (ctx, input) => phone.inspectPhoneSignIn(ctx, requireUser(ctx), ctx.session!, input.token), phoneAnswerLimit);
  route(
    app,
    deps,
    P.approvePhoneSignIn,
    async (ctx, input) => {
      await phone.approvePhoneSignIn(ctx, requireUser(ctx), ctx.session!, input);
      return { ok: true as const };
    },
    phoneAnswerLimit,
  );
  route(
    app,
    deps,
    P.denyPhoneSignIn,
    (ctx, input) => {
      phone.denyPhoneSignIn(ctx, requireUser(ctx), input.token);
      return { ok: true as const };
    },
    phoneAnswerLimit,
  );
  route(app, deps, P.phoneSignInOutcome, (ctx, input) => ({ outcome: phone.phoneSignInOutcome(ctx, requireUser(ctx), ctx.session!, input.token) }), {
    rateLimit: { max: phone.PHONE_OUTCOMES_PER_ADDRESS, timeWindow: '15 minutes' },
  });
  route(app, deps, P.undoPhoneSignIn, (ctx, input) => ({ outcome: phone.undoPhoneSignIn(ctx, requireUser(ctx), ctx.session!, input.token) }));
  route(app, deps, C.switchToPassword, (ctx, input) =>
    email.switchToPassword(ctx, requireUser(ctx), ctx.session!, input.newPassword),
  );

  route(app, deps, submitCommands, (ctx, input) => {
    if (input.asUser !== undefined && input.asUser !== requireUser(ctx).id) {
      throw new AppError('CONFLICT', 'These commands were queued by another account', { reason: 'WRONG_ACCOUNT' });
    }
    return { results: input.commands.map((c) => executeCommand(ctx, c)) };
  });
}
