-- 20261116100000_notification_subject_employee
--
-- NotificationDelivery.subjectEmployeeId: the employee a notification is about
-- (the notify() context's subjectEmpId). Mail attachments (Document Templates →
-- Used in mails) attach an employee's own letter only when the delivery goes
-- to that same employee — a manager copied on the event never gets it.
--
-- Additive and idempotent: one nullable column, no data change.
-- APPLY BEFORE DEPLOYING the code that writes it: the app reads and writes
-- this column on every notification.
-- Apply with: node scripts/apply-migration.mjs 20261116100000_notification_subject_employee --apply

IF COL_LENGTH('dbo.NotificationDelivery', 'subjectEmployeeId') IS NULL
    ALTER TABLE [dbo].[NotificationDelivery] ADD [subjectEmployeeId] INT NULL;
