-- Single optional attachment (image or PDF) on an announcement — stored on
-- disk via the existing saveUploadedFile()/uploads route, not in this table.
ALTER TABLE [dbo].[Announcement] ADD
    [attachmentFileName] NVARCHAR(260) NULL,
    [attachmentPath] NVARCHAR(500) NULL,
    [attachmentMimeType] NVARCHAR(100) NULL,
    [attachmentSizeBytes] INT NULL;
