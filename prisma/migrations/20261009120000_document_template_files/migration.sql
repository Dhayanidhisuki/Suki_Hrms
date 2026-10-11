-- Company-uploaded PDF skeletons for generated documents. Each company admin
-- uploads their own payslip/letter/pass layout at /admin/document-templates;
-- the matching generator loads the active version with PDFDocument.load() and
-- draws only the data values on top. No row for (companyId, docType) means
-- the built-in layout is used. Versioned so re-issued documents reproduce.
CREATE TABLE [dbo].[DocumentTemplateFile] (
  [id] INT NOT NULL IDENTITY(1,1),
  [companyId] INT NOT NULL,
  [docType] NVARCHAR(40) NOT NULL,
  [versionNo] INT NOT NULL CONSTRAINT [DocumentTemplateFile_versionNo_df] DEFAULT 1,
  [fileName] NVARCHAR(200) NOT NULL,
  [filePath] NVARCHAR(500) NOT NULL,
  [fileSizeBytes] INT NOT NULL,
  [hasFormFields] BIT NOT NULL CONSTRAINT [DocumentTemplateFile_hasFormFields_df] DEFAULT 0,
  [effectiveFrom] DATETIME2 NOT NULL CONSTRAINT [DocumentTemplateFile_effectiveFrom_df] DEFAULT CURRENT_TIMESTAMP,
  [effectiveTo] DATETIME2 NULL,
  [isActive] BIT NOT NULL CONSTRAINT [DocumentTemplateFile_isActive_df] DEFAULT 1,
  [description] NVARCHAR(500) NULL,
  [uploadedByUserId] INT NULL,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [DocumentTemplateFile_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  [updatedAt] DATETIME2 NOT NULL,
  CONSTRAINT [DocumentTemplateFile_pkey] PRIMARY KEY CLUSTERED ([id]),
  CONSTRAINT [DocumentTemplateFile_companyId_docType_versionNo_key] UNIQUE NONCLUSTERED ([companyId], [docType], [versionNo]),
  CONSTRAINT [DocumentTemplateFile_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE
);
CREATE NONCLUSTERED INDEX [DocumentTemplateFile_companyId_docType_isActive_idx] ON [dbo].[DocumentTemplateFile]([companyId], [docType], [isActive]);
