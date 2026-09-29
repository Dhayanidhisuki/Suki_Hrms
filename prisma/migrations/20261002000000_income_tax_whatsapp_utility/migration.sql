-- Last placeholder nav leaves (2026-10-02): Income Tax Slabs master +
-- WhatsApp / Utility Settings admin configs.
-- Hand-scoped migration: the live DB has drifted from migration history, so
-- this file contains ONLY the objects this change adds. Idempotent guards so
-- it is safe on environments where objects may already exist.
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID('dbo.IncomeTaxSlab', 'U') IS NULL
CREATE TABLE [dbo].[IncomeTaxSlab] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [regime] NVARCHAR(10) NOT NULL CONSTRAINT [IncomeTaxSlab_regime_df] DEFAULT 'NEW',
    [financialYear] NVARCHAR(9) NOT NULL,
    [minIncome] DECIMAL(18,2) NOT NULL,
    [maxIncome] DECIMAL(18,2),
    [ratePercent] DECIMAL(5,2) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [IncomeTaxSlab_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [IncomeTaxSlab_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [IncomeTaxSlab_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IncomeTaxSlab_regime_financialYear_idx' AND object_id = OBJECT_ID('dbo.IncomeTaxSlab'))
    CREATE NONCLUSTERED INDEX [IncomeTaxSlab_regime_financialYear_idx] ON [dbo].[IncomeTaxSlab]([regime],[financialYear]);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IncomeTaxSlab_code_idx' AND object_id = OBJECT_ID('dbo.IncomeTaxSlab'))
    CREATE NONCLUSTERED INDEX [IncomeTaxSlab_code_idx] ON [dbo].[IncomeTaxSlab]([code]);

-- CreateTable
IF OBJECT_ID('dbo.WhatsAppConfig', 'U') IS NULL
CREATE TABLE [dbo].[WhatsAppConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [provider] NVARCHAR(20) NOT NULL CONSTRAINT [WhatsAppConfig_provider_df] DEFAULT 'NONE',
    [businessPhoneNumber] NVARCHAR(20),
    [phoneNumberId] NVARCHAR(50),
    [displayName] NVARCHAR(100),
    [defaultCountryCode] NVARCHAR(6) NOT NULL CONSTRAINT [WhatsAppConfig_defaultCountryCode_df] DEFAULT '+91',
    [notifyPayslip] BIT NOT NULL CONSTRAINT [WhatsAppConfig_notifyPayslip_df] DEFAULT 0,
    [notifyLeaveStatus] BIT NOT NULL CONSTRAINT [WhatsAppConfig_notifyLeaveStatus_df] DEFAULT 0,
    [notifyAttendance] BIT NOT NULL CONSTRAINT [WhatsAppConfig_notifyAttendance_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [WhatsAppConfig_isActive_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WhatsAppConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [WhatsAppConfig_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [WhatsAppConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId])
);

-- CreateTable
IF OBJECT_ID('dbo.UtilitySettings', 'U') IS NULL
CREATE TABLE [dbo].[UtilitySettings] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [financialYearStartMonth] INT NOT NULL CONSTRAINT [UtilitySettings_financialYearStartMonth_df] DEFAULT 4,
    [dateFormat] NVARCHAR(12) NOT NULL CONSTRAINT [UtilitySettings_dateFormat_df] DEFAULT 'DD-MM-YYYY',
    [currencyCode] NVARCHAR(5) NOT NULL CONSTRAINT [UtilitySettings_currencyCode_df] DEFAULT 'INR',
    [defaultCountryCode] NVARCHAR(6) NOT NULL CONSTRAINT [UtilitySettings_defaultCountryCode_df] DEFAULT '+91',
    [decimalPlaces] INT NOT NULL CONSTRAINT [UtilitySettings_decimalPlaces_df] DEFAULT 2,
    [weekOffDay] INT NOT NULL CONSTRAINT [UtilitySettings_weekOffDay_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [UtilitySettings_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [UtilitySettings_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [UtilitySettings_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [UtilitySettings_companyId_key] UNIQUE NONCLUSTERED ([companyId])
);

COMMIT;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
