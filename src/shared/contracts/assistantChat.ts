/**
 * The assistant chat in the teacher area (S19b, D-180). Every endpoint is `teacher` (PIN-gated in
 * classroom mode) except the administrator's settings; a chat belongs to its owner only (another
 * account's chat is a 404). Texts come back with real names: with the student-data switch off the
 * provider saw pseudonyms, and the server maps them back on the way to the browser. None of these
 * endpoints is an AI tool (no `mcp` exposure): no AI tool can read chats.
 *
 * A message starts a run on the server; its events stream from `/runs/:runId/events` (Server-Sent
 * Events carrying the answer's text, D-180 refines D-134). A change the model asks for waits as a
 * `pending` tool call until the teacher answers its card: the answer is only Yes or No, the arguments
 * stay on the server.
 */
import { z } from 'zod';
import {
  ASSISTANT_ATTACHMENT_MAX_BYTES,
  ASSISTANT_ATTACHMENT_NAME_MAX,
  ASSISTANT_MESSAGE_MAX,
  ASSISTANT_NOTES,
  ASSISTANT_RETENTION_MAX_DAYS,
  ASSISTANT_RETENTION_MIN_DAYS,
  ASSISTANT_RUN_ENDS,
  ASSISTANT_SEARCH_MAX,
  ASSISTANT_TITLE_MAX,
  ASSISTANT_UNAVAILABLE,
} from '../assistantChat.ts';
import { AiConnectionTypeSchema } from './aiConnections.ts';
import { BuildPictureId, BuildPicturesLeft, ThemeLook } from './themeBuilds.ts';
import { PackageDto, ThemeReport } from './themes.ts';
import { endpoint, Empty, Ok } from './define.ts';
import { Id } from './school.ts';

const ModelName = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[\w.:/@+-]+$/u);

/** A connection the teacher may choose in the chat (ready, allowed), with its models. */
export const AssistantConnectionOption = z.object({
  id: z.string(),
  name: z.string(),
  type: AiConnectionTypeSchema,
  scope: z.enum(['school', 'personal']),
  models: z.array(z.object({ name: z.string(), tools: z.boolean().nullable() })),
});

export const AssistantStatus = z.object({
  available: z.boolean(),
  unavailable: z.enum(ASSISTANT_UNAVAILABLE).nullable(),
  /** The school sends student names (student-data switch on); otherwise the provider sees "Student N". */
  studentNames: z.boolean(),
  connections: z.array(AssistantConnectionOption),
  defaultConnectionId: z.string().nullable(),
  defaultModel: z.string().nullable(),
  retentionDays: z.number().int(),
});
export type AssistantStatus = z.infer<typeof AssistantStatus>;

export const AssistantChatSummary = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.number(),
  lastMessageAt: z.number(),
  archived: z.boolean(),
  connectionId: z.string().nullable(),
  model: z.string().nullable(),
});
export type AssistantChatSummary = z.infer<typeof AssistantChatSummary>;

/**
 * How one line of a confirmation card is shown: `text` exactly as it will be written; `name` a name or
 * title the server looked up (a student, a category, a status label); `option` a fixed choice the page
 * translates through `optionKey`; `flag` 'true' or 'false'; `missing` an id that is not one of the
 * teacher's own things (the change will be refused); `list` every item in `items`, one per line, never cut.
 */
export const ASSISTANT_CHANGE_KINDS = ['text', 'name', 'option', 'flag', 'missing', 'list'] as const;
/** One line of "what will change" on a confirmation card: one argument of the change (the page shows `assistantChat.arg.<key>`). */
export const AssistantChangeLine = z.object({
  key: z.string(),
  kind: z.enum(ASSISTANT_CHANGE_KINDS),
  value: z.string(),
  optionKey: z.string().nullable(),
  items: z.array(z.string()),
});
export type AssistantChangeLine = z.infer<typeof AssistantChangeLine>;

export const ASSISTANT_CALL_STATES = ['auto', 'pending', 'approved', 'declined', 'refused', 'expired'] as const;
export const ThemeStartFailure = z.enum(['NAME_IN_PROMPT', 'THEME_KEY_TAKEN', 'START_FAILED']);
export const AssistantCallView = z.object({
  id: z.string(),
  tool: z.string(),
  readOnly: z.boolean(),
  state: z.enum(ASSISTANT_CALL_STATES),
  /** What the call was about, for the activity line ("3-A English", a student's name). */
  target: z.string().nullable(),
  /** Only for changes: what will (or would) change. */
  changes: z.array(AssistantChangeLine),
  /** The tool ran and failed (null: it has not run). */
  failed: z.boolean().nullable(),
  /** The call carries a theme package the page can preview (`assistantCallTheme`, owner 2026-11-12). */
  theme: z.boolean(),
  /** Server-counted paid pictures on an Assistant confirmation card, never supplied by the model. */
  pictureCount: z.number().int().positive().optional(),
  pictureLeft: BuildPicturesLeft.optional(),
  pictureLimited: z.boolean().optional(),
  pictureWaiting: z.boolean().optional(),
  /** Same-site Admin → Themes build page, from a successful tool result. */
  themeBuildPath: z.string().optional(),
  /** An approved combined start-and-mascot card with a build linked durably in this chat. */
  themeFlow: z.boolean().optional(),
  themeStartLook: ThemeLook.optional(),
  themeStartFailure: ThemeStartFailure.optional(),
  argumentRefusal: z.boolean().optional(),
});
export type AssistantCallView = z.infer<typeof AssistantCallView>;

export const AssistantMessageView = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  createdAt: z.number(),
  status: z.enum(['complete', 'cancelled', 'error']),
  errorCode: z.string().nullable(),
  /** Something to say about a finished answer (D-358); left out when there is nothing. */
  note: z.enum(ASSISTANT_NOTES).optional(),
  calls: z.array(AssistantCallView),
});
export type AssistantMessageView = z.infer<typeof AssistantMessageView>;

export const AssistantChatDetail = z.object({
  chat: AssistantChatSummary,
  messages: z.array(AssistantMessageView),
  /** An answer is being written now (the page reconnects to it). */
  runId: z.string().nullable(),
  /** The earlier part of the chat was summarised for the model (it still shows here in full). */
  compacted: z.boolean(),
});
export type AssistantChatDetail = z.infer<typeof AssistantChatDetail>;

/** What a run streams (one Server-Sent Event each; every event has the run's next `seq`). */
export const AssistantRunEvent = z.discriminatedUnion('type', [
  /** More of the answer's text (real names already put back). */
  z.object({ type: z.literal('text'), seq: z.number().int(), messageId: z.string(), text: z.string() }),
  z.object({ type: z.literal('tool'), seq: z.number().int(), messageId: z.string(), call: AssistantCallView }),
  /** Something to say about the message being written (D-358). */
  z.object({ type: z.literal('note'), seq: z.number().int(), messageId: z.string(), note: z.enum(ASSISTANT_NOTES) }),
  z.object({ type: z.literal('end'), seq: z.number().int(), end: z.enum(ASSISTANT_RUN_ENDS), reason: z.string().nullable() }),
]);
export type AssistantRunEvent = z.infer<typeof AssistantRunEvent>;

const ChatId = z.object({ chatId: Id });
const Choice = { connectionId: Id.nullable().optional(), model: ModelName.nullable().optional() };

export const assistantStatus = endpoint({ method: 'GET', path: '/api/teacher/assistant-chat', access: 'account', input: Empty, output: AssistantStatus });
export const listAssistantChats = endpoint({
  method: 'GET',
  path: '/api/teacher/assistant-chat/chats',
  access: 'account',
  input: z.object({ q: z.string().max(ASSISTANT_SEARCH_MAX).optional(), archived: z.enum(['true', 'false']).optional() }),
  output: z.object({ chats: z.array(AssistantChatSummary) }),
});
export const createAssistantChat = endpoint({ method: 'POST', path: '/api/teacher/assistant-chat/chats', access: 'account', input: z.object(Choice), output: AssistantChatSummary });
export const getAssistantChat = endpoint({ method: 'GET', path: '/api/teacher/assistant-chat/chats/:chatId', access: 'account', input: ChatId, output: AssistantChatDetail });
export const updateAssistantChat = endpoint({
  method: 'PATCH',
  path: '/api/teacher/assistant-chat/chats/:chatId',
  access: 'account',
  input: z.object({ chatId: Id, title: z.string().trim().min(1).max(ASSISTANT_TITLE_MAX).optional(), archived: z.boolean().optional(), ...Choice }),
  output: AssistantChatSummary,
});
export const deleteAssistantChat = endpoint({ method: 'DELETE', path: '/api/teacher/assistant-chat/chats/:chatId', access: 'account', input: ChatId, output: Ok });
export const sendAssistantMessage = endpoint({
  method: 'POST',
  path: '/api/teacher/assistant-chat/chats/:chatId/messages',
  access: 'account',
  input: z.object({
    chatId: Id,
    // Empty only with an attachment (the server refuses an empty message: ASSISTANT_EMPTY_MESSAGE).
    text: z.string().trim().max(ASSISTANT_MESSAGE_MAX),
    /** A text file (S27d, D-196): .json, .txt or .md up to 200 KB, checked again on the server. */
    attachment: z.object({ name: z.string().trim().min(1).max(ASSISTANT_ATTACHMENT_NAME_MAX), text: z.string().max(ASSISTANT_ATTACHMENT_MAX_BYTES) }).optional(),
    ...Choice,
  }),
  output: z.object({ runId: z.string(), messageId: z.string() }),
});
/**
 * The teacher's answer to one confirmation card. Only Yes or No: the change itself (the tool and its
 * arguments) is the one the server holds for this chat, message and call; a second answer is refused.
 */
export const answerAssistantCall = endpoint({
  method: 'POST',
  path: '/api/teacher/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId',
  access: 'account',
  input: z.object({ chatId: Id, messageId: Id, callId: z.string().min(1).max(200), approve: z.boolean() }),
  output: z.object({ runId: z.string().nullable() }),
});
/**
 * The theme package of one call (`preview_theme` or `import_theme_draft`), checked again with the theme
 * validator, so the page can show the same preview as Admin → Themes (owner 2026-11-12). The owner's
 * own chat only; nothing is saved. `package` is null when the package has errors (the report says which);
 * `removed` when it has them because the message is from before the theme update (S58a).
 */
export const assistantCallTheme = endpoint({
  method: 'GET',
  path: '/api/teacher/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/theme',
  access: 'account',
  input: z.object({ chatId: Id, messageId: Id, callId: z.string().min(1).max(200) }),
  output: z.object({ report: ThemeReport, package: PackageDto.nullable(), removed: z.boolean() }),
});
const ThemeFlowCall = z.object({ chatId: Id, messageId: Id, callId: z.string().min(1).max(200) });
const ThemeFlowBatch = z.enum(['mascot', 'other']);
export const assistantThemeFlow = endpoint({
  method: 'GET', path: '/api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build',
  access: 'admin', background: true, input: ThemeFlowCall,
  output: z.object({
    version: z.number().int(), maker: z.string().nullable(), left: BuildPicturesLeft, look: ThemeLook.optional(),
    mascot: z.enum(['empty', 'working', 'ready', 'failed', 'base', 'none']), image: z.string().nullable(),
    ready: z.number().int(), total: z.number().int(), working: z.number().int(), otherNeeded: z.number().int(),
    missing: z.array(z.string()),
    uncertain: z.array(z.string()),
    failures: z.array(z.object({ name: z.string(), reason: z.string().nullable(), charged: z.boolean(), repeated: z.boolean() })),
    saveWithFallback: z.object({ basePictures: z.array(z.string()), restingPictures: z.array(z.string()) }).nullable(),
    saveWarnings: z.array(z.string()),
    lookNeedsSave: z.boolean().optional(),
    actions: z.array(z.object({ kind: ThemeFlowBatch, pictures: z.array(BuildPictureId), names: z.array(z.string()), prompts: z.array(z.string().nullable()) })),
    save: z.enum(['waiting', 'ready', 'manual', 'saved', 'blocked']),
  }),
});
export const makeAssistantThemePictures = endpoint({
  method: 'POST', path: '/api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build/make',
  access: 'admin',
  input: ThemeFlowCall.extend({ kind: ThemeFlowBatch, pictures: z.array(BuildPictureId).min(1),
    version: z.number().int(), maker: z.string().max(64), opId: z.uuid() }),
  output: Ok,
});
export const saveAssistantTheme = endpoint({
  method: 'POST', path: '/api/admin/assistant-chat/chats/:chatId/messages/:messageId/calls/:callId/build/save',
  access: 'admin', background: true, input: ThemeFlowCall.extend({ version: z.number().int(), acceptFallback: z.boolean().optional(), automatic: z.boolean().optional() }),
  output: z.object({ saved: z.boolean() }),
});
export const cancelAssistantRun = endpoint({ method: 'POST', path: '/api/teacher/assistant-chat/runs/:runId/cancel', access: 'account', input: z.object({ runId: Id }), output: Ok });
/** Raw route: `text/event-stream` of `AssistantRunEvent`s after `after`; ends with the `end` event. */
export const assistantRunEvents = endpoint({
  method: 'GET',
  path: '/api/teacher/assistant-chat/runs/:runId/events',
  access: 'account',
  input: z.object({ runId: Id, after: z.coerce.number().int().min(0).optional() }),
  output: z.unknown(),
});
/** Raw route: the teacher's own chats as a JSON file (their data export, D-180). */
export const exportAssistantChats = endpoint({ method: 'GET', path: '/api/teacher/assistant-chat/export', access: 'account', input: Empty, output: z.unknown() });

// ---------------------------------------------------------------- administrators
export const AssistantAdmin = z.object({
  enabled: z.boolean(),
  retentionDays: z.number().int(),
  /** The school's AI tools switch (the chat needs it, D-180). */
  aiToolsEnabled: z.boolean(),
  /** School connections that can be used now (the chat needs at least one). */
  readyConnections: z.number().int(),
  /** How many chats exist and how many teachers have one: numbers only, never content. */
  chats: z.number().int(),
  teachers: z.number().int(),
});
export type AssistantAdmin = z.infer<typeof AssistantAdmin>;
export const assistantAdmin = endpoint({ method: 'GET', path: '/api/admin/assistant-chat', access: 'admin', input: Empty, output: AssistantAdmin });
export const setAssistantAdmin = endpoint({
  method: 'PUT',
  path: '/api/admin/assistant-chat',
  access: 'admin',
  input: z.object({ enabled: z.boolean().optional(), retentionDays: z.number().int().min(ASSISTANT_RETENTION_MIN_DAYS).max(ASSISTANT_RETENTION_MAX_DAYS).optional() }),
  output: AssistantAdmin,
});
