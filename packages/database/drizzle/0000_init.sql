CREATE TABLE `api_usage` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`provider` text NOT NULL,
	`model` text,
	`operation` text,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`units` real,
	`cost_usd` real,
	`production_id` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`production_id`) REFERENCES `productions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `api_usage_provider_idx` ON `api_usage` (`provider`,`created_at`);--> statement-breakpoint
CREATE TABLE `assets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`path` text NOT NULL,
	`thumb_path` text,
	`sha256` text NOT NULL,
	`mime` text,
	`size_bytes` integer,
	`width` integer,
	`height` integer,
	`duration_sec` real,
	`provider` text DEFAULT 'local' NOT NULL,
	`provider_asset_id` text,
	`source_url` text,
	`author` text,
	`author_url` text,
	`license` text,
	`license_url` text,
	`attribution` text,
	`attribution_required` integer DEFAULT false NOT NULL,
	`tags` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assets_sha_kind_uq` ON `assets` (`sha256`,`kind`);--> statement-breakpoint
CREATE UNIQUE INDEX `assets_provider_uq` ON `assets` (`provider`,`provider_asset_id`,`kind`);--> statement-breakpoint
CREATE INDEX `assets_kind_idx` ON `assets` (`kind`);--> statement-breakpoint
CREATE TABLE `channels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`youtube_channel_id` text,
	`handle` text,
	`connected_account` text,
	`language` text DEFAULT 'pt-BR' NOT NULL,
	`country` text DEFAULT 'BR' NOT NULL,
	`niche` text DEFAULT '' NOT NULL,
	`default_mold_id` integer,
	`default_voice_id` text,
	`voice_settings` text,
	`production_settings` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`default_mold_id`) REFERENCES `molds`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `channels_yt_uq` ON `channels` (`youtube_channel_id`);--> statement-breakpoint
CREATE TABLE `ideas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`source_video_id` text,
	`channel_id` integer,
	`status` text DEFAULT 'new' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `ideas_status_idx` ON `ideas` (`status`);--> statement-breakpoint
CREATE TABLE `mold_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mold_id` integer NOT NULL,
	`profile` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`mold_id`) REFERENCES `molds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mold_history_mold_idx` ON `mold_history` (`mold_id`);--> statement-breakpoint
CREATE TABLE `mold_references` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mold_id` integer NOT NULL,
	`youtube_video_id` text NOT NULL,
	`title` text NOT NULL,
	`channel_title` text DEFAULT '' NOT NULL,
	`url` text NOT NULL,
	`analysis` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`mold_id`) REFERENCES `molds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mold_refs_mold_idx` ON `mold_references` (`mold_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `mold_refs_uq` ON `mold_references` (`mold_id`,`youtube_video_id`);--> statement-breakpoint
CREATE TABLE `molds` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`preset_key` text,
	`profile` text NOT NULL,
	`resolution` text DEFAULT '1920x1080' NOT NULL,
	`fps` integer DEFAULT 30 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `molds_preset_key_uq` ON `molds` (`preset_key`);--> statement-breakpoint
CREATE TABLE `production_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`production_id` integer NOT NULL,
	`level` text DEFAULT 'info' NOT NULL,
	`step` text,
	`message` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`production_id`) REFERENCES `productions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `production_logs_idx` ON `production_logs` (`production_id`,`id`);--> statement-breakpoint
CREATE TABLE `production_steps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`production_id` integer NOT NULL,
	`step` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	`error` text,
	`output` text,
	FOREIGN KEY (`production_id`) REFERENCES `productions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `production_steps_uq` ON `production_steps` (`production_id`,`step`);--> statement-breakpoint
CREATE TABLE `productions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`channel_id` integer NOT NULL,
	`mold_id` integer NOT NULL,
	`idea_id` integer,
	`topic` text NOT NULL,
	`target_minutes` real DEFAULT 8 NOT NULL,
	`language` text DEFAULT 'pt-BR' NOT NULL,
	`extra_instructions` text,
	`state` text DEFAULT 'PENDING' NOT NULL,
	`paused` integer DEFAULT false NOT NULL,
	`current_step` text,
	`progress` real DEFAULT 0 NOT NULL,
	`error` text,
	`output_dir` text,
	`script` text,
	`seo` text,
	`timeline` text,
	`qa_report` text,
	`video_path` text,
	`approved_at` integer,
	`published_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`mold_id`) REFERENCES `molds`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`idea_id`) REFERENCES `ideas`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `productions_state_idx` ON `productions` (`state`);--> statement-breakpoint
CREATE INDEX `productions_channel_idx` ON `productions` (`channel_id`);--> statement-breakpoint
CREATE TABLE `provider_secrets` (
	`provider` text PRIMARY KEY NOT NULL,
	`ciphertext` text NOT NULL,
	`encryption` text DEFAULT 'safeStorage' NOT NULL,
	`hint` text DEFAULT '' NOT NULL,
	`last_tested_at` integer,
	`last_test_ok` integer,
	`last_test_message` text,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `publications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`production_id` integer NOT NULL,
	`channel_id` integer NOT NULL,
	`youtube_video_id` text,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`tags` text,
	`category_id` text DEFAULT '22' NOT NULL,
	`privacy` text DEFAULT 'private' NOT NULL,
	`scheduled_at` integer,
	`status` text DEFAULT 'draft' NOT NULL,
	`upload_session_uri` text,
	`bytes_uploaded` integer DEFAULT 0 NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`error` text,
	`approved_at` integer,
	`published_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`production_id`) REFERENCES `productions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`channel_id`) REFERENCES `channels`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `publications_status_idx` ON `publications` (`status`);--> statement-breakpoint
CREATE TABLE `saved_videos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`youtube_video_id` text NOT NULL,
	`youtube_channel_id` text NOT NULL,
	`title` text NOT NULL,
	`channel_title` text DEFAULT '' NOT NULL,
	`published_at` integer,
	`views` integer DEFAULT 0 NOT NULL,
	`likes` integer,
	`comments` integer,
	`duration_sec` integer,
	`is_short` integer DEFAULT false NOT NULL,
	`channel_avg_views` real,
	`performance_index` real,
	`thumbnail_url` text,
	`query` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `saved_videos_yt_uq` ON `saved_videos` (`youtube_video_id`);--> statement-breakpoint
CREATE TABLE `scene_assets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`production_id` integer NOT NULL,
	`scene_index` integer NOT NULL,
	`asset_id` integer NOT NULL,
	`role` text DEFAULT 'visual' NOT NULL,
	`query` text,
	`manual` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`production_id`) REFERENCES `productions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `scene_assets_idx` ON `scene_assets` (`production_id`,`scene_index`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `thumbnails` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`production_id` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`concept` text,
	`headline` text,
	`path` text,
	`selected` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`production_id`) REFERENCES `productions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `thumbnails_prod_idx` ON `thumbnails` (`production_id`);--> statement-breakpoint
CREATE TABLE `video_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`youtube_video_id` text NOT NULL,
	`views` integer NOT NULL,
	`likes` integer,
	`comments` integer,
	`captured_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `video_snap_idx` ON `video_snapshots` (`youtube_video_id`,`captured_at`);