/**
 * Teacher notification endpoints (S14e3, D-155): the page, the bell count (ETag/304, polled every
 * 60 s while visible), mark read and the settings. All `teacher` access: 423 while locked. Below them the
 * same three for the notices administrators get (S40, D-228), `admin` access, and the administrator's
 * theme approval email switch (S56h, D-351).
 */
import type { FastifyInstance } from 'fastify';
import * as E from '../../../shared/contracts/emails.ts';
import * as C from '../../../shared/contracts/notifications.ts';
import { EMAIL_STOP_PAGE } from '../../../shared/emails.ts';
import type { AppDeps } from '../../lib/context.ts';
import { rawRoute, route } from '../../lib/http.ts';
import { getEmails, setEmails, stopFromLink } from './emailPreferences.ts';
import { adminCountWithEtag, getAdminNotificationSettings, listAdminNotifications, markAdminNotificationsRead, setAdminNotificationSettings } from './adminService.ts';
import { countWithEtag, getSettings, listNotifications, markRead, setSettings } from './service.ts';

export function registerNotificationRoutes(app: FastifyInstance, deps: AppDeps) {
  route(app, deps, C.notificationsList, (ctx, input) => listNotifications(ctx, input));
  route(app, deps, C.notificationsCount, (ctx, _input, { req, reply }) => {
    const { unread, etag } = countWithEtag(ctx);
    reply.header('ETag', etag);
    if (req.headers['if-none-match'] === etag) reply.code(304).send();
    return { unread };
  });
  route(app, deps, C.markNotificationsRead, (ctx, input) => markRead(ctx, input));
  route(app, deps, C.getNotificationSettings, (ctx) => getSettings(ctx));
  route(app, deps, C.setNotificationSettings, (ctx, input) => setSettings(ctx, input));
  // Notices for administrators (S40, D-228).
  route(app, deps, C.adminNotificationsList, (ctx, input) => listAdminNotifications(ctx, input));
  route(app, deps, C.adminNotificationsCount, (ctx, _input, { req, reply }) => {
    const { unread, etag } = adminCountWithEtag(ctx);
    reply.header('ETag', etag);
    if (req.headers['if-none-match'] === etag) reply.code(304).send();
    return { unread };
  });
  route(app, deps, C.markAdminNotificationsRead, (ctx, input) => markAdminNotificationsRead(ctx, input));
  // The administrator's theme approval email switch (S56h, D-351).
  route(app, deps, C.getAdminNotificationSettings, (ctx) => getAdminNotificationSettings(ctx));
  route(app, deps, C.setAdminNotificationSettings, (ctx, input) => setAdminNotificationSettings(ctx, input));
  // The Emails page of teachers and administrators (S56i, D-352).
  route(app, deps, E.getEmails, (ctx) => getEmails(ctx));
  route(app, deps, E.setEmails, (ctx, input) => setEmails(ctx, input));
  registerEmailStop(app, deps);
}

/** A form body is at most `List-Unsubscribe=One-Click`; the token is in the address, the body is never read. */
const STOP_FORM_MAX_BYTES = 1024;
/** Per address: a person presses once, a mail provider's server may press for many people of the school. */
const STOP_RATE_LIMIT = { max: 30, timeWindow: '1 minute' };

/**
 * The signed stop link (S56i, D-352), `emailLink` access: the token in `?t=` is the only credential. Raw routes,
 * so the input comes from the address only. Registered in its own scope with a parser for the form body of an
 * RFC 8058 one-click POST (`List-Unsubscribe=One-Click`, sent as `application/x-www-form-urlencoded`; the
 * multipart form is parsed by the app's upload plugin and also never read).
 */
function registerEmailStop(app: FastifyInstance, deps: AppDeps) {
  void app.register(async (s) => {
    s.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: STOP_FORM_MAX_BYTES }, (_req, _body, done) => done(null, {}));
    // A person who opens the List-Unsubscribe address lands on the confirmation page; a GET never changes anything.
    rawRoute(s, deps, E.emailStopRedirect, (_ctx, input, { reply }) => {
      const page = input.t ? `${EMAIL_STOP_PAGE}?${new URLSearchParams({ t: input.t }).toString()}` : EMAIL_STOP_PAGE;
      void reply.header('Referrer-Policy', 'no-referrer').redirect(page, 303);
      return {};
    }, { rateLimit: STOP_RATE_LIMIT });
    rawRoute(s, deps, E.emailStop, (ctx, input, { reply }) => {
      stopFromLink(ctx, input.t);
      reply.header('Referrer-Policy', 'no-referrer');
      return { ok: true as const };
    }, { rateLimit: STOP_RATE_LIMIT });
  });
}
