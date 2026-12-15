ALTER TABLE `memberships` ADD `qr_code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `memberships_qr_code_uq` ON `memberships` (`qr_code`) WHERE "memberships"."qr_code" is not null;