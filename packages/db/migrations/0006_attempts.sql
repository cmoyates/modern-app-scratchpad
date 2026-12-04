-- Attempts (#36): one subject taking one pinned assessment version. Scoped
-- to `owner_id` (the assessor) like subjects. Status moves are checked by
-- `AttemptsRepo` and refused again here (`canTransition` in
-- `@repo/domain/attempts` is the same table).
CREATE TABLE `attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`subject_id` text NOT NULL REFERENCES `subjects` (`id`),
	`definition_id` text NOT NULL,
	`definition_version` integer NOT NULL,
	`status` text NOT NULL DEFAULT 'created' CHECK (`status` IN ('created', 'live', 'completed', 'incomplete', 'discarded')),
	`session_id` text,
	`created_at` text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	`started_at` text,
	`ended_at` text,
	`updated_at` text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	FOREIGN KEY (`definition_id`, `definition_version`)
		REFERENCES `assessment_definition_versions` (`definition_id`, `version`)
);

CREATE INDEX `attempts_owner_subject_created_at` ON `attempts` (`owner_id`, `subject_id`, `created_at`);

-- A final attempt never changes again.
CREATE TRIGGER `attempts_final_is_final`
BEFORE UPDATE ON `attempts`
WHEN OLD.`status` IN ('completed', 'incomplete', 'discarded')
BEGIN
	SELECT RAISE(ABORT, 'a finished attempt is immutable');
END;

CREATE TRIGGER `attempts_legal_transitions`
BEFORE UPDATE OF `status` ON `attempts`
WHEN NEW.`status` <> OLD.`status` AND NOT (
	(OLD.`status` = 'created' AND NEW.`status` IN ('live', 'discarded'))
	OR (OLD.`status` = 'live' AND NEW.`status` IN ('completed', 'incomplete', 'discarded'))
)
BEGIN
	SELECT RAISE(ABORT, 'illegal attempt status transition');
END;

-- What an attempt is (whose, who, which version) is fixed at creation.
CREATE TRIGGER `attempts_pinned`
BEFORE UPDATE OF `owner_id`, `subject_id`, `definition_id`, `definition_version` ON `attempts`
WHEN NEW.`owner_id` <> OLD.`owner_id`
	OR NEW.`subject_id` <> OLD.`subject_id`
	OR NEW.`definition_id` <> OLD.`definition_id`
	OR NEW.`definition_version` <> OLD.`definition_version`
BEGIN
	SELECT RAISE(ABORT, 'an attempt''s subject and version are pinned');
END;
