CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`value_type` text NOT NULL,
	`scope` text DEFAULT 'system' NOT NULL,
	`is_secret` integer DEFAULT false NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`storage_path` text NOT NULL,
	`original_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`sha256` text NOT NULL,
	`consent_at` text,
	`consent_by` text,
	`created_by` text,
	`deleted_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`consent_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "attachments_size_ck" CHECK("attachments"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attachments_path_uq` ON `attachments` (`storage_path`);--> statement-breakpoint
CREATE INDEX `attachments_owner_idx` ON `attachments` (`owner_type`,`owner_id`);--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`id` text NOT NULL,
	`actor_user_id` text,
	`actor_username` text DEFAULT 'system' NOT NULL,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text,
	`summary_ar` text DEFAULT '' NOT NULL,
	`summary_en` text DEFAULT '' NOT NULL,
	`before_json` text,
	`after_json` text,
	`reason` text,
	`source` text DEFAULT 'ui' NOT NULL,
	`idempotency_key` text,
	`session_id` text,
	`prev_hash` text,
	`entry_hash` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `audit_logs_id_uq` ON `audit_logs` (`id`);--> statement-breakpoint
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entity_type`,`entity_id`,`seq`);--> statement-breakpoint
CREATE INDEX `audit_logs_actor_idx` ON `audit_logs` (`actor_user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_action_time_idx` ON `audit_logs` (`action`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_created_idx` ON `audit_logs` (`created_at`);--> statement-breakpoint
CREATE TABLE `business_rule_history` (
	`id` text PRIMARY KEY NOT NULL,
	`rule_key` text NOT NULL,
	`version` integer NOT NULL,
	`before_json` text,
	`after_json` text NOT NULL,
	`reason` text NOT NULL,
	`changed_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`changed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "business_rule_reason_ck" CHECK(length(trim("business_rule_history"."reason")) >= 3)
);
--> statement-breakpoint
CREATE INDEX `business_rule_history_key_idx` ON `business_rule_history` (`rule_key`,`version`);--> statement-breakpoint
CREATE TABLE `business_rules` (
	`key` text PRIMARY KEY NOT NULL,
	`module` text NOT NULL,
	`value_json` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `currencies` (
	`code` text PRIMARY KEY NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`symbol` text NOT NULL,
	`symbol_ar` text NOT NULL,
	`fraction_digits` integer DEFAULT 2 NOT NULL,
	`exchange_rate_to_base_micros` integer DEFAULT 1000000 NOT NULL,
	`is_base` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT "currencies_fraction_digits_ck" CHECK("currencies"."fraction_digits" between 0 and 3),
	CONSTRAINT "currencies_rate_ck" CHECK("currencies"."exchange_rate_to_base_micros" > 0)
);
--> statement-breakpoint
CREATE TABLE `gym_profile` (
	`id` text PRIMARY KEY DEFAULT 'main' NOT NULL,
	`name` text NOT NULL,
	`name_en` text,
	`legal_name` text,
	`logo_path` text,
	`address` text DEFAULT '' NOT NULL,
	`city` text,
	`country` text DEFAULT 'EG' NOT NULL,
	`phone` text NOT NULL,
	`phone_alt` text,
	`email` text,
	`website` text,
	`tax_registration_no` text,
	`commercial_registration_no` text,
	`default_currency_code` text DEFAULT 'EGP' NOT NULL,
	`timezone` text DEFAULT 'Africa/Cairo' NOT NULL,
	`date_format` text DEFAULT 'yyyy-MM-dd' NOT NULL,
	`number_format` text DEFAULT 'latn' NOT NULL,
	`week_starts_on` integer DEFAULT 6 NOT NULL,
	`working_hours_json` text DEFAULT '{}' NOT NULL,
	`holidays_json` text DEFAULT '[]' NOT NULL,
	`contact_links_json` text DEFAULT '{}' NOT NULL,
	`setup_completed_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`default_currency_code`) REFERENCES `currencies`(`code`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "gym_profile_week_start_ck" CHECK("gym_profile"."week_starts_on" between 0 and 6),
	CONSTRAINT "gym_profile_singleton_ck" CHECK("gym_profile"."id" = 'main')
);
--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`operation` text NOT NULL,
	`key` text NOT NULL,
	`actor_user_id` text,
	`request_hash` text NOT NULL,
	`status` text DEFAULT 'completed' NOT NULL,
	`response_json` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	PRIMARY KEY(`operation`, `key`),
	CONSTRAINT "idempotency_key_len_ck" CHECK(length("idempotency_keys"."key") between 8 and 128)
);
--> statement-breakpoint
CREATE TABLE `module_controls` (
	`module_key` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`hidden_from_menu` integer DEFAULT false NOT NULL,
	`allowed_role_ids_json` text DEFAULT '[]' NOT NULL,
	`settings_json` text DEFAULT '{}' NOT NULL,
	`notification_prefs_json` text DEFAULT '{}' NOT NULL,
	`updated_by` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `permissions` (
	`key` text PRIMARY KEY NOT NULL,
	`module` text NOT NULL,
	`action` text NOT NULL,
	`label_ar` text NOT NULL,
	`label_en` text NOT NULL,
	`is_sensitive` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `permissions_module_idx` ON `permissions` (`module`);--> statement-breakpoint
CREATE TABLE `print_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`document_type` text NOT NULL,
	`name` text NOT NULL,
	`paper_size` text DEFAULT 'A4' NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`updated_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `print_templates_type_idx` ON `print_templates` (`document_type`,`is_default`);--> statement-breakpoint
CREATE TABLE `report_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`report_key` text NOT NULL,
	`name` text NOT NULL,
	`owner_user_id` text,
	`is_shared` integer DEFAULT false NOT NULL,
	`is_favorite` integer DEFAULT false NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `report_templates_lookup_idx` ON `report_templates` (`report_key`,`owner_user_id`);--> statement-breakpoint
CREATE TABLE `role_permissions` (
	`role_id` text NOT NULL,
	`permission_key` text NOT NULL,
	PRIMARY KEY(`role_id`, `permission_key`),
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`permission_key`) REFERENCES `permissions`(`key`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `role_permissions_perm_idx` ON `role_permissions` (`permission_key`);--> statement-breakpoint
CREATE TABLE `roles` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name_ar` text NOT NULL,
	`name_en` text NOT NULL,
	`description` text,
	`is_system` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `roles_key_uq` ON `roles` ("key" collate nocase);--> statement-breakpoint
CREATE TABLE `sequences` (
	`name` text PRIMARY KEY NOT NULL,
	`prefix` text NOT NULL,
	`next_value` integer DEFAULT 1 NOT NULL,
	`padding` integer DEFAULT 6 NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT "sequences_next_ck" CHECK("sequences"."next_value" >= 1),
	CONSTRAINT "sequences_padding_ck" CHECK("sequences"."padding" between 3 and 12)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` text NOT NULL,
	`token_version` integer DEFAULT 1 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`last_activity_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`expires_at` text NOT NULL,
	`idle_expires_at` text NOT NULL,
	`locked_at` text,
	`revoked_at` text,
	`revoke_reason` text,
	`client_info` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_uq` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`,`revoked_at`);--> statement-breakpoint
CREATE INDEX `sessions_expiry_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `setting_history` (
	`id` text PRIMARY KEY NOT NULL,
	`setting_key` text NOT NULL,
	`old_value_json` text,
	`new_value_json` text,
	`reason` text,
	`changed_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`changed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `setting_history_key_idx` ON `setting_history` (`setting_key`,`created_at`);--> statement-breakpoint
CREATE TABLE `system_events` (
	`id` text PRIMARY KEY NOT NULL,
	`level` text NOT NULL,
	`category` text NOT NULL,
	`code` text NOT NULL,
	`message` text NOT NULL,
	`context_json` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `system_events_time_idx` ON `system_events` (`created_at`);--> statement-breakpoint
CREATE INDEX `system_events_level_idx` ON `system_events` (`level`,`category`,`created_at`);--> statement-breakpoint
CREATE TABLE `theme_presets` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`name_ar` text NOT NULL,
	`mode` text NOT NULL,
	`is_built_in` integer DEFAULT false NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`owner_user_id` text,
	`definition_json` text NOT NULL,
	`created_by` text,
	`archived_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `theme_presets_key_uq` ON `theme_presets` (`key`);--> statement-breakpoint
CREATE INDEX `theme_presets_owner_idx` ON `theme_presets` (`owner_user_id`,`archived_at`);--> statement-breakpoint
CREATE TABLE `user_permissions` (
	`user_id` text NOT NULL,
	`permission_key` text NOT NULL,
	`effect` text NOT NULL,
	`reason` text,
	`granted_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	PRIMARY KEY(`user_id`, `permission_key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`permission_key`) REFERENCES `permissions`(`key`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`granted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `user_preferences` (
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	PRIMARY KEY(`user_id`, `key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`username_norm` text NOT NULL,
	`display_name` text NOT NULL,
	`password_hash` text NOT NULL,
	`password_algo` text DEFAULT 'argon2id' NOT NULL,
	`password_changed_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`role_id` text NOT NULL,
	`phone` text,
	`email` text,
	`status` text DEFAULT 'active' NOT NULL,
	`failed_login_count` integer DEFAULT 0 NOT NULL,
	`locked_until` text,
	`last_login_at` text,
	`last_logout_at` text,
	`recovery_key_hash` text,
	`recovery_key_issued_at` text,
	`recovery_used_at` text,
	`must_change_password` integer DEFAULT false NOT NULL,
	`token_version` integer DEFAULT 1 NOT NULL,
	`archived_at` text,
	`archived_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`archived_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "users_failed_count_ck" CHECK("users"."failed_login_count" >= 0),
	CONSTRAINT "users_username_ck" CHECK(length(trim("users"."username")) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_norm_uq` ON `users` (`username_norm`);--> statement-breakpoint
CREATE INDEX `users_role_idx` ON `users` (`role_id`);--> statement-breakpoint
CREATE INDEX `users_status_idx` ON `users` (`status`,`archived_at`);--> statement-breakpoint
CREATE TABLE `attendance` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`membership_id` text,
	`check_in_at` text NOT NULL,
	`check_out_at` text,
	`business_date` text NOT NULL,
	`method` text NOT NULL,
	`is_manual_override` integer DEFAULT false NOT NULL,
	`override_reason` text,
	`duration_minutes` integer,
	`checked_in_by` text,
	`checked_out_by` text,
	`notes` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`checked_in_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`checked_out_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "attendance_checkout_order_ck" CHECK("attendance"."check_out_at" is null or "attendance"."check_out_at" >= "attendance"."check_in_at"),
	CONSTRAINT "attendance_duration_ck" CHECK("attendance"."duration_minutes" is null or "attendance"."duration_minutes" >= 0),
	CONSTRAINT "attendance_override_reason_ck" CHECK("attendance"."is_manual_override" = 0 or length(trim(coalesce("attendance"."override_reason",''))) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attendance_one_open_per_member_uq` ON `attendance` (`member_id`) WHERE "attendance"."check_out_at" is null;--> statement-breakpoint
CREATE INDEX `attendance_business_date_idx` ON `attendance` (`business_date`);--> statement-breakpoint
CREATE INDEX `attendance_check_in_idx` ON `attendance` (`check_in_at`);--> statement-breakpoint
CREATE INDEX `attendance_member_time_idx` ON `attendance` (`member_id`,`check_in_at`);--> statement-breakpoint
CREATE INDEX `attendance_membership_idx` ON `attendance` (`membership_id`);--> statement-breakpoint
CREATE INDEX `attendance_open_idx` ON `attendance` (`check_in_at`) WHERE "attendance"."check_out_at" is null;--> statement-breakpoint
CREATE TABLE `attendance_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`lookup_value` text DEFAULT '' NOT NULL,
	`member_id` text,
	`membership_id` text,
	`attempted_at` text NOT NULL,
	`method` text NOT NULL,
	`outcome` text NOT NULL,
	`reason_code` text NOT NULL,
	`message_ar` text NOT NULL,
	`message_en` text NOT NULL,
	`actor_user_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `attendance_attempts_time_idx` ON `attendance_attempts` (`attempted_at`);--> statement-breakpoint
CREATE INDEX `attendance_attempts_outcome_idx` ON `attendance_attempts` (`outcome`,`reason_code`,`attempted_at`);--> statement-breakpoint
CREATE INDEX `attendance_attempts_member_idx` ON `attendance_attempts` (`member_id`,`attempted_at`);--> statement-breakpoint
CREATE TABLE `member_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`attachment_id` text NOT NULL,
	`doc_type` text DEFAULT 'other' NOT NULL,
	`notes` text,
	`uploaded_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `member_documents_member_idx` ON `member_documents` (`member_id`);--> statement-breakpoint
CREATE TABLE `member_merge_records` (
	`id` text PRIMARY KEY NOT NULL,
	`source_member_id` text NOT NULL,
	`target_member_id` text NOT NULL,
	`review_json` text NOT NULL,
	`moved_counts_json` text NOT NULL,
	`reason` text NOT NULL,
	`merged_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`source_member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`target_member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`merged_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "member_merge_distinct_ck" CHECK("member_merge_records"."source_member_id" <> "member_merge_records"."target_member_id"),
	CONSTRAINT "member_merge_reason_ck" CHECK(length(trim("member_merge_records"."reason")) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `member_merge_source_uq` ON `member_merge_records` (`source_member_id`);--> statement-breakpoint
CREATE TABLE `member_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`note` text NOT NULL,
	`visibility` text DEFAULT 'staff' NOT NULL,
	`is_pinned` integer DEFAULT false NOT NULL,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "member_notes_len_ck" CHECK(length(trim("member_notes"."note")) >= 1)
);
--> statement-breakpoint
CREATE INDEX `member_notes_member_idx` ON `member_notes` (`member_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`member_no` text NOT NULL,
	`full_name` text NOT NULL,
	`full_name_en` text,
	`search_norm` text DEFAULT '' NOT NULL,
	`photo_attachment_id` text,
	`phone` text NOT NULL,
	`phone_alt` text,
	`phone_norm` text DEFAULT '' NOT NULL,
	`email` text,
	`birth_date` text,
	`gender` text,
	`national_id` text,
	`address` text,
	`join_date` text NOT NULL,
	`referral_source` text,
	`referred_by_member_id` text,
	`assigned_trainer_id` text,
	`notes` text,
	`status` text DEFAULT 'active' NOT NULL,
	`emergency_contact_name` text,
	`emergency_contact_phone` text,
	`emergency_contact_relation` text,
	`medical_notes` text,
	`is_minor` integer DEFAULT false NOT NULL,
	`guardian_name` text,
	`guardian_phone` text,
	`guardian_relation` text,
	`progress_photo_consent` integer DEFAULT false NOT NULL,
	`progress_photo_consent_at` text,
	`barcode` text NOT NULL,
	`qr_code` text NOT NULL,
	`sales_rep_user_id` text,
	`archived_at` text,
	`archived_by` text,
	`archive_reason` text,
	`merged_into_member_id` text,
	`created_by` text,
	`updated_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`photo_attachment_id`) REFERENCES `attachments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`referred_by_member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sales_rep_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`archived_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`merged_into_member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "members_name_ck" CHECK(length(trim("members"."full_name")) >= 2),
	CONSTRAINT "members_phone_ck" CHECK(length(trim("members"."phone")) >= 5),
	CONSTRAINT "members_minor_guardian_ck" CHECK("members"."is_minor" = 0 or (length(trim(coalesce("members"."guardian_name",''))) >= 2 and length(trim(coalesce("members"."guardian_phone",''))) >= 5))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `members_member_no_uq` ON `members` (`member_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_barcode_uq` ON `members` (`barcode`);--> statement-breakpoint
CREATE UNIQUE INDEX `members_qr_uq` ON `members` (`qr_code`);--> statement-breakpoint
CREATE INDEX `members_status_archive_idx` ON `members` (`status`,`archived_at`);--> statement-breakpoint
CREATE INDEX `members_join_date_idx` ON `members` (`join_date`);--> statement-breakpoint
CREATE INDEX `members_phone_norm_idx` ON `members` (`phone_norm`);--> statement-breakpoint
CREATE INDEX `members_name_idx` ON `members` (`full_name`);--> statement-breakpoint
CREATE INDEX `members_trainer_idx` ON `members` (`assigned_trainer_id`);--> statement-breakpoint
CREATE INDEX `members_created_idx` ON `members` (`created_at`);--> statement-breakpoint
CREATE TABLE `membership_events` (
	`id` text PRIMARY KEY NOT NULL,
	`membership_id` text NOT NULL,
	`member_id` text NOT NULL,
	`event_type` text NOT NULL,
	`before_json` text,
	`after_json` text,
	`amount_minor` integer,
	`reason` text,
	`actor_user_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `membership_events_ms_idx` ON `membership_events` (`membership_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `membership_events_member_idx` ON `membership_events` (`member_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `membership_freezes` (
	`id` text PRIMARY KEY NOT NULL,
	`membership_id` text NOT NULL,
	`member_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`requested_days` integer NOT NULL,
	`applied_days` integer DEFAULT 0 NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`approved_by` text,
	`created_by` text,
	`ended_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "membership_freezes_days_ck" CHECK("membership_freezes"."requested_days" > 0 and "membership_freezes"."applied_days" >= 0),
	CONSTRAINT "membership_freezes_reason_ck" CHECK(length(trim("membership_freezes"."reason")) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `membership_freezes_one_active_uq` ON `membership_freezes` (`membership_id`) WHERE "membership_freezes"."status" = 'active';--> statement-breakpoint
CREATE INDEX `membership_freezes_member_idx` ON `membership_freezes` (`member_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `membership_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text,
	`description` text,
	`kind` text NOT NULL,
	`duration_days` integer,
	`duration_months` integer,
	`visit_count` integer,
	`price_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`tax_rate_bps` integer DEFAULT 0 NOT NULL,
	`allowed_days_json` text,
	`allowed_start_time` text,
	`allowed_end_time` text,
	`included_services_json` text DEFAULT '[]' NOT NULL,
	`max_freeze_days` integer DEFAULT 0 NOT NULL,
	`max_freezes_per_term` integer DEFAULT 0 NOT NULL,
	`min_freeze_days` integer DEFAULT 1 NOT NULL,
	`grace_period_days` integer DEFAULT 0 NOT NULL,
	`max_discount_bps` integer DEFAULT 10000 NOT NULL,
	`allow_installments` integer DEFAULT true NOT NULL,
	`renewal_within_days` integer DEFAULT 30 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`archived_at` text,
	`created_by` text,
	`updated_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "plans_price_ck" CHECK("membership_plans"."price_minor" >= 0),
	CONSTRAINT "plans_tax_ck" CHECK("membership_plans"."tax_rate_bps" between 0 and 10000),
	CONSTRAINT "plans_discount_ck" CHECK("membership_plans"."max_discount_bps" between 0 and 10000),
	CONSTRAINT "plans_duration_days_ck" CHECK("membership_plans"."duration_days" is null or "membership_plans"."duration_days" > 0),
	CONSTRAINT "plans_duration_months_ck" CHECK("membership_plans"."duration_months" is null or "membership_plans"."duration_months" > 0),
	CONSTRAINT "plans_visits_ck" CHECK("membership_plans"."visit_count" is null or "membership_plans"."visit_count" > 0),
	CONSTRAINT "plans_has_term_ck" CHECK("membership_plans"."duration_days" is not null or "membership_plans"."duration_months" is not null or "membership_plans"."visit_count" is not null),
	CONSTRAINT "plans_freeze_ck" CHECK("membership_plans"."max_freeze_days" >= 0 and "membership_plans"."max_freezes_per_term" >= 0 and "membership_plans"."min_freeze_days" >= 1 and "membership_plans"."grace_period_days" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `membership_plans_code_uq` ON `membership_plans` (`code`);--> statement-breakpoint
CREATE INDEX `membership_plans_active_idx` ON `membership_plans` (`is_active`,`archived_at`,`sort_order`);--> statement-breakpoint
CREATE TABLE `memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`membership_no` text NOT NULL,
	`member_id` text NOT NULL,
	`plan_id` text NOT NULL,
	`parent_membership_id` text,
	`operation` text DEFAULT 'new' NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`base_end_date` text NOT NULL,
	`total_visits` integer,
	`used_visits` integer DEFAULT 0 NOT NULL,
	`frozen_days_used` integer DEFAULT 0 NOT NULL,
	`freeze_count` integer DEFAULT 0 NOT NULL,
	`list_price_minor` integer DEFAULT 0 NOT NULL,
	`discount_minor` integer DEFAULT 0 NOT NULL,
	`discount_reason` text,
	`credit_minor` integer DEFAULT 0 NOT NULL,
	`fee_minor` integer DEFAULT 0 NOT NULL,
	`net_amount_minor` integer DEFAULT 0 NOT NULL,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`total_amount_minor` integer DEFAULT 0 NOT NULL,
	`paid_amount_minor` integer DEFAULT 0 NOT NULL,
	`refunded_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`lifecycle` text DEFAULT 'active' NOT NULL,
	`suspended_reason` text,
	`cancelled_at` text,
	`cancelled_by` text,
	`cancellation_reason` text,
	`sales_rep_user_id` text,
	`trainer_id` text,
	`invoice_id` text,
	`notes` text,
	`created_by` text,
	`updated_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`plan_id`) REFERENCES `membership_plans`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`parent_membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cancelled_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sales_rep_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "memberships_dates_ck" CHECK("memberships"."end_date" >= "memberships"."start_date" and "memberships"."base_end_date" >= "memberships"."start_date"),
	CONSTRAINT "memberships_visits_ck" CHECK("memberships"."used_visits" >= 0 and ("memberships"."total_visits" is null or ("memberships"."total_visits" > 0 and "memberships"."used_visits" <= "memberships"."total_visits"))),
	CONSTRAINT "memberships_money_ck" CHECK("memberships"."list_price_minor" >= 0 and "memberships"."discount_minor" >= 0 and "memberships"."credit_minor" >= 0 and "memberships"."fee_minor" >= 0 and "memberships"."net_amount_minor" >= 0 and "memberships"."tax_minor" >= 0 and "memberships"."total_amount_minor" >= 0 and "memberships"."paid_amount_minor" >= 0 and "memberships"."refunded_minor" >= 0),
	CONSTRAINT "memberships_discount_cap_ck" CHECK("memberships"."discount_minor" <= "memberships"."list_price_minor" + "memberships"."fee_minor"),
	CONSTRAINT "memberships_paid_cap_ck" CHECK("memberships"."paid_amount_minor" <= "memberships"."total_amount_minor")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memberships_no_uq` ON `memberships` (`membership_no`);--> statement-breakpoint
CREATE INDEX `memberships_member_lifecycle_idx` ON `memberships` (`member_id`,`lifecycle`,`end_date`);--> statement-breakpoint
CREATE INDEX `memberships_end_date_idx` ON `memberships` (`lifecycle`,`end_date`);--> statement-breakpoint
CREATE INDEX `memberships_start_end_idx` ON `memberships` (`member_id`,`start_date`,`end_date`);--> statement-breakpoint
CREATE INDEX `memberships_plan_idx` ON `memberships` (`plan_id`);--> statement-breakpoint
CREATE INDEX `memberships_created_idx` ON `memberships` (`created_at`);--> statement-breakpoint
CREATE INDEX `memberships_sales_idx` ON `memberships` (`sales_rep_user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `cash_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_no` text NOT NULL,
	`cashbox_id` text NOT NULL,
	`payment_method_id` text,
	`direction` text NOT NULL,
	`entry_kind` text NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`signed_amount_minor` integer NOT NULL,
	`balance_after_minor` integer NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`income_category_id` text,
	`expense_category_id` text,
	`is_operational` integer DEFAULT true NOT NULL,
	`transfer_group_id` text,
	`reverses_id` text,
	`source_type` text NOT NULL,
	`source_id` text,
	`idempotency_key` text,
	`occurred_at` text NOT NULL,
	`business_date` text NOT NULL,
	`status` text DEFAULT 'posted' NOT NULL,
	`approved_by` text,
	`approved_at` text,
	`reason` text,
	`description` text NOT NULL,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`cashbox_id`) REFERENCES `cashboxes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`income_category_id`) REFERENCES `income_categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`expense_category_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reverses_id`) REFERENCES `cash_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cash_transactions_amount_ck" CHECK("cash_transactions"."amount_minor" > 0),
	CONSTRAINT "cash_transactions_sign_ck" CHECK(("cash_transactions"."direction" = 'in' and "cash_transactions"."signed_amount_minor" = "cash_transactions"."amount_minor") or ("cash_transactions"."direction" = 'out' and "cash_transactions"."signed_amount_minor" = -"cash_transactions"."amount_minor")),
	CONSTRAINT "cash_transactions_reversal_reason_ck" CHECK("cash_transactions"."entry_kind" not in ('reversal','adjustment','day_close_adjustment') or length(trim(coalesce("cash_transactions"."reason",''))) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cash_transactions_entry_no_uq` ON `cash_transactions` (`entry_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `cash_transactions_reverses_uq` ON `cash_transactions` (`reverses_id`) WHERE "cash_transactions"."reverses_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `cash_transactions_source_uq` ON `cash_transactions` (`source_type`,`source_id`,`direction`,`entry_kind`) WHERE "cash_transactions"."source_id" is not null;--> statement-breakpoint
CREATE INDEX `cash_transactions_cashbox_time_idx` ON `cash_transactions` (`cashbox_id`,`business_date`,`created_at`);--> statement-breakpoint
CREATE INDEX `cash_transactions_date_status_idx` ON `cash_transactions` (`business_date`,`status`,`is_operational`);--> statement-breakpoint
CREATE INDEX `cash_transactions_kind_idx` ON `cash_transactions` (`entry_kind`,`business_date`);--> statement-breakpoint
CREATE INDEX `cash_transactions_transfer_idx` ON `cash_transactions` (`transfer_group_id`);--> statement-breakpoint
CREATE TABLE `cashbox_closures` (
	`id` text PRIMARY KEY NOT NULL,
	`cashbox_id` text NOT NULL,
	`business_date` text NOT NULL,
	`expected_balance_minor` integer NOT NULL,
	`counted_balance_minor` integer NOT NULL,
	`variance_minor` integer DEFAULT 0 NOT NULL,
	`total_in_minor` integer DEFAULT 0 NOT NULL,
	`total_out_minor` integer DEFAULT 0 NOT NULL,
	`transaction_count` integer DEFAULT 0 NOT NULL,
	`adjustment_transaction_id` text,
	`notes` text,
	`closed_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`cashbox_id`) REFERENCES `cashboxes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`adjustment_transaction_id`) REFERENCES `cash_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`closed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "cashbox_closures_totals_ck" CHECK("cashbox_closures"."total_in_minor" >= 0 and "cashbox_closures"."total_out_minor" >= 0 and "cashbox_closures"."transaction_count" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cashbox_closures_day_uq` ON `cashbox_closures` (`cashbox_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `cashboxes` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text,
	`kind` text DEFAULT 'main' NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`opening_balance_minor` integer DEFAULT 0 NOT NULL,
	`current_balance_minor` integer DEFAULT 0 NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`allow_negative` integer DEFAULT false NOT NULL,
	`last_closed_date` text,
	`archived_at` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cashboxes_code_uq` ON `cashboxes` (`code`);--> statement-breakpoint
CREATE INDEX `cashboxes_active_idx` ON `cashboxes` (`is_active`,`archived_at`);--> statement-breakpoint
CREATE TABLE `expense_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text NOT NULL,
	`kind` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `expense_categories_code_uq` ON `expense_categories` (`code`);--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`expense_no` text NOT NULL,
	`category_id` text NOT NULL,
	`cashbox_id` text,
	`payment_method_id` text,
	`supplier_id` text,
	`description` text NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`total_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`expense_date` text NOT NULL,
	`due_date` text,
	`status` text DEFAULT 'pending_approval' NOT NULL,
	`is_recurring` integer DEFAULT false NOT NULL,
	`recurrence` text,
	`receipt_attachment_id` text,
	`payment_id` text,
	`cash_transaction_id` text,
	`approved_by` text,
	`paid_by` text,
	`paid_at` text,
	`notes` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `expense_categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`cashbox_id`) REFERENCES `cashboxes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cash_transaction_id`) REFERENCES `cash_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`paid_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expenses_money_ck" CHECK("expenses"."amount_minor" > 0 and "expenses"."tax_minor" >= 0 and "expenses"."total_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `expenses_no_uq` ON `expenses` (`expense_no`);--> statement-breakpoint
CREATE INDEX `expenses_date_status_idx` ON `expenses` (`expense_date`,`status`);--> statement-breakpoint
CREATE INDEX `expenses_category_idx` ON `expenses` (`category_id`,`expense_date`);--> statement-breakpoint
CREATE TABLE `income_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text NOT NULL,
	`source_type` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `income_categories_code_uq` ON `income_categories` (`code`);--> statement-breakpoint
CREATE TABLE `installments` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`invoice_id` text,
	`membership_id` text,
	`installment_no` integer NOT NULL,
	`title` text NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`due_date` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`paid_at` text,
	`settlement_note` text,
	`reminder_sent_at` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "installments_no_ck" CHECK("installments"."installment_no" >= 1),
	CONSTRAINT "installments_money_ck" CHECK("installments"."amount_minor" > 0 and "installments"."paid_minor" >= 0 and "installments"."paid_minor" <= "installments"."amount_minor")
);
--> statement-breakpoint
CREATE INDEX `installments_due_idx` ON `installments` (`status`,`due_date`);--> statement-breakpoint
CREATE INDEX `installments_member_idx` ON `installments` (`member_id`,`status`,`due_date`);--> statement-breakpoint
CREATE INDEX `installments_membership_idx` ON `installments` (`membership_id`);--> statement-breakpoint
CREATE TABLE `invoice_items` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`description` text NOT NULL,
	`description_en` text,
	`item_type` text NOT NULL,
	`item_id` text,
	`quantity_milli` integer DEFAULT 1000 NOT NULL,
	`unit_price_minor` integer DEFAULT 0 NOT NULL,
	`discount_minor` integer DEFAULT 0 NOT NULL,
	`tax_rate_bps` integer DEFAULT 0 NOT NULL,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`line_total_minor` integer DEFAULT 0 NOT NULL,
	`cost_minor` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "invoice_items_qty_ck" CHECK("invoice_items"."quantity_milli" > 0),
	CONSTRAINT "invoice_items_money_ck" CHECK("invoice_items"."unit_price_minor" >= 0 and "invoice_items"."discount_minor" >= 0 and "invoice_items"."tax_minor" >= 0 and "invoice_items"."line_total_minor" >= 0 and "invoice_items"."cost_minor" >= 0),
	CONSTRAINT "invoice_items_tax_ck" CHECK("invoice_items"."tax_rate_bps" between 0 and 10000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_items_line_uq` ON `invoice_items` (`invoice_id`,`line_no`);--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_no` text NOT NULL,
	`kind` text NOT NULL,
	`direction` text DEFAULT 'receivable' NOT NULL,
	`member_id` text,
	`supplier_id` text,
	`employee_id` text,
	`reference_type` text,
	`reference_id` text,
	`issue_date` text NOT NULL,
	`due_date` text,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`subtotal_minor` integer DEFAULT 0 NOT NULL,
	`discount_minor` integer DEFAULT 0 NOT NULL,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`total_minor` integer DEFAULT 0 NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'posted' NOT NULL,
	`voided_at` text,
	`voided_by` text,
	`void_reason` text,
	`notes` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invoices_money_ck" CHECK("invoices"."subtotal_minor" >= 0 and "invoices"."discount_minor" >= 0 and "invoices"."tax_minor" >= 0 and "invoices"."total_minor" >= 0 and "invoices"."paid_minor" >= 0),
	CONSTRAINT "invoices_paid_cap_ck" CHECK("invoices"."paid_minor" <= "invoices"."total_minor"),
	CONSTRAINT "invoices_void_ck" CHECK("invoices"."status" <> 'void' or length(trim(coalesce("invoices"."void_reason",''))) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_no_uq` ON `invoices` (`invoice_no`);--> statement-breakpoint
CREATE INDEX `invoices_member_idx` ON `invoices` (`member_id`,`issue_date`);--> statement-breakpoint
CREATE INDEX `invoices_status_due_idx` ON `invoices` (`status`,`due_date`);--> statement-breakpoint
CREATE INDEX `invoices_issue_date_idx` ON `invoices` (`issue_date`,`kind`);--> statement-breakpoint
CREATE INDEX `invoices_ref_idx` ON `invoices` (`reference_type`,`reference_id`);--> statement-breakpoint
CREATE TABLE `payment_allocations` (
	`id` text PRIMARY KEY NOT NULL,
	`payment_id` text NOT NULL,
	`installment_id` text,
	`invoice_id` text,
	`membership_id` text,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`installment_id`) REFERENCES `installments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "payment_allocations_amount_ck" CHECK("payment_allocations"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE INDEX `payment_allocations_payment_idx` ON `payment_allocations` (`payment_id`);--> statement-breakpoint
CREATE INDEX `payment_allocations_installment_idx` ON `payment_allocations` (`installment_id`);--> statement-breakpoint
CREATE TABLE `payment_methods` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text NOT NULL,
	`kind` text NOT NULL,
	`default_cashbox_id` text,
	`requires_reference` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`default_cashbox_id`) REFERENCES `cashboxes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_methods_code_uq` ON `payment_methods` (`code`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`receipt_no` text NOT NULL,
	`direction` text NOT NULL,
	`purpose` text NOT NULL,
	`member_id` text,
	`invoice_id` text,
	`membership_id` text,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`payment_method_id` text NOT NULL,
	`cashbox_id` text NOT NULL,
	`reference` text,
	`status` text DEFAULT 'posted' NOT NULL,
	`reverses_payment_id` text,
	`reversal_reason` text,
	`cash_transaction_id` text,
	`idempotency_key` text,
	`paid_at` text NOT NULL,
	`business_date` text NOT NULL,
	`notes` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`cashbox_id`) REFERENCES `cashboxes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reverses_payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payments_amount_ck" CHECK("payments"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payments_receipt_no_uq` ON `payments` (`receipt_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `payments_reverses_uq` ON `payments` (`reverses_payment_id`) WHERE "payments"."reverses_payment_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `payments_cash_tx_uq` ON `payments` (`cash_transaction_id`) WHERE "payments"."cash_transaction_id" is not null;--> statement-breakpoint
CREATE INDEX `payments_member_idx` ON `payments` (`member_id`,`paid_at`);--> statement-breakpoint
CREATE INDEX `payments_membership_idx` ON `payments` (`membership_id`,`paid_at`);--> statement-breakpoint
CREATE INDEX `payments_invoice_idx` ON `payments` (`invoice_id`);--> statement-breakpoint
CREATE INDEX `payments_business_date_idx` ON `payments` (`business_date`,`direction`,`status`);--> statement-breakpoint
CREATE INDEX `payments_method_idx` ON `payments` (`payment_method_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`refund_no` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`member_id` text,
	`original_payment_id` text,
	`invoice_id` text,
	`policy_snapshot_json` text DEFAULT '{}' NOT NULL,
	`requested_minor` integer DEFAULT 0 NOT NULL,
	`approved_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`cashbox_id` text,
	`payment_method_id` text,
	`status` text DEFAULT 'requested' NOT NULL,
	`reason` text NOT NULL,
	`payment_id` text,
	`cash_transaction_id` text,
	`requested_by` text,
	`approved_by` text,
	`paid_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`original_payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`cashbox_id`) REFERENCES `cashboxes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cash_transaction_id`) REFERENCES `cash_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`paid_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "refunds_money_ck" CHECK("refunds"."requested_minor" > 0 and "refunds"."approved_minor" > 0 and "refunds"."approved_minor" <= "refunds"."requested_minor"),
	CONSTRAINT "refunds_reason_ck" CHECK(length(trim("refunds"."reason")) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_no_uq` ON `refunds` (`refund_no`);--> statement-breakpoint
CREATE INDEX `refunds_status_idx` ON `refunds` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `refunds_member_idx` ON `refunds` (`member_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `class_bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`schedule_id` text NOT NULL,
	`class_id` text NOT NULL,
	`member_id` text NOT NULL,
	`membership_id` text,
	`status` text DEFAULT 'booked' NOT NULL,
	`waitlist_position` integer,
	`price_minor` integer DEFAULT 0 NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`booked_at` text NOT NULL,
	`cancelled_at` text,
	`attended_at` text,
	`marked_by` text,
	`notes` text,
	FOREIGN KEY (`schedule_id`) REFERENCES `class_schedules`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`class_id`) REFERENCES `group_classes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`marked_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "class_bookings_money_ck" CHECK("class_bookings"."price_minor" >= 0 and "class_bookings"."paid_minor" >= 0 and "class_bookings"."paid_minor" <= "class_bookings"."price_minor"),
	CONSTRAINT "class_bookings_waitlist_ck" CHECK(("class_bookings"."status" = 'waitlist' and "class_bookings"."waitlist_position" > 0) or ("class_bookings"."status" <> 'waitlist'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `class_bookings_active_uq` ON `class_bookings` (`schedule_id`,`member_id`) WHERE "class_bookings"."status" in ('booked','waitlist','attended');--> statement-breakpoint
CREATE INDEX `class_bookings_schedule_status_idx` ON `class_bookings` (`schedule_id`,`status`,`waitlist_position`);--> statement-breakpoint
CREATE INDEX `class_bookings_member_idx` ON `class_bookings` (`member_id`,`booked_at`);--> statement-breakpoint
CREATE TABLE `class_schedules` (
	`id` text PRIMARY KEY NOT NULL,
	`class_id` text NOT NULL,
	`trainer_id` text NOT NULL,
	`recurrence_group_id` text,
	`weekday` integer NOT NULL,
	`start_at` text NOT NULL,
	`end_at` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`capacity` integer NOT NULL,
	`booked_count` integer DEFAULT 0 NOT NULL,
	`attended_count` integer DEFAULT 0 NOT NULL,
	`room` text,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`cancel_reason` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`class_id`) REFERENCES `group_classes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "class_schedules_time_ck" CHECK("class_schedules"."end_at" > "class_schedules"."start_at" and "class_schedules"."duration_minutes" > 0 and "class_schedules"."weekday" between 0 and 6),
	CONSTRAINT "class_schedules_counts_ck" CHECK("class_schedules"."capacity" > 0 and "class_schedules"."booked_count" >= 0 and "class_schedules"."booked_count" <= "class_schedules"."capacity" and "class_schedules"."attended_count" >= 0 and "class_schedules"."attended_count" <= "class_schedules"."booked_count")
);
--> statement-breakpoint
CREATE INDEX `class_schedules_start_idx` ON `class_schedules` (`start_at`,`status`);--> statement-breakpoint
CREATE INDEX `class_schedules_class_idx` ON `class_schedules` (`class_id`,`start_at`);--> statement-breakpoint
CREATE INDEX `class_schedules_trainer_idx` ON `class_schedules` (`trainer_id`,`start_at`);--> statement-breakpoint
CREATE INDEX `class_schedules_series_idx` ON `class_schedules` (`recurrence_group_id`);--> statement-breakpoint
CREATE TABLE `commission_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`beneficiary_type` text NOT NULL,
	`trainer_id` text,
	`user_id` text,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`base_minor` integer DEFAULT 0 NOT NULL,
	`rate_bps` integer DEFAULT 0 NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`status` text DEFAULT 'accrued' NOT NULL,
	`earned_at` text NOT NULL,
	`paid_at` text,
	`payroll_run_id` text,
	`reverses_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reverses_id`) REFERENCES `commission_entries`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "commission_entries_money_ck" CHECK("commission_entries"."base_minor" >= 0 and "commission_entries"."amount_minor" >= 0 and "commission_entries"."rate_bps" between 0 and 10000),
	CONSTRAINT "commission_entries_target_ck" CHECK("commission_entries"."trainer_id" is not null or "commission_entries"."user_id" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `commission_entries_source_uq` ON `commission_entries` (`beneficiary_type`,`trainer_id`,`user_id`,`source_type`,`source_id`) WHERE "commission_entries"."status" <> 'reversed';--> statement-breakpoint
CREATE INDEX `commission_entries_trainer_idx` ON `commission_entries` (`trainer_id`,`status`,`earned_at`);--> statement-breakpoint
CREATE INDEX `commission_entries_user_idx` ON `commission_entries` (`user_id`,`status`,`earned_at`);--> statement-breakpoint
CREATE TABLE `group_classes` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text,
	`description` text,
	`category` text,
	`default_trainer_id` text,
	`default_duration_minutes` integer DEFAULT 60 NOT NULL,
	`default_capacity` integer DEFAULT 20 NOT NULL,
	`drop_in_price_minor` integer DEFAULT 0 NOT NULL,
	`included_in_plans_json` text DEFAULT '["all"]' NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`default_trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "group_classes_limits_ck" CHECK("group_classes"."default_duration_minutes" > 0 and "group_classes"."default_capacity" > 0 and "group_classes"."drop_in_price_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `group_classes_code_uq` ON `group_classes` (`code`);--> statement-breakpoint
CREATE TABLE `pt_packages` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`trainer_id` text NOT NULL,
	`name` text NOT NULL,
	`total_sessions` integer NOT NULL,
	`used_sessions` integer DEFAULT 0 NOT NULL,
	`price_minor` integer DEFAULT 0 NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`start_date` text NOT NULL,
	`expiry_date` text,
	`status` text DEFAULT 'active' NOT NULL,
	`invoice_id` text,
	`notes` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pt_packages_sessions_ck" CHECK("pt_packages"."total_sessions" > 0 and "pt_packages"."used_sessions" >= 0 and "pt_packages"."used_sessions" <= "pt_packages"."total_sessions"),
	CONSTRAINT "pt_packages_money_ck" CHECK("pt_packages"."price_minor" >= 0 and "pt_packages"."paid_minor" >= 0 and "pt_packages"."paid_minor" <= "pt_packages"."price_minor")
);
--> statement-breakpoint
CREATE INDEX `pt_packages_member_idx` ON `pt_packages` (`member_id`,`status`);--> statement-breakpoint
CREATE INDEX `pt_packages_trainer_idx` ON `pt_packages` (`trainer_id`,`status`);--> statement-breakpoint
CREATE TABLE `pt_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`package_id` text,
	`member_id` text NOT NULL,
	`trainer_id` text NOT NULL,
	`scheduled_start` text NOT NULL,
	`scheduled_end` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`price_minor` integer DEFAULT 0 NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`attendance_marked_at` text,
	`completed_at` text,
	`cancelled_at` text,
	`cancel_reason` text,
	`rescheduled_from_id` text,
	`trainer_notes` text,
	`member_feedback` text,
	`rating` integer,
	`commission_entry_id` text,
	`invoice_id` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`package_id`) REFERENCES `pt_packages`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`rescheduled_from_id`) REFERENCES `pt_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pt_sessions_time_ck" CHECK("pt_sessions"."scheduled_end" > "pt_sessions"."scheduled_start" and "pt_sessions"."duration_minutes" > 0),
	CONSTRAINT "pt_sessions_money_ck" CHECK("pt_sessions"."price_minor" >= 0 and "pt_sessions"."paid_minor" >= 0 and "pt_sessions"."paid_minor" <= "pt_sessions"."price_minor"),
	CONSTRAINT "pt_sessions_rating_ck" CHECK("pt_sessions"."rating" is null or "pt_sessions"."rating" between 1 and 5)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pt_sessions_reschedule_uq` ON `pt_sessions` (`rescheduled_from_id`) WHERE "pt_sessions"."rescheduled_from_id" is not null;--> statement-breakpoint
CREATE INDEX `pt_sessions_trainer_time_idx` ON `pt_sessions` (`trainer_id`,`scheduled_start`,`status`);--> statement-breakpoint
CREATE INDEX `pt_sessions_member_time_idx` ON `pt_sessions` (`member_id`,`scheduled_start`);--> statement-breakpoint
CREATE INDEX `pt_sessions_package_idx` ON `pt_sessions` (`package_id`,`status`);--> statement-breakpoint
CREATE INDEX `pt_sessions_start_idx` ON `pt_sessions` (`scheduled_start`,`status`);--> statement-breakpoint
CREATE TABLE `trainer_attendance` (
	`id` text PRIMARY KEY NOT NULL,
	`trainer_id` text NOT NULL,
	`check_in_at` text NOT NULL,
	`check_out_at` text,
	`business_date` text NOT NULL,
	`notes` text,
	`recorded_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recorded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "trainer_attendance_order_ck" CHECK("trainer_attendance"."check_out_at" is null or "trainer_attendance"."check_out_at" >= "trainer_attendance"."check_in_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trainer_attendance_open_uq` ON `trainer_attendance` (`trainer_id`) WHERE "trainer_attendance"."check_out_at" is null;--> statement-breakpoint
CREATE INDEX `trainer_attendance_date_idx` ON `trainer_attendance` (`business_date`);--> statement-breakpoint
CREATE TABLE `trainer_leaves` (
	`id` text PRIMARY KEY NOT NULL,
	`trainer_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`leave_type` text DEFAULT 'annual' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reason` text,
	`approved_by` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "trainer_leaves_dates_ck" CHECK("trainer_leaves"."end_date" >= "trainer_leaves"."start_date")
);
--> statement-breakpoint
CREATE INDEX `trainer_leaves_dates_idx` ON `trainer_leaves` (`trainer_id`,`start_date`,`end_date`,`status`);--> statement-breakpoint
CREATE TABLE `trainer_members` (
	`trainer_id` text NOT NULL,
	`member_id` text NOT NULL,
	`assignment_type` text DEFAULT 'primary' NOT NULL,
	`assigned_at` text NOT NULL,
	`ended_at` text,
	`notes` text,
	`assigned_by` text,
	PRIMARY KEY(`trainer_id`, `member_id`, `assignment_type`),
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`assigned_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trainer_members_member_idx` ON `trainer_members` (`member_id`,`ended_at`);--> statement-breakpoint
CREATE TABLE `trainer_ratings` (
	`id` text PRIMARY KEY NOT NULL,
	`trainer_id` text NOT NULL,
	`member_id` text,
	`rating` integer NOT NULL,
	`comment` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "trainer_ratings_value_ck" CHECK("trainer_ratings"."rating" between 1 and 5)
);
--> statement-breakpoint
CREATE INDEX `trainer_ratings_trainer_idx` ON `trainer_ratings` (`trainer_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `trainer_schedules` (
	`id` text PRIMARY KEY NOT NULL,
	`trainer_id` text NOT NULL,
	`weekday` integer NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`is_off` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "trainer_schedules_day_ck" CHECK("trainer_schedules"."weekday" between 0 and 6),
	CONSTRAINT "trainer_schedules_time_ck" CHECK("trainer_schedules"."is_off" = 1 or "trainer_schedules"."end_time" > "trainer_schedules"."start_time")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trainer_schedules_slot_uq` ON `trainer_schedules` (`trainer_id`,`weekday`,`start_time`);--> statement-breakpoint
CREATE TABLE `trainers` (
	`id` text PRIMARY KEY NOT NULL,
	`trainer_no` text NOT NULL,
	`user_id` text,
	`full_name` text NOT NULL,
	`full_name_en` text,
	`phone` text NOT NULL,
	`email` text,
	`photo_attachment_id` text,
	`specialties_json` text DEFAULT '[]' NOT NULL,
	`certifications` text,
	`hire_date` text NOT NULL,
	`employment_type` text DEFAULT 'full_time' NOT NULL,
	`base_salary_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`commission_type` text DEFAULT 'percent' NOT NULL,
	`pt_commission_bps` integer DEFAULT 0 NOT NULL,
	`class_commission_bps` integer DEFAULT 0 NOT NULL,
	`per_session_minor` integer DEFAULT 0 NOT NULL,
	`working_hours_json` text DEFAULT '{}' NOT NULL,
	`notes` text,
	`status` text DEFAULT 'active' NOT NULL,
	`archived_at` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "trainers_money_ck" CHECK("trainers"."base_salary_minor" >= 0 and "trainers"."per_session_minor" >= 0),
	CONSTRAINT "trainers_commission_ck" CHECK("trainers"."pt_commission_bps" between 0 and 10000 and "trainers"."class_commission_bps" between 0 and 10000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trainers_no_uq` ON `trainers` (`trainer_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `trainers_user_uq` ON `trainers` (`user_id`) WHERE "trainers"."user_id" is not null;--> statement-breakpoint
CREATE INDEX `trainers_status_idx` ON `trainers` (`status`,`archived_at`);--> statement-breakpoint
CREATE TABLE `body_measurements` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`measured_at` text NOT NULL,
	`weight_grams` integer,
	`height_mm` integer,
	`body_fat_bp` integer,
	`muscle_mass_grams` integer,
	`bmi_bp` integer,
	`chest_mm` integer,
	`waist_mm` integer,
	`hips_mm` integer,
	`arm_right_mm` integer,
	`arm_left_mm` integer,
	`thigh_right_mm` integer,
	`thigh_left_mm` integer,
	`calf_mm` integer,
	`neck_mm` integer,
	`shoulders_mm` integer,
	`visceral_fat_tenths` integer,
	`resting_heart_rate` integer,
	`trainer_id` text,
	`trainer_notes` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "body_measurements_weight_ck" CHECK("body_measurements"."weight_grams" is null or "body_measurements"."weight_grams" between 10000 and 400000),
	CONSTRAINT "body_measurements_height_ck" CHECK("body_measurements"."height_mm" is null or "body_measurements"."height_mm" between 500 and 2600),
	CONSTRAINT "body_measurements_fat_ck" CHECK("body_measurements"."body_fat_bp" is null or "body_measurements"."body_fat_bp" between 200 and 7000),
	CONSTRAINT "body_measurements_positive_ck" CHECK(
    ("body_measurements"."muscle_mass_grams" is null or "body_measurements"."muscle_mass_grams" > 0) and
    ("body_measurements"."chest_mm" is null or "body_measurements"."chest_mm" > 0) and ("body_measurements"."waist_mm" is null or "body_measurements"."waist_mm" > 0) and
    ("body_measurements"."hips_mm" is null or "body_measurements"."hips_mm" > 0) and ("body_measurements"."arm_right_mm" is null or "body_measurements"."arm_right_mm" > 0) and
    ("body_measurements"."arm_left_mm" is null or "body_measurements"."arm_left_mm" > 0) and ("body_measurements"."thigh_right_mm" is null or "body_measurements"."thigh_right_mm" > 0) and
    ("body_measurements"."thigh_left_mm" is null or "body_measurements"."thigh_left_mm" > 0) and ("body_measurements"."calf_mm" is null or "body_measurements"."calf_mm" > 0) and
    ("body_measurements"."neck_mm" is null or "body_measurements"."neck_mm" > 0) and ("body_measurements"."shoulders_mm" is null or "body_measurements"."shoulders_mm" > 0)
  )
);
--> statement-breakpoint
CREATE INDEX `body_measurements_member_date_idx` ON `body_measurements` (`member_id`,`measured_at`);--> statement-breakpoint
CREATE TABLE `progress_photos` (
	`id` text PRIMARY KEY NOT NULL,
	`member_id` text NOT NULL,
	`measurement_id` text,
	`attachment_id` text NOT NULL,
	`pose` text DEFAULT 'front' NOT NULL,
	`taken_at` text NOT NULL,
	`consent_confirmed` integer DEFAULT false NOT NULL,
	`consent_note` text,
	`created_by` text,
	`deleted_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`measurement_id`) REFERENCES `body_measurements`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`attachment_id`) REFERENCES `attachments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "progress_photos_consent_ck" CHECK("progress_photos"."consent_confirmed" = 1)
);
--> statement-breakpoint
CREATE INDEX `progress_photos_member_idx` ON `progress_photos` (`member_id`,`taken_at`);--> statement-breakpoint
CREATE TABLE `inventory` (
	`product_id` text PRIMARY KEY NOT NULL,
	`on_hand_milli` integer DEFAULT 0 NOT NULL,
	`reserved_milli` integer DEFAULT 0 NOT NULL,
	`avg_cost_minor` integer DEFAULT 0 NOT NULL,
	`total_value_minor` integer DEFAULT 0 NOT NULL,
	`last_movement_at` text,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "inventory_reserved_ck" CHECK("inventory"."reserved_milli" >= 0),
	CONSTRAINT "inventory_value_ck" CHECK("inventory"."avg_cost_minor" >= 0 and "inventory"."total_value_minor" >= 0),
	CONSTRAINT "inventory_nonnegative_ck" CHECK("inventory"."on_hand_milli" >= 0)
);
--> statement-breakpoint
CREATE INDEX `inventory_low_stock_idx` ON `inventory` (`on_hand_milli`);--> statement-breakpoint
CREATE TABLE `inventory_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`movement_no` text NOT NULL,
	`product_id` text NOT NULL,
	`movement_type` text NOT NULL,
	`quantity_delta_milli` integer NOT NULL,
	`balance_after_milli` integer NOT NULL,
	`unit_cost_minor` integer DEFAULT 0 NOT NULL,
	`total_cost_delta_minor` integer DEFAULT 0 NOT NULL,
	`avg_cost_after_minor` integer DEFAULT 0 NOT NULL,
	`reference_type` text NOT NULL,
	`reference_id` text,
	`idempotency_key` text,
	`reason` text,
	`batch_no` text,
	`expiry_date` text,
	`actor_user_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "inventory_movements_qty_ck" CHECK("inventory_movements"."quantity_delta_milli" <> 0 and "inventory_movements"."balance_after_milli" >= 0),
	CONSTRAINT "inventory_movements_dir_ck" CHECK(
    ("inventory_movements"."movement_type" in ('opening','purchase','sale_return','adjustment_in','stocktake_gain','transfer_in') and "inventory_movements"."quantity_delta_milli" > 0) or
    ("inventory_movements"."movement_type" in ('purchase_return','sale','adjustment_out','issue','stocktake_loss','transfer_out') and "inventory_movements"."quantity_delta_milli" < 0)
  ),
	CONSTRAINT "inventory_movements_adjust_reason_ck" CHECK("inventory_movements"."movement_type" not in ('adjustment_in','adjustment_out','issue') or length(trim(coalesce("inventory_movements"."reason",''))) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_movements_no_uq` ON `inventory_movements` (`movement_no`);--> statement-breakpoint
CREATE INDEX `inventory_movements_product_idx` ON `inventory_movements` (`product_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `inventory_movements_ref_idx` ON `inventory_movements` (`reference_type`,`reference_id`);--> statement-breakpoint
CREATE INDEX `inventory_movements_type_time_idx` ON `inventory_movements` (`movement_type`,`created_at`);--> statement-breakpoint
CREATE TABLE `product_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text,
	`parent_id` text,
	`is_active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `product_categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_categories_code_uq` ON `product_categories` (`code`);--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`sku` text NOT NULL,
	`barcode` text,
	`name` text NOT NULL,
	`name_en` text,
	`search_norm` text DEFAULT '' NOT NULL,
	`category_id` text,
	`unit_id` text NOT NULL,
	`sell_price_minor` integer DEFAULT 0 NOT NULL,
	`cost_price_minor` integer DEFAULT 0 NOT NULL,
	`tax_rate_bps` integer DEFAULT 0 NOT NULL,
	`track_stock` integer DEFAULT true NOT NULL,
	`min_stock_milli` integer DEFAULT 0 NOT NULL,
	`expiry_tracking` integer DEFAULT false NOT NULL,
	`image_attachment_id` text,
	`description` text,
	`is_active` integer DEFAULT true NOT NULL,
	`archived_at` text,
	`created_by` text,
	`updated_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `product_categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "products_money_ck" CHECK("products"."sell_price_minor" >= 0 and "products"."cost_price_minor" >= 0),
	CONSTRAINT "products_tax_ck" CHECK("products"."tax_rate_bps" between 0 and 10000),
	CONSTRAINT "products_min_stock_ck" CHECK("products"."min_stock_milli" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_sku_uq` ON `products` (`sku`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_barcode_uq` ON `products` (`barcode`) WHERE "products"."barcode" is not null and "products"."barcode" <> '';--> statement-breakpoint
CREATE INDEX `products_name_idx` ON `products` (`name`);--> statement-breakpoint
CREATE INDEX `products_category_idx` ON `products` (`category_id`);--> statement-breakpoint
CREATE INDEX `products_active_idx` ON `products` (`is_active`,`archived_at`);--> statement-breakpoint
CREATE TABLE `purchase_items` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`product_id` text NOT NULL,
	`quantity_milli` integer NOT NULL,
	`unit_cost_minor` integer DEFAULT 0 NOT NULL,
	`discount_minor` integer DEFAULT 0 NOT NULL,
	`tax_rate_bps` integer DEFAULT 0 NOT NULL,
	`line_total_minor` integer DEFAULT 0 NOT NULL,
	`expiry_date` text,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "purchase_items_qty_ck" CHECK("purchase_items"."quantity_milli" > 0),
	CONSTRAINT "purchase_items_money_ck" CHECK("purchase_items"."unit_cost_minor" >= 0 and "purchase_items"."discount_minor" >= 0 and "purchase_items"."line_total_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_items_line_uq` ON `purchase_items` (`purchase_id`,`line_no`);--> statement-breakpoint
CREATE INDEX `purchase_items_product_idx` ON `purchase_items` (`product_id`);--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_no` text NOT NULL,
	`supplier_id` text NOT NULL,
	`invoice_id` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`subtotal_minor` integer DEFAULT 0 NOT NULL,
	`discount_minor` integer DEFAULT 0 NOT NULL,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`total_minor` integer DEFAULT 0 NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`purchase_date` text NOT NULL,
	`expected_date` text,
	`supplier_invoice_no` text,
	`notes` text,
	`received_by` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`received_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "purchases_money_ck" CHECK("purchases"."subtotal_minor" >= 0 and "purchases"."discount_minor" >= 0 and "purchases"."tax_minor" >= 0 and "purchases"."total_minor" >= 0 and "purchases"."paid_minor" >= 0 and "purchases"."paid_minor" <= "purchases"."total_minor")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchases_no_uq` ON `purchases` (`purchase_no`);--> statement-breakpoint
CREATE INDEX `purchases_supplier_idx` ON `purchases` (`supplier_id`,`purchase_date`);--> statement-breakpoint
CREATE INDEX `purchases_date_idx` ON `purchases` (`purchase_date`,`status`);--> statement-breakpoint
CREATE TABLE `sale_items` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`product_id` text NOT NULL,
	`product_name_snapshot` text NOT NULL,
	`quantity_milli` integer NOT NULL,
	`returned_milli` integer DEFAULT 0 NOT NULL,
	`unit_price_minor` integer DEFAULT 0 NOT NULL,
	`discount_minor` integer DEFAULT 0 NOT NULL,
	`tax_rate_bps` integer DEFAULT 0 NOT NULL,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`line_total_minor` integer DEFAULT 0 NOT NULL,
	`unit_cost_minor` integer DEFAULT 0 NOT NULL,
	`line_cost_minor` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "sale_items_qty_ck" CHECK("sale_items"."quantity_milli" > 0 and "sale_items"."returned_milli" >= 0 and "sale_items"."returned_milli" <= "sale_items"."quantity_milli"),
	CONSTRAINT "sale_items_money_ck" CHECK("sale_items"."unit_price_minor" >= 0 and "sale_items"."discount_minor" >= 0 and "sale_items"."tax_minor" >= 0 and "sale_items"."line_total_minor" >= 0 and "sale_items"."unit_cost_minor" >= 0 and "sale_items"."line_cost_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sale_items_line_uq` ON `sale_items` (`sale_id`,`line_no`);--> statement-breakpoint
CREATE INDEX `sale_items_product_idx` ON `sale_items` (`product_id`,`sale_id`);--> statement-breakpoint
CREATE TABLE `sale_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`payment_id` text NOT NULL,
	`payment_method_id` text NOT NULL,
	`cashbox_id` text NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_method_id`) REFERENCES `payment_methods`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "sale_payments_amount_ck" CHECK("sale_payments"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sale_payments_payment_uq` ON `sale_payments` (`payment_id`);--> statement-breakpoint
CREATE INDEX `sale_payments_sale_idx` ON `sale_payments` (`sale_id`);--> statement-breakpoint
CREATE TABLE `sales` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_no` text NOT NULL,
	`invoice_id` text,
	`member_id` text,
	`cashier_user_id` text NOT NULL,
	`sales_rep_user_id` text,
	`status` text DEFAULT 'completed' NOT NULL,
	`subtotal_minor` integer DEFAULT 0 NOT NULL,
	`discount_minor` integer DEFAULT 0 NOT NULL,
	`discount_reason` text,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`total_minor` integer DEFAULT 0 NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`change_minor` integer DEFAULT 0 NOT NULL,
	`cost_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`idempotency_key` text,
	`sold_at` text NOT NULL,
	`business_date` text NOT NULL,
	`voided_at` text,
	`voided_by` text,
	`void_reason` text,
	`notes` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`cashier_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sales_rep_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sales_money_ck" CHECK("sales"."subtotal_minor" >= 0 and "sales"."discount_minor" >= 0 and "sales"."tax_minor" >= 0 and "sales"."total_minor" >= 0 and "sales"."paid_minor" >= 0 and "sales"."change_minor" >= 0 and "sales"."cost_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_no_uq` ON `sales` (`sale_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `sales_invoice_uq` ON `sales` (`invoice_id`) WHERE "sales"."invoice_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `sales_idempotency_uq` ON `sales` (`idempotency_key`) WHERE "sales"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX `sales_date_idx` ON `sales` (`business_date`,`status`);--> statement-breakpoint
CREATE INDEX `sales_member_idx` ON `sales` (`member_id`,`sold_at`);--> statement-breakpoint
CREATE INDEX `sales_sold_at_idx` ON `sales` (`sold_at`);--> statement-breakpoint
CREATE TABLE `sales_return_items` (
	`id` text PRIMARY KEY NOT NULL,
	`return_id` text NOT NULL,
	`sale_item_id` text NOT NULL,
	`product_id` text NOT NULL,
	`quantity_milli` integer NOT NULL,
	`unit_price_minor` integer DEFAULT 0 NOT NULL,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`line_total_minor` integer DEFAULT 0 NOT NULL,
	`unit_cost_minor` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`return_id`) REFERENCES `sales_returns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`sale_item_id`) REFERENCES `sale_items`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "sales_return_items_qty_ck" CHECK("sales_return_items"."quantity_milli" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_return_items_line_uq` ON `sales_return_items` (`return_id`,`sale_item_id`);--> statement-breakpoint
CREATE TABLE `sales_returns` (
	`id` text PRIMARY KEY NOT NULL,
	`return_no` text NOT NULL,
	`sale_id` text NOT NULL,
	`member_id` text,
	`reason` text NOT NULL,
	`subtotal_minor` integer DEFAULT 0 NOT NULL,
	`tax_minor` integer DEFAULT 0 NOT NULL,
	`total_minor` integer DEFAULT 0 NOT NULL,
	`cost_minor` integer DEFAULT 0 NOT NULL,
	`refund_id` text,
	`restock` integer DEFAULT true NOT NULL,
	`idempotency_key` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`refund_id`) REFERENCES `refunds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sales_returns_money_ck" CHECK("sales_returns"."subtotal_minor" >= 0 and "sales_returns"."tax_minor" >= 0 and "sales_returns"."total_minor" > 0 and "sales_returns"."cost_minor" >= 0),
	CONSTRAINT "sales_returns_reason_ck" CHECK(length(trim("sales_returns"."reason")) >= 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_returns_no_uq` ON `sales_returns` (`return_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `sales_returns_idem_uq` ON `sales_returns` (`idempotency_key`) WHERE "sales_returns"."idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX `sales_returns_sale_idx` ON `sales_returns` (`sale_id`);--> statement-breakpoint
CREATE TABLE `stocktake_items` (
	`id` text PRIMARY KEY NOT NULL,
	`stocktake_id` text NOT NULL,
	`product_id` text NOT NULL,
	`system_quantity_milli` integer NOT NULL,
	`counted_quantity_milli` integer,
	`variance_milli` integer,
	`unit_cost_minor` integer DEFAULT 0 NOT NULL,
	`variance_value_minor` integer,
	`movement_id` text,
	`notes` text,
	FOREIGN KEY (`stocktake_id`) REFERENCES `stocktakes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "stocktake_items_counted_ck" CHECK("stocktake_items"."counted_quantity_milli" is null or "stocktake_items"."counted_quantity_milli" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stocktake_items_product_uq` ON `stocktake_items` (`stocktake_id`,`product_id`);--> statement-breakpoint
CREATE TABLE `stocktakes` (
	`id` text PRIMARY KEY NOT NULL,
	`stocktake_no` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`scope` text DEFAULT 'all' NOT NULL,
	`category_id` text,
	`started_at` text NOT NULL,
	`posted_at` text,
	`notes` text,
	`created_by` text,
	`approved_by` text,
	`posted_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `product_categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`posted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stocktakes_no_uq` ON `stocktakes` (`stocktake_no`);--> statement-breakpoint
CREATE INDEX `stocktakes_status_idx` ON `stocktakes` (`status`,`started_at`);--> statement-breakpoint
CREATE TABLE `suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`contact_person` text,
	`phone` text,
	`phone_alt` text,
	`email` text,
	`address` text,
	`tax_no` text,
	`payment_terms_days` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`is_active` integer DEFAULT true NOT NULL,
	`archived_at` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "suppliers_terms_ck" CHECK("suppliers"."payment_terms_days" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `suppliers_code_uq` ON `suppliers` (`code`);--> statement-breakpoint
CREATE INDEX `suppliers_active_idx` ON `suppliers` (`is_active`,`archived_at`);--> statement-breakpoint
CREATE TABLE `units` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text NOT NULL,
	`allow_fraction` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `units_code_uq` ON `units` (`code`);--> statement-breakpoint
CREATE TABLE `advance_installments` (
	`id` text PRIMARY KEY NOT NULL,
	`advance_id` text NOT NULL,
	`payroll_run_id` text,
	`due_month` text NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'scheduled' NOT NULL,
	FOREIGN KEY (`advance_id`) REFERENCES `advances`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`payroll_run_id`) REFERENCES `payroll_runs`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "advance_installments_money_ck" CHECK("advance_installments"."amount_minor" > 0 and "advance_installments"."paid_minor" >= 0 and "advance_installments"."paid_minor" <= "advance_installments"."amount_minor")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `advance_installments_month_uq` ON `advance_installments` (`advance_id`,`due_month`);--> statement-breakpoint
CREATE TABLE `advances` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`remaining_minor` integer DEFAULT 0 NOT NULL,
	`installment_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`issued_date` text NOT NULL,
	`start_deduct_date` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`reason` text NOT NULL,
	`payment_id` text,
	`approved_by` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "advances_money_ck" CHECK("advances"."amount_minor" > 0 and "advances"."remaining_minor" >= 0 and "advances"."remaining_minor" <= "advances"."amount_minor" and "advances"."installment_minor" > 0)
);
--> statement-breakpoint
CREATE INDEX `advances_employee_idx` ON `advances` (`employee_id`,`status`);--> statement-breakpoint
CREATE TABLE `employee_adjustments` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`effective_date` text NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`payroll_run_id` text,
	`approved_by` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "employee_adjustments_amount_ck" CHECK("employee_adjustments"."amount_minor" > 0),
	CONSTRAINT "employee_adjustments_reason_ck" CHECK(length(trim("employee_adjustments"."reason")) >= 3)
);
--> statement-breakpoint
CREATE INDEX `employee_adjustments_emp_idx` ON `employee_adjustments` (`employee_id`,`status`,`effective_date`);--> statement-breakpoint
CREATE TABLE `employee_attendance` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`business_date` text NOT NULL,
	`check_in_at` text,
	`check_out_at` text,
	`status` text DEFAULT 'present' NOT NULL,
	`late_minutes` integer DEFAULT 0 NOT NULL,
	`overtime_minutes` integer DEFAULT 0 NOT NULL,
	`notes` text,
	`recorded_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recorded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "employee_attendance_minutes_ck" CHECK("employee_attendance"."late_minutes" >= 0 and "employee_attendance"."overtime_minutes" >= 0),
	CONSTRAINT "employee_attendance_order_ck" CHECK("employee_attendance"."check_out_at" is null or "employee_attendance"."check_in_at" is null or "employee_attendance"."check_out_at" >= "employee_attendance"."check_in_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employee_attendance_day_uq` ON `employee_attendance` (`employee_id`,`business_date`);--> statement-breakpoint
CREATE INDEX `employee_attendance_date_idx` ON `employee_attendance` (`business_date`,`status`);--> statement-breakpoint
CREATE TABLE `employees` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_no` text NOT NULL,
	`user_id` text,
	`full_name` text NOT NULL,
	`full_name_en` text,
	`phone` text NOT NULL,
	`email` text,
	`national_id` text,
	`job_title` text NOT NULL,
	`department` text DEFAULT 'other' NOT NULL,
	`hire_date` text NOT NULL,
	`termination_date` text,
	`employment_type` text DEFAULT 'full_time' NOT NULL,
	`base_salary_minor` integer DEFAULT 0 NOT NULL,
	`allowances_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`pay_frequency` text DEFAULT 'monthly' NOT NULL,
	`work_schedule_json` text DEFAULT '{}' NOT NULL,
	`emergency_name` text,
	`emergency_phone` text,
	`address` text,
	`notes` text,
	`status` text DEFAULT 'active' NOT NULL,
	`archived_at` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "employees_money_ck" CHECK("employees"."base_salary_minor" >= 0 and "employees"."allowances_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employees_no_uq` ON `employees` (`employee_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `employees_user_uq` ON `employees` (`user_id`) WHERE "employees"."user_id" is not null;--> statement-breakpoint
CREATE INDEX `employees_status_idx` ON `employees` (`status`,`archived_at`);--> statement-breakpoint
CREATE INDEX `employees_dept_idx` ON `employees` (`department`);--> statement-breakpoint
CREATE TABLE `leaves` (
	`id` text PRIMARY KEY NOT NULL,
	`employee_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`days_tenths` integer NOT NULL,
	`leave_type` text DEFAULT 'annual' NOT NULL,
	`is_paid` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`reason` text,
	`approved_by` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "leaves_dates_ck" CHECK("leaves"."end_date" >= "leaves"."start_date" and "leaves"."days_tenths" > 0)
);
--> statement-breakpoint
CREATE INDEX `leaves_employee_dates_idx` ON `leaves` (`employee_id`,`start_date`,`end_date`,`status`);--> statement-breakpoint
CREATE TABLE `maintenance_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`asset_no` text NOT NULL,
	`name` text NOT NULL,
	`name_en` text,
	`asset_type` text DEFAULT 'strength' NOT NULL,
	`brand` text,
	`model` text,
	`serial_no` text,
	`location` text,
	`purchase_date` text,
	`purchase_cost_minor` integer DEFAULT 0 NOT NULL,
	`supplier_id` text,
	`warranty_months` integer DEFAULT 0 NOT NULL,
	`warranty_expires_at` text,
	`maintenance_interval_days` integer DEFAULT 90 NOT NULL,
	`last_maintenance_date` text,
	`next_maintenance_date` text,
	`status` text DEFAULT 'operational' NOT NULL,
	`notes` text,
	`archived_at` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "maintenance_assets_interval_ck" CHECK("maintenance_assets"."maintenance_interval_days" > 0 and "maintenance_assets"."warranty_months" >= 0 and "maintenance_assets"."purchase_cost_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `maintenance_assets_no_uq` ON `maintenance_assets` (`asset_no`);--> statement-breakpoint
CREATE INDEX `maintenance_assets_due_idx` ON `maintenance_assets` (`status`,`next_maintenance_date`);--> statement-breakpoint
CREATE INDEX `maintenance_assets_warranty_idx` ON `maintenance_assets` (`warranty_expires_at`);--> statement-breakpoint
CREATE TABLE `maintenance_records` (
	`id` text PRIMARY KEY NOT NULL,
	`record_no` text NOT NULL,
	`asset_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`fault_severity` text,
	`reported_at` text NOT NULL,
	`scheduled_for` text,
	`started_at` text,
	`completed_at` text,
	`technician_name` text,
	`supplier_id` text,
	`parts_cost_minor` integer DEFAULT 0 NOT NULL,
	`labor_cost_minor` integer DEFAULT 0 NOT NULL,
	`total_cost_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`expense_id` text,
	`downtime_minutes` integer DEFAULT 0 NOT NULL,
	`next_maintenance_date` text,
	`status` text DEFAULT 'reported' NOT NULL,
	`resolution_notes` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `maintenance_assets`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`expense_id`) REFERENCES `expenses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "maintenance_records_money_ck" CHECK("maintenance_records"."parts_cost_minor" >= 0 and "maintenance_records"."labor_cost_minor" >= 0 and "maintenance_records"."total_cost_minor" >= 0 and "maintenance_records"."downtime_minutes" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `maintenance_records_no_uq` ON `maintenance_records` (`record_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `maintenance_records_expense_uq` ON `maintenance_records` (`expense_id`) WHERE "maintenance_records"."expense_id" is not null;--> statement-breakpoint
CREATE INDEX `maintenance_records_asset_idx` ON `maintenance_records` (`asset_id`,`reported_at`);--> statement-breakpoint
CREATE INDEX `maintenance_records_status_idx` ON `maintenance_records` (`status`,`scheduled_for`);--> statement-breakpoint
CREATE TABLE `payroll_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`run_no` text NOT NULL,
	`period_month` text NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`gross_minor` integer DEFAULT 0 NOT NULL,
	`deductions_minor` integer DEFAULT 0 NOT NULL,
	`advances_minor` integer DEFAULT 0 NOT NULL,
	`net_minor` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`notes` text,
	`created_by` text,
	`approved_by` text,
	`paid_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payroll_runs_period_ck" CHECK(length("payroll_runs"."period_month") = 7)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payroll_runs_no_uq` ON `payroll_runs` (`run_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `payroll_runs_period_uq` ON `payroll_runs` (`period_month`) WHERE "payroll_runs"."status" <> 'cancelled';--> statement-breakpoint
CREATE TABLE `salaries` (
	`id` text PRIMARY KEY NOT NULL,
	`payroll_run_id` text NOT NULL,
	`payee_key` text NOT NULL,
	`employee_id` text,
	`trainer_id` text,
	`payee_name` text NOT NULL,
	`base_minor` integer DEFAULT 0 NOT NULL,
	`allowances_minor` integer DEFAULT 0 NOT NULL,
	`bonuses_minor` integer DEFAULT 0 NOT NULL,
	`commissions_minor` integer DEFAULT 0 NOT NULL,
	`overtime_minor` integer DEFAULT 0 NOT NULL,
	`gross_minor` integer DEFAULT 0 NOT NULL,
	`deductions_minor` integer DEFAULT 0 NOT NULL,
	`penalties_minor` integer DEFAULT 0 NOT NULL,
	`unpaid_leave_minor` integer DEFAULT 0 NOT NULL,
	`advances_minor` integer DEFAULT 0 NOT NULL,
	`net_minor` integer NOT NULL,
	`paid_minor` integer DEFAULT 0 NOT NULL,
	`currency_code` text DEFAULT 'EGP' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`breakdown_json` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`payroll_run_id`) REFERENCES `payroll_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`trainer_id`) REFERENCES `trainers`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "salaries_money_ck" CHECK("salaries"."base_minor" >= 0 and "salaries"."gross_minor" >= 0 and "salaries"."paid_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `salaries_payee_uq` ON `salaries` (`payroll_run_id`,`payee_key`);--> statement-breakpoint
CREATE INDEX `salaries_employee_idx` ON `salaries` (`employee_id`);--> statement-breakpoint
CREATE INDEX `salaries_trainer_idx` ON `salaries` (`trainer_id`);--> statement-breakpoint
CREATE TABLE `salary_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`salary_id` text NOT NULL,
	`payment_id` text NOT NULL,
	`cashbox_id` text NOT NULL,
	`amount_minor` integer DEFAULT 0 NOT NULL,
	`paid_at` text NOT NULL,
	`paid_by` text,
	FOREIGN KEY (`salary_id`) REFERENCES `salaries`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`paid_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "salary_payments_amount_ck" CHECK("salary_payments"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `salary_payments_payment_uq` ON `salary_payments` (`payment_id`);--> statement-breakpoint
CREATE INDEX `salary_payments_salary_idx` ON `salary_payments` (`salary_id`);--> statement-breakpoint
CREATE TABLE `backup_records` (
	`id` text PRIMARY KEY NOT NULL,
	`file_name` text NOT NULL,
	`file_path` text NOT NULL,
	`directory` text NOT NULL,
	`trigger_type` text NOT NULL,
	`status` text NOT NULL,
	`size_bytes` integer DEFAULT 0 NOT NULL,
	`sha256` text,
	`db_schema_version` integer DEFAULT 0 NOT NULL,
	`integrity_ok` integer DEFAULT false NOT NULL,
	`foreign_keys_ok` integer DEFAULT false NOT NULL,
	`app_version` text DEFAULT '1.0.0' NOT NULL,
	`gfs_bucket` text DEFAULT 'daily' NOT NULL,
	`is_pinned` integer DEFAULT false NOT NULL,
	`started_at` text NOT NULL,
	`completed_at` text,
	`verified_at` text,
	`error_safe` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "backup_records_size_ck" CHECK("backup_records"."size_bytes" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `backup_records_file_uq` ON `backup_records` (`directory`,`file_name`);--> statement-breakpoint
CREATE INDEX `backup_records_status_time_idx` ON `backup_records` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `backup_records_bucket_idx` ON `backup_records` (`gfs_bucket`,`is_pinned`,`created_at`);--> statement-breakpoint
CREATE TABLE `message_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`queue_id` text NOT NULL,
	`attempt_no` integer DEFAULT 0 NOT NULL,
	`outcome` text NOT NULL,
	`http_status` integer,
	`provider_code` text,
	`provider_message_id` text,
	`safe_detail` text,
	`duration_ms` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`queue_id`) REFERENCES `message_queue`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `message_logs_queue_idx` ON `message_logs` (`queue_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `message_queue` (
	`id` text PRIMARY KEY NOT NULL,
	`dedupe_key` text NOT NULL,
	`channel` text DEFAULT 'whatsapp' NOT NULL,
	`member_id` text,
	`recipient_phone_e164` text NOT NULL,
	`template_key` text NOT NULL,
	`locale` text DEFAULT 'ar' NOT NULL,
	`rendered_body` text NOT NULL,
	`meta_template_name` text,
	`meta_params_json` text,
	`reference_type` text,
	`reference_id` text,
	`priority` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 5 NOT NULL,
	`next_attempt_at` text NOT NULL,
	`last_error_code` text,
	`last_error_safe` text,
	`provider_message_id` text,
	`scheduled_for` text,
	`sent_at` text,
	`created_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`member_id`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "message_queue_phone_ck" CHECK(length("message_queue"."recipient_phone_e164") between 8 and 16),
	CONSTRAINT "message_queue_attempts_ck" CHECK("message_queue"."attempts" >= 0 and "message_queue"."max_attempts" between 1 and 10)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `message_queue_dedupe_uq` ON `message_queue` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `message_queue_poll_idx` ON `message_queue` (`status`,`next_attempt_at`,`priority`);--> statement-breakpoint
CREATE INDEX `message_queue_member_idx` ON `message_queue` (`member_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `message_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`locale` text DEFAULT 'ar' NOT NULL,
	`body_template` text NOT NULL,
	`meta_template_name` text,
	`meta_language_code` text DEFAULT 'ar' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`updated_by` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `message_templates_key_locale_uq` ON `message_templates` (`key`,`locale`);--> statement-breakpoint
CREATE TABLE `notification_states` (
	`notification_id` text NOT NULL,
	`user_id` text NOT NULL,
	`read_at` text,
	`snoozed_until` text,
	PRIMARY KEY(`notification_id`, `user_id`),
	FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notification_states_user_idx` ON `notification_states` (`user_id`,`read_at`,`snoozed_until`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`dedupe_key` text NOT NULL,
	`type` text NOT NULL,
	`priority` text DEFAULT 'normal' NOT NULL,
	`title_ar` text NOT NULL,
	`title_en` text NOT NULL,
	`body_ar` text NOT NULL,
	`body_en` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`route` text,
	`required_permission` text,
	`target_user_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`sound_key` text,
	`generated_at` text NOT NULL,
	`expires_at` text,
	FOREIGN KEY (`target_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe_uq` ON `notifications` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `notifications_active_idx` ON `notifications` (`status`,`priority`,`generated_at`);--> statement-breakpoint
CREATE INDEX `notifications_target_idx` ON `notifications` (`target_user_id`,`status`);--> statement-breakpoint
CREATE INDEX `notifications_entity_idx` ON `notifications` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `restore_records` (
	`id` text PRIMARY KEY NOT NULL,
	`backup_record_id` text,
	`source_file_path` text NOT NULL,
	`source_sha256` text,
	`pre_restore_backup_id` text,
	`status` text DEFAULT 'verifying' NOT NULL,
	`post_integrity_ok` integer DEFAULT false NOT NULL,
	`post_foreign_keys_ok` integer DEFAULT false NOT NULL,
	`error_safe` text,
	`started_by` text,
	`started_at` text NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`backup_record_id`) REFERENCES `backup_records`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`started_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `restore_records_time_idx` ON `restore_records` (`started_at`);