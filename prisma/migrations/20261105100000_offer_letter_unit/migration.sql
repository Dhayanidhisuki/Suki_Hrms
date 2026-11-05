-- Final Selection: the offer's work location is a Unit (Chennai / Hosur), not one of the Sites.
-- Adds one empty, optional column. Safe to run twice. No existing row is changed.
-- OfferLetter.locationId stays, so offers that already name a Site keep showing it.

IF COL_LENGTH('dbo.OfferLetter', 'unitId') IS NULL
    ALTER TABLE [dbo].[OfferLetter] ADD [unitId] INT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'OfferLetter_unitId_fkey')
    EXEC('ALTER TABLE [dbo].[OfferLetter] ADD CONSTRAINT [OfferLetter_unitId_fkey] FOREIGN KEY ([unitId]) REFERENCES [dbo].[Unit]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION');
