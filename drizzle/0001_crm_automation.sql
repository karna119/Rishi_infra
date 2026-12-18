CREATE TABLE `app_settings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`settingKey` varchar(80) NOT NULL,
	`value` json NOT NULL,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `app_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `app_settings_settingKey_unique` UNIQUE(`settingKey`)
);
--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`actorUserId` int,
	`entityType` varchar(50) NOT NULL,
	`entityId` int NOT NULL,
	`action` varchar(80) NOT NULL,
	`beforeData` json,
	`afterData` json,
	`ipAddress` varchar(64),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `automation_rules` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ruleKey` varchar(80) NOT NULL,
	`name` varchar(150) NOT NULL,
	`description` text,
	`trigger` enum('lead_created','re_enquiry','status_changed','visit_scheduled','visit_upcoming','visit_completed','visit_no_show','task_overdue','sla_breached','no_activity','inbound_message') NOT NULL,
	`conditions` json NOT NULL,
	`actions` json NOT NULL,
	`isActive` boolean NOT NULL DEFAULT true,
	`sortOrder` int NOT NULL DEFAULT 100,
	`runCount` int NOT NULL DEFAULT 0,
	`lastRunAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `automation_rules_id` PRIMARY KEY(`id`),
	CONSTRAINT `automation_rules_key_unique` UNIQUE(`ruleKey`)
);
--> statement-breakpoint
CREATE TABLE `automation_runs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ruleId` int,
	`leadId` int,
	`trigger` varchar(40) NOT NULL,
	`dedupeKey` varchar(160),
	`status` enum('success','skipped','failed') NOT NULL,
	`detail` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `automation_runs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `lead_activities` (
	`id` int AUTO_INCREMENT NOT NULL,
	`leadId` int NOT NULL,
	`performedBy` int,
	`activityType` enum('call','email','whatsapp','meeting','note','stage_change','assignment','system') NOT NULL,
	`subject` varchar(200),
	`body` text,
	`previousStatus` varchar(40),
	`newStatus` varchar(40),
	`metadata` json,
	`activityAt` timestamp NOT NULL DEFAULT (now()),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `lead_activities_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `lead_property_matches` (
	`id` int AUTO_INCREMENT NOT NULL,
	`leadId` int NOT NULL,
	`propertyId` int NOT NULL,
	`matchScore` int NOT NULL DEFAULT 0,
	`matchReason` varchar(255),
	`isShortlisted` boolean NOT NULL DEFAULT false,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `lead_property_matches_id` PRIMARY KEY(`id`),
	CONSTRAINT `lead_property_matches_unique` UNIQUE(`leadId`,`propertyId`)
);
--> statement-breakpoint
CREATE TABLE `lead_sources` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(100) NOT NULL,
	`sourceType` enum('website','google_ads','meta_ads','property_portal','whatsapp','phone','referral','walk_in','import','other') NOT NULL,
	`campaignName` varchar(150),
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `lead_sources_id` PRIMARY KEY(`id`),
	CONSTRAINT `lead_sources_name_unique` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `leads` (
	`id` int AUTO_INCREMENT NOT NULL,
	`publicId` varchar(32) NOT NULL,
	`fullName` varchar(150) NOT NULL,
	`phone` varchar(30) NOT NULL,
	`normalizedPhone` varchar(30) NOT NULL,
	`email` varchar(320),
	`companyName` varchar(200),
	`leadType` enum('buyer','investor','tenant','commercial') NOT NULL DEFAULT 'buyer',
	`sourceId` int,
	`sourceReference` varchar(200),
	`localityId` int,
	`preferredLocalityText` varchar(150),
	`propertyType` enum('apartment','villa','plot','commercial','office','retail','land'),
	`configuration` varchar(100),
	`minBudget` decimal(14,2),
	`maxBudget` decimal(14,2),
	`purchaseTimeline` enum('immediate','within_30_days','one_to_three_months','three_to_six_months','six_plus_months','unknown') NOT NULL DEFAULT 'unknown',
	`status` enum('new','contacted','qualified','site_visit','negotiation','won','lost','nurture') NOT NULL DEFAULT 'new',
	`score` int NOT NULL DEFAULT 0,
	`assignedTo` int,
	`assignmentRuleId` int,
	`assignmentReason` varchar(255),
	`statusReason` varchar(255),
	`estimatedValue` decimal(14,2),
	`nextFollowUpAt` timestamp,
	`firstContactedAt` timestamp,
	`qualifiedAt` timestamp,
	`closedAt` timestamp,
	`lostReason` varchar(150),
	`notes` text,
	`nextAction` varchar(255),
	`nextActionType` enum('call','whatsapp','email','site_visit','meeting','follow_up','document'),
	`temperature` enum('hot','warm','cold') NOT NULL DEFAULT 'warm',
	`tags` json,
	`utmSource` varchar(120),
	`utmCampaign` varchar(150),
	`duplicateCount` int NOT NULL DEFAULT 0,
	`contactAttempts` int NOT NULL DEFAULT 0,
	`nurtureStep` int NOT NULL DEFAULT 0,
	`firstResponseDueAt` timestamp,
	`lastActivityAt` timestamp,
	`consentToContact` boolean NOT NULL DEFAULT true,
	`consentCapturedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `leads_id` PRIMARY KEY(`id`),
	CONSTRAINT `leads_public_id_unique` UNIQUE(`publicId`)
);
--> statement-breakpoint
CREATE TABLE `localities` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(100) NOT NULL,
	`city` varchar(100) NOT NULL DEFAULT 'Hyderabad',
	`zone` varchar(100),
	`latitude` decimal(10,7),
	`longitude` decimal(10,7),
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `localities_id` PRIMARY KEY(`id`),
	CONSTRAINT `localities_name_city_unique` UNIQUE(`name`,`city`)
);
--> statement-breakpoint
CREATE TABLE `locality_aliases` (
	`id` int AUTO_INCREMENT NOT NULL,
	`localityId` int NOT NULL,
	`alias` varchar(120) NOT NULL,
	`normalizedAlias` varchar(120) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `locality_aliases_id` PRIMARY KEY(`id`),
	CONSTRAINT `locality_aliases_normalized_unique` UNIQUE(`normalizedAlias`)
);
--> statement-breakpoint
CREATE TABLE `locality_assignments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`localityId` int NOT NULL,
	`salesProfileId` int NOT NULL,
	`priority` int NOT NULL DEFAULT 1,
	`routingMode` enum('round_robin','least_loaded','direct') NOT NULL DEFAULT 'least_loaded',
	`isActive` boolean NOT NULL DEFAULT true,
	`lastAssignedAt` timestamp,
	`assignedCount` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `locality_assignments_id` PRIMARY KEY(`id`),
	CONSTRAINT `locality_assignments_unique` UNIQUE(`localityId`,`salesProfileId`)
);
--> statement-breakpoint
CREATE TABLE `message_templates` (
	`id` int AUTO_INCREMENT NOT NULL,
	`templateKey` varchar(80) NOT NULL,
	`name` varchar(150) NOT NULL,
	`channel` enum('whatsapp','email','sms') NOT NULL,
	`subject` varchar(200),
	`body` text NOT NULL,
	`providerTemplate` varchar(120),
	`providerParams` json,
	`isActive` boolean NOT NULL DEFAULT true,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `message_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `message_templates_key_unique` UNIQUE(`templateKey`)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`leadId` int,
	`notificationType` enum('lead_assigned','follow_up_overdue','site_visit_scheduled','stage_changed','sla_breach','hot_lead','inbound_message','digest','automation','system') NOT NULL,
	`title` varchar(200) NOT NULL,
	`message` text NOT NULL,
	`readAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `outbound_messages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`leadId` int NOT NULL,
	`templateId` int,
	`channel` enum('whatsapp','email','sms') NOT NULL,
	`toAddress` varchar(320) NOT NULL,
	`subject` varchar(200),
	`body` text NOT NULL,
	`status` enum('queued','sent','simulated','failed','skipped') NOT NULL DEFAULT 'queued',
	`provider` varchar(40),
	`providerMessageId` varchar(200),
	`error` varchar(500),
	`triggeredBy` varchar(120),
	`scheduledFor` timestamp NOT NULL DEFAULT (now()),
	`sentAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `outbound_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `properties` (
	`id` int AUTO_INCREMENT NOT NULL,
	`projectName` varchar(200) NOT NULL,
	`developerName` varchar(150),
	`propertyType` enum('apartment','villa','plot','commercial','office','retail','land') NOT NULL,
	`localityId` int NOT NULL,
	`address` text,
	`configuration` varchar(100),
	`minPrice` decimal(14,2) NOT NULL,
	`maxPrice` decimal(14,2) NOT NULL,
	`areaMinSqft` int,
	`areaMaxSqft` int,
	`totalUnits` int,
	`availableUnits` int,
	`possessionDate` timestamp,
	`status` enum('active','sold_out','paused','archived') NOT NULL DEFAULT 'active',
	`description` text,
	`latitude` decimal(10,7),
	`longitude` decimal(10,7),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `properties_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sales_profiles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`displayName` varchar(150) NOT NULL,
	`phone` varchar(30),
	`email` varchar(320),
	`team` varchar(100),
	`designation` varchar(100),
	`isActive` boolean NOT NULL DEFAULT true,
	`maxOpenLeads` int NOT NULL DEFAULT 40,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `sales_profiles_id` PRIMARY KEY(`id`),
	CONSTRAINT `sales_profiles_user_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
CREATE TABLE `site_visits` (
	`id` int AUTO_INCREMENT NOT NULL,
	`leadId` int NOT NULL,
	`propertyId` int NOT NULL,
	`assignedTo` int NOT NULL,
	`scheduledAt` timestamp NOT NULL,
	`meetingPoint` varchar(255),
	`status` enum('scheduled','confirmed','completed','cancelled','no_show','rescheduled') NOT NULL DEFAULT 'scheduled',
	`outcome` enum('interested','needs_follow_up','not_interested','negotiation_started','unknown'),
	`feedback` text,
	`reminderSentAt` timestamp,
	`completedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `site_visits_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`leadId` int,
	`propertyId` int,
	`assignedTo` int NOT NULL,
	`taskType` enum('call','email','whatsapp','site_visit','meeting','follow_up','document') NOT NULL DEFAULT 'follow_up',
	`title` varchar(200) NOT NULL,
	`description` text,
	`dueAt` timestamp NOT NULL,
	`priority` enum('low','medium','high','urgent') NOT NULL DEFAULT 'medium',
	`status` enum('open','completed','cancelled') NOT NULL DEFAULT 'open',
	`completedAt` timestamp,
	`completedBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `tasks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actorUserId_users_id_fk` FOREIGN KEY (`actorUserId`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `automation_runs` ADD CONSTRAINT `automation_runs_ruleId_automation_rules_id_fk` FOREIGN KEY (`ruleId`) REFERENCES `automation_rules`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `automation_runs` ADD CONSTRAINT `automation_runs_leadId_leads_id_fk` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_activities` ADD CONSTRAINT `lead_activities_leadId_leads_id_fk` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_activities` ADD CONSTRAINT `lead_activities_performedBy_sales_profiles_id_fk` FOREIGN KEY (`performedBy`) REFERENCES `sales_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_property_matches` ADD CONSTRAINT `lead_property_matches_leadId_leads_id_fk` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_property_matches` ADD CONSTRAINT `lead_property_matches_propertyId_properties_id_fk` FOREIGN KEY (`propertyId`) REFERENCES `properties`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_sourceId_lead_sources_id_fk` FOREIGN KEY (`sourceId`) REFERENCES `lead_sources`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_localityId_localities_id_fk` FOREIGN KEY (`localityId`) REFERENCES `localities`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_assignedTo_sales_profiles_id_fk` FOREIGN KEY (`assignedTo`) REFERENCES `sales_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_assignmentRuleId_locality_assignments_id_fk` FOREIGN KEY (`assignmentRuleId`) REFERENCES `locality_assignments`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `locality_aliases` ADD CONSTRAINT `locality_aliases_localityId_localities_id_fk` FOREIGN KEY (`localityId`) REFERENCES `localities`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `locality_assignments` ADD CONSTRAINT `locality_assignments_localityId_localities_id_fk` FOREIGN KEY (`localityId`) REFERENCES `localities`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `locality_assignments` ADD CONSTRAINT `locality_assignments_salesProfileId_sales_profiles_id_fk` FOREIGN KEY (`salesProfileId`) REFERENCES `sales_profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_leadId_leads_id_fk` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `outbound_messages` ADD CONSTRAINT `outbound_messages_leadId_leads_id_fk` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `outbound_messages` ADD CONSTRAINT `outbound_messages_templateId_message_templates_id_fk` FOREIGN KEY (`templateId`) REFERENCES `message_templates`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `properties` ADD CONSTRAINT `properties_localityId_localities_id_fk` FOREIGN KEY (`localityId`) REFERENCES `localities`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sales_profiles` ADD CONSTRAINT `sales_profiles_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `site_visits` ADD CONSTRAINT `site_visits_leadId_leads_id_fk` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `site_visits` ADD CONSTRAINT `site_visits_propertyId_properties_id_fk` FOREIGN KEY (`propertyId`) REFERENCES `properties`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `site_visits` ADD CONSTRAINT `site_visits_assignedTo_sales_profiles_id_fk` FOREIGN KEY (`assignedTo`) REFERENCES `sales_profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_leadId_leads_id_fk` FOREIGN KEY (`leadId`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_propertyId_properties_id_fk` FOREIGN KEY (`propertyId`) REFERENCES `properties`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_assignedTo_sales_profiles_id_fk` FOREIGN KEY (`assignedTo`) REFERENCES `sales_profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_completedBy_sales_profiles_id_fk` FOREIGN KEY (`completedBy`) REFERENCES `sales_profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entityType`,`entityId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `automation_rules_trigger_idx` ON `automation_rules` (`trigger`,`isActive`);--> statement-breakpoint
CREATE INDEX `automation_runs_rule_lead_idx` ON `automation_runs` (`ruleId`,`leadId`,`dedupeKey`);--> statement-breakpoint
CREATE INDEX `automation_runs_created_idx` ON `automation_runs` (`createdAt`);--> statement-breakpoint
CREATE INDEX `lead_activities_lead_idx` ON `lead_activities` (`leadId`,`activityAt`);--> statement-breakpoint
CREATE INDEX `lead_property_matches_lead_idx` ON `lead_property_matches` (`leadId`,`matchScore`);--> statement-breakpoint
CREATE INDEX `leads_phone_idx` ON `leads` (`normalizedPhone`);--> statement-breakpoint
CREATE INDEX `leads_assignment_idx` ON `leads` (`assignedTo`,`status`);--> statement-breakpoint
CREATE INDEX `leads_locality_idx` ON `leads` (`localityId`,`status`);--> statement-breakpoint
CREATE INDEX `leads_follow_up_idx` ON `leads` (`nextFollowUpAt`,`status`);--> statement-breakpoint
CREATE INDEX `leads_source_idx` ON `leads` (`sourceId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `locality_aliases_locality_idx` ON `locality_aliases` (`localityId`);--> statement-breakpoint
CREATE INDEX `locality_assignments_lookup_idx` ON `locality_assignments` (`localityId`,`isActive`,`priority`);--> statement-breakpoint
CREATE INDEX `notifications_user_read_idx` ON `notifications` (`userId`,`readAt`,`createdAt`);--> statement-breakpoint
CREATE INDEX `outbound_messages_status_idx` ON `outbound_messages` (`status`,`scheduledFor`);--> statement-breakpoint
CREATE INDEX `outbound_messages_lead_idx` ON `outbound_messages` (`leadId`);--> statement-breakpoint
CREATE INDEX `properties_locality_idx` ON `properties` (`localityId`,`status`);--> statement-breakpoint
CREATE INDEX `properties_price_idx` ON `properties` (`minPrice`,`maxPrice`);--> statement-breakpoint
CREATE INDEX `sales_profiles_active_idx` ON `sales_profiles` (`isActive`);--> statement-breakpoint
CREATE INDEX `site_visits_schedule_idx` ON `site_visits` (`scheduledAt`,`status`);--> statement-breakpoint
CREATE INDEX `site_visits_lead_idx` ON `site_visits` (`leadId`);--> statement-breakpoint
CREATE INDEX `tasks_assignee_due_idx` ON `tasks` (`assignedTo`,`status`,`dueAt`);--> statement-breakpoint
CREATE INDEX `tasks_lead_idx` ON `tasks` (`leadId`,`status`);