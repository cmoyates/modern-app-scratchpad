-- An attempt's results (#40), written once by its session's finalization: one
-- D1 batch that adds the taps and answers and ends the attempt. Rows carry the
-- session that wrote them, and are accepted only while that session's attempt
-- is live, so a retried or stale finalize can't add to a finished attempt.

-- How the session ended, beside the status it set (`incomplete` covers both
-- save and exit and a timeout). Null for an attempt cancelled before it
-- started. Set in the same update as the final status.
ALTER TABLE `attempts` ADD COLUMN `session_outcome` text CHECK (`session_outcome` IN ('completed', 'saved_incomplete', 'expired_incomplete', 'discarded'));

-- Every tap, in session order: the latest on a question is its answer, the
-- earlier ones are its replacement history. Raw normalized point, the region
-- the session's hit test chose (null = no target) and who entered it.
CREATE TABLE `attempt_taps` (
	`attempt_id` text NOT NULL REFERENCES `attempts` (`id`),
	`command_id` text NOT NULL,
	`session_id` text NOT NULL,
	`ordinal` integer NOT NULL,
	`question_id` text NOT NULL,
	`entered_by` text NOT NULL CHECK (`entered_by` IN ('presenter', 'viewer')),
	`x` real NOT NULL,
	`y` real NOT NULL,
	`region_id` text,
	`tapped_at` text NOT NULL,
	PRIMARY KEY (`attempt_id`, `command_id`)
);

CREATE UNIQUE INDEX `attempt_taps_order` ON `attempt_taps` (`attempt_id`, `ordinal`);

-- One row per answered question: its answer (the latest tap) and its score.
-- `correct` is null when the question has no single correct region.
CREATE TABLE `attempt_answers` (
	`attempt_id` text NOT NULL REFERENCES `attempts` (`id`),
	`question_id` text NOT NULL,
	`session_id` text NOT NULL,
	`question_index` integer NOT NULL,
	`command_id` text NOT NULL,
	`region_id` text,
	`correct` integer CHECK (`correct` IN (0, 1)),
	PRIMARY KEY (`attempt_id`, `question_id`),
	FOREIGN KEY (`attempt_id`, `command_id`) REFERENCES `attempt_taps` (`attempt_id`, `command_id`)
);

CREATE TRIGGER `attempt_taps_from_live_session`
BEFORE INSERT ON `attempt_taps`
WHEN NOT EXISTS (
	SELECT 1 FROM `attempts`
	WHERE `id` = NEW.`attempt_id` AND `status` = 'live' AND `session_id` = NEW.`session_id`
)
BEGIN
	SELECT RAISE(ABORT, 'results are written only by the attempt''s live session');
END;

CREATE TRIGGER `attempt_answers_from_live_session`
BEFORE INSERT ON `attempt_answers`
WHEN NOT EXISTS (
	SELECT 1 FROM `attempts`
	WHERE `id` = NEW.`attempt_id` AND `status` = 'live' AND `session_id` = NEW.`session_id`
)
BEGIN
	SELECT RAISE(ABORT, 'results are written only by the attempt''s live session');
END;

CREATE TRIGGER `attempt_taps_immutable`
BEFORE UPDATE ON `attempt_taps`
BEGIN
	SELECT RAISE(ABORT, 'attempt results are immutable');
END;

CREATE TRIGGER `attempt_taps_permanent`
BEFORE DELETE ON `attempt_taps`
BEGIN
	SELECT RAISE(ABORT, 'attempt results are immutable');
END;

CREATE TRIGGER `attempt_answers_immutable`
BEFORE UPDATE ON `attempt_answers`
BEGIN
	SELECT RAISE(ABORT, 'attempt results are immutable');
END;

CREATE TRIGGER `attempt_answers_permanent`
BEFORE DELETE ON `attempt_answers`
BEGIN
	SELECT RAISE(ABORT, 'attempt results are immutable');
END;
