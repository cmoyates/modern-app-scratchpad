-- The assessment library (#27): stimulus images and versioned definitions.
-- Global, seeded and read-only. The image bytes live in R2 under
-- `stimuli/<id>`; these rows hold what geometry and delivery need.

-- `id` is the SHA-256 of the bytes (lowercase hex), so a key never changes
-- meaning.
CREATE TABLE `stimulus_assets` (
	`id` text PRIMARY KEY NOT NULL CHECK (length(`id`) = 64),
	`content_type` text NOT NULL CHECK (`content_type` IN ('image/webp', 'image/png', 'image/jpeg')),
	`width` integer NOT NULL CHECK (`width` > 0),
	`height` integer NOT NULL CHECK (`height` > 0),
	`byte_size` integer NOT NULL CHECK (`byte_size` > 0),
	`created_at` text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE `assessment_definitions` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`created_at` text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One row per published version. `content` is JSON: `{ options, questions }`
-- (`AssessmentVersionContentSchema`). An attempt pins (definition, version).
CREATE TABLE `assessment_definition_versions` (
	`definition_id` text NOT NULL REFERENCES `assessment_definitions` (`id`),
	`version` integer NOT NULL CHECK (`version` >= 1),
	`content` text NOT NULL CHECK (json_valid(`content`)),
	`created_at` text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	PRIMARY KEY (`definition_id`, `version`)
);

-- Published versions and assets never change: a fix is a new version or a
-- new asset. An attempt replays against exactly what it pinned.
CREATE TRIGGER `assessment_definition_versions_no_update`
BEFORE UPDATE ON `assessment_definition_versions`
BEGIN
	SELECT RAISE(ABORT, 'assessment versions are immutable');
END;

CREATE TRIGGER `assessment_definition_versions_no_delete`
BEFORE DELETE ON `assessment_definition_versions`
BEGIN
	SELECT RAISE(ABORT, 'assessment versions are immutable');
END;

CREATE TRIGGER `stimulus_assets_no_update`
BEFORE UPDATE ON `stimulus_assets`
BEGIN
	SELECT RAISE(ABORT, 'stimulus assets are immutable');
END;

CREATE TRIGGER `stimulus_assets_no_delete`
BEFORE DELETE ON `stimulus_assets`
BEGIN
	SELECT RAISE(ABORT, 'stimulus assets are immutable');
END;
