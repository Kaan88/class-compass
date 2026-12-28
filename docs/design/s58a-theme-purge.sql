-- DRAFT of the S58a purge (D-337, planned), not a migration: nothing runs this file but its test
-- (tests/server/theme-purge.test.ts). At S58a's final rebase run
--   npm run db:generate -- --custom --name s58_theme_purge
-- copy the statements below into the generated file, point the test at it and delete this draft.
--
-- Only the six picture themes stay. The audit row comes first, so it says what changes, and only when there
-- is something to purge: a new database gets none. A stored Assistant chat with a theme in it counts too,
-- because `beforeThemePurge` reads this row to know which waiting theme cards are from before the update.
INSERT OR IGNORE INTO `audit_events` (`id`, `at`, `actor_type`, `action`, `entity`, `after_json`)
SELECT
  '019b5a00-0000-7000-8a00-000000000058',
  CAST(unixepoch('subsec') * 1000 AS INTEGER),
  'system',
  'theme.purge',
  'custom_theme',
  json_object(
    'to', 'explorer',
    'movedClassIds', json((SELECT json_group_array(`id`) FROM (SELECT `id` FROM `classes` WHERE `theme` NOT IN ('explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk') ORDER BY `id`))),
    'movedBoard', json(CASE WHEN EXISTS (SELECT 1 FROM `super_speakers_settings` WHERE `theme` NOT IN ('explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk')) THEN 'true' ELSE 'false' END),
    'deletedThemes', json((SELECT json_group_array(json_object('key', `key`, 'status', `status`)) FROM (SELECT `key`, `status` FROM `custom_themes` ORDER BY `key`)))
  )
WHERE EXISTS (SELECT 1 FROM `classes` WHERE `theme` NOT IN ('explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk'))
  OR EXISTS (SELECT 1 FROM `super_speakers_settings` WHERE `theme` NOT IN ('explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk'))
  OR EXISTS (SELECT 1 FROM `custom_themes`)
  OR EXISTS (SELECT 1 FROM `assistant_messages` WHERE `tool_calls_json` LIKE '%"import_theme_draft"%' OR `tool_calls_json` LIKE '%"preview_theme"%');
--> statement-breakpoint
UPDATE `classes` SET `theme` = 'explorer', `updated_at` = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE `theme` NOT IN ('explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk');
--> statement-breakpoint
UPDATE `super_speakers_settings` SET `theme` = 'explorer', `updated_at` = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE `theme` NOT IN ('explorer', 'deepsea', 'football', 'arena', 'popstage', 'strawberry-milk');
--> statement-breakpoint
-- As deleting a draft in the app does: the administrators' notices about a waiting draft are done.
UPDATE `notifications` SET `read_at` = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE `category` = 'themeApproval' AND `read_at` IS NULL;
--> statement-breakpoint
DELETE FROM `custom_themes`;
