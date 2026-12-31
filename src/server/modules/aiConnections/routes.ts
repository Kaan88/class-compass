import type { FastifyInstance } from 'fastify';
import * as C from '../../../shared/contracts/aiConnections.ts';
import { requireUser, type AppDeps, type RequestContext } from '../../lib/context.ts';
import { route } from '../../lib/http.ts';
import { assertAccountStillAsVerified, assertPhoneSessionProof, proofOfPhoneSession, type GivenProof } from '../auth/service.ts';
import { finishOAuth, startOAuth } from './oauth.ts';
import { adminView, assertTeachersAllowed, createConnection, deleteConnection, loadManaged, ownView, setSettings, updateConnection } from './service.ts';
import { testConnection, testPictures } from './testConnection.ts';
import { stopTeacherPictureJobs } from '../themes/builds/service.ts';

/** A test reaches the provider (and costs tokens): 20 per 15 minutes per address. */
const TEST_LIMIT = { rateLimit: { max: 20, timeWindow: '15 minutes' } };
const OAUTH_LIMIT = { rateLimit: { max: 20, timeWindow: '15 minutes' } };
/** A picture test makes two paid pictures (S60): 10 per 15 minutes per address. */
const PICTURE_TEST_LIMIT = { rateLimit: { max: 10, timeWindow: '15 minutes' } };

const ownProof = (ctx: RequestContext) => proofOfPhoneSession(requireUser(ctx), ctx.session!, ctx.now());

/**
 * What stands before a change to a teacher's own connection (D-357): nothing for an ordinary session, a fresh
 * proof for one that a yes on a phone made. Whoever won that screen with a relayed code could otherwise leave a
 * connection to their own account with a provider, which stays after the screen is signed out and receives what
 * the teacher asks the assistant. What would be refused anyway (switched off, not theirs) is refused before
 * the PIN is looked at; `run` starts in the same step as the last check of the account and the session.
 */
async function withProof<R>(ctx: RequestContext, input: GivenProof & { connectionId?: string }, run: () => R | Promise<R>): Promise<R> {
  if (ownProof(ctx) === 'none') return run();
  if (input.connectionId !== undefined) loadManaged(ctx, input.connectionId, 'personal');
  assertTeachersAllowed(ctx.db);
  const user = requireUser(ctx);
  await assertPhoneSessionProof(ctx, user, ctx.session!, input);
  assertAccountStillAsVerified(ctx.db, user, ctx.session!, ctx.now());
  return run();
}

export function registerAiConnectionRoutes(app: FastifyInstance, deps: AppDeps) {
  // Administrators: the school's connections, the default and the "own connections" switch.
  route(app, deps, C.aiConnectionsAdmin, (ctx) => adminView(ctx));
  route(app, deps, C.createAiConnection, (ctx, input) => createConnection(ctx, input, 'school'));
  route(app, deps, C.updateAiConnection, (ctx, input) => updateConnection(ctx, input, 'school'));
  route(app, deps, C.deleteAiConnection, (ctx, input) => deleteConnection(ctx, input.connectionId, 'school'));
  route(app, deps, C.testAiConnection, (ctx, input) => testConnection(ctx, loadManaged(ctx, input.connectionId, 'school'), input.model), TEST_LIMIT);
  // Theme pictures (S60): school connections only; a failed request is logged as codes (D-229).
  route(
    app,
    deps,
    C.testAiConnectionPictures,
    (ctx, input) => testPictures(ctx, loadManaged(ctx, input.connectionId, 'school'), input.model, (f) => app.log.warn({ aiPictureTestFailure: f }, 'picture test request failed')),
    PICTURE_TEST_LIMIT,
  );
  route(app, deps, C.startAiConnectionOAuth, (ctx, input) => startOAuth(ctx, input.connectionId, 'school'), OAUTH_LIMIT);
  route(app, deps, C.setAiConnectionSettings, (ctx, input) => setSettings(ctx, input, stopTeacherPictureJobs));
  // Teachers: their own connections, only while allowed, visible to nobody else. Deleting one needs no proof:
  // it erases the key and only takes away.
  route(app, deps, C.ownAiConnections, (ctx) => ({ ...ownView(ctx), proof: ownProof(ctx) }));
  route(app, deps, C.createOwnAiConnection, (ctx, input) => withProof(ctx, input, () => createConnection(ctx, { ...input, localNetwork: false }, 'personal')));
  route(app, deps, C.updateOwnAiConnection, (ctx, input) => withProof(ctx, input, () => updateConnection(ctx, input, 'personal')));
  route(app, deps, C.deleteOwnAiConnection, (ctx, input) => deleteConnection(ctx, input.connectionId, 'personal'));
  route(app, deps, C.testOwnAiConnection, (ctx, input) => withProof(ctx, input, () => testConnection(ctx, loadManaged(ctx, input.connectionId, 'personal'), input.model)), TEST_LIMIT);
  route(app, deps, C.startOwnAiConnectionOAuth, (ctx, input) => withProof(ctx, input, () => startOAuth(ctx, input.connectionId, 'personal')), OAUTH_LIMIT);
  // The provider's return (both roles). No proof of its own: it works only with a `state` that the start gave out.
  route(app, deps, C.finishAiConnectionOAuth, (ctx, input) => finishOAuth(ctx, input), OAUTH_LIMIT);
}
