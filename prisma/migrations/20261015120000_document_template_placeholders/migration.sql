-- 20261015120000_document_template_placeholders
--
-- {{Placeholder}} document templates (Admin > Document Templates):
--   Company.logoFilePath           the company logo printed wherever a template has {{Company Logo}}
--   DocumentTemplateFile.fieldsJson the placeholders read from that upload and where each gets its value
--   GeneratedHrLetter.valuesJson   the values a letter was issued with (after HR / admin edits)
-- Additive nullable columns.

ALTER TABLE [dbo].[Company] ADD [logoFilePath] NVARCHAR(500) NULL;
ALTER TABLE [dbo].[DocumentTemplateFile] ADD [fieldsJson] NVARCHAR(MAX) NULL;
ALTER TABLE [dbo].[GeneratedHrLetter] ADD [valuesJson] NVARCHAR(MAX) NULL;
