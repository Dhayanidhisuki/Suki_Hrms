-- Admin-drawn value cells for flat/image PDF templates (visual layout editor
-- at /admin/document-templates). NULL = no layout saved for that version.
ALTER TABLE [dbo].[DocumentTemplateFile] ADD [layoutJson] NVARCHAR(MAX) NULL;
