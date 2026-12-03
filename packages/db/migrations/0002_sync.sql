ALTER TABLE `notes` ADD COLUMN `done` integer NOT NULL DEFAULT 0;

-- Append-only change log. Clients sync by cursor: "changes after seq N".
-- A row only names the entity; readers join back to `notes` for its current
-- state (a missing note means it was deleted).
CREATE TABLE `changes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT,
	`entity` text NOT NULL,
	`entity_id` text NOT NULL,
	`created_at` text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX `changes_entity_id_seq` ON `changes` (`entity_id`, `seq`);

CREATE TRIGGER `notes_after_insert` AFTER INSERT ON `notes`
BEGIN
	INSERT INTO `changes` (`entity`, `entity_id`) VALUES ('note', NEW.`id`);
END;

CREATE TRIGGER `notes_after_update` AFTER UPDATE ON `notes`
BEGIN
	INSERT INTO `changes` (`entity`, `entity_id`) VALUES ('note', NEW.`id`);
END;

CREATE TRIGGER `notes_after_delete` AFTER DELETE ON `notes`
BEGIN
	INSERT INTO `changes` (`entity`, `entity_id`) VALUES ('note', OLD.`id`);
END;
