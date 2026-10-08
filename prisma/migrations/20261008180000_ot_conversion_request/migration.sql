-- OT <-> Comp-Off conversion requests. An employee asks HR to change how a
-- weekly-off / holiday work day was settled; HR approves or rejects.
-- direction: COMPOFF_TO_OT (non-OT-eligible employee) | OT_TO_COMPOFF (OT-eligible employee).
CREATE TABLE [dbo].[OtConversionRequest] (
  [id] INT NOT NULL IDENTITY(1,1),
  [employeeId] INT NOT NULL,
  [workedDate] DATE NOT NULL,
  [direction] NVARCHAR(20) NOT NULL,
  [reason] NVARCHAR(500) NULL,
  [status] NVARCHAR(20) NOT NULL CONSTRAINT [OtConversionRequest_status_df] DEFAULT 'pending',
  [decidedByUserId] INT NULL,
  [decidedAt] DATETIME2 NULL,
  [rejectionReason] NVARCHAR(500) NULL,
  [createdByUserId] INT NULL,
  [createdAt] DATETIME2 NOT NULL CONSTRAINT [OtConversionRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
  [updatedAt] DATETIME2 NOT NULL CONSTRAINT [OtConversionRequest_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT [OtConversionRequest_pkey] PRIMARY KEY CLUSTERED ([id]),
  CONSTRAINT [OtConversionRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION
);
CREATE NONCLUSTERED INDEX [OtConversionRequest_employeeId_workedDate_idx] ON [dbo].[OtConversionRequest]([employeeId], [workedDate]);
CREATE NONCLUSTERED INDEX [OtConversionRequest_status_idx] ON [dbo].[OtConversionRequest]([status]);
