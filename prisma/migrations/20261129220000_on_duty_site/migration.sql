-- 20261129220000_on_duty_site
--
-- On-Duty requests can name a Masters > Sites entry. On the approved OD dates
-- the web punch is then also accepted at that site (on top of the employee's
-- own attendance sites); an OD with no site ("Others") lets the employee punch
-- from anywhere on those dates. Approved WFH dates likewise allow any location
-- (no schema change needed for that).
-- Additive and idempotent — one nullable column, its FK and an index.
--
-- Apply with: node scripts/apply-migration.mjs 20261129220000_on_duty_site --apply

IF COL_LENGTH('dbo.OnDutyRequest', 'siteId') IS NULL
    ALTER TABLE [dbo].[OnDutyRequest] ADD [siteId] INT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'OnDutyRequest_siteId_fkey')
    ALTER TABLE [dbo].[OnDutyRequest] ADD CONSTRAINT [OnDutyRequest_siteId_fkey] FOREIGN KEY ([siteId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'OnDutyRequest_siteId_idx' AND object_id = OBJECT_ID('dbo.OnDutyRequest'))
    CREATE NONCLUSTERED INDEX [OnDutyRequest_siteId_idx] ON [dbo].[OnDutyRequest]([siteId]);
