-- Subjects: the people an assessor assesses (#35). `owner_id` is the Better
-- Auth user id (that user lives in the Auth Worker's own D1, so no foreign
-- key). Every query filters on it. Archived rows keep `archived_at`.
CREATE TABLE `subjects` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`display_name` text NOT NULL,
	`reference` text,
	`archived_at` text,
	`created_at` text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	`updated_at` text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX `subjects_owner_created_at` ON `subjects` (`owner_id`, `created_at`);
