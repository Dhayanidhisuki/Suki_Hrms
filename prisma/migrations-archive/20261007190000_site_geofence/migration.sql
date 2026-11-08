-- Geofence fields for Site: mobile check-in/check-out radius validation.
ALTER TABLE [dbo].[Site] ADD [latitude] DECIMAL(9,6) NULL;
ALTER TABLE [dbo].[Site] ADD [longitude] DECIMAL(9,6) NULL;
ALTER TABLE [dbo].[Site] ADD [radiusMeters] INT NULL;
