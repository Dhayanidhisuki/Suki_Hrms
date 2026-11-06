-- 20261011000000_visitor_security_desk_flow
--
-- Security-desk flow: gate grace windows + checkout reminder config on
-- VisitorGateConfig; QR-extension request fields + reminder dedupe on
-- VisitorGatePass. Columns only — no existing data touched.

ALTER TABLE [dbo].[VisitorGateConfig] ADD
    [earlyCheckInGraceMinutes] INT NOT NULL CONSTRAINT [VisitorGateConfig_earlyCheckInGraceMinutes_df] DEFAULT 0,
    [checkOutGraceMinutes] INT NOT NULL CONSTRAINT [VisitorGateConfig_checkOutGraceMinutes_df] DEFAULT 0,
    [checkoutReminderMinutes] INT NOT NULL CONSTRAINT [VisitorGateConfig_checkoutReminderMinutes_df] DEFAULT 30;

ALTER TABLE [dbo].[VisitorGatePass] ADD
    [qrExtensionPending] BIT NOT NULL CONSTRAINT [VisitorGatePass_qrExtensionPending_df] DEFAULT 0,
    [qrExtensionMinutes] INT,
    [qrExtensionRequestedAt] DATETIME2,
    [qrExtensionRequestedBy] INT,
    [checkoutReminderSentAt] DATETIME2;
