/**
 * Teacher notification endpoints (S14e3, D-155): the page, the bell count (ETag/304, polled every
 * 60 s while visible), mark read and the settings. All `teacher` access: 423 while locked. Below them the
 * same three for the notices administrators get (S40, D-228), `admin` access, and the administrator's
 * theme approval email switch (S56h, D-351).
 */
import type { FastifyInstance } from 'fastify';
import * as C from '../../../shared/contracts/notifications.ts';
import type { AppDeps } from '../../lib/context.ts';
import { route } from '../../lib/http.ts';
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
}
