-- Scheduled publishing: when set on a DRAFT, the announcement scheduler
-- auto-publishes it at this moment instead of waiting for a manual click.
ALTER TABLE [dbo].[Announcement] ADD
    [scheduledAt] DATETIME2 NULL;

CREATE INDEX [Announcement_status_scheduledAt_idx] ON [dbo].[Announcement]([status], [scheduledAt]);
