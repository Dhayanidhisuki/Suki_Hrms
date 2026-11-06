-- Finance reports: Project Costing + Salary JV (COPY-TABLE) + Budget Comparison.
-- Hand-scoped migration: the live DB has drifted from migration history, so
-- this file contains ONLY the objects this feature adds. Idempotent guards so
-- it is safe on environments where objects may already exist.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
IF COL_LENGTH('dbo.SalaryComponent', 'glCode') IS NULL
    ALTER TABLE [dbo].[SalaryComponent] ADD [glCode] NVARCHAR(30);
IF COL_LENGTH('dbo.SalaryComponent', 'glName') IS NULL
    ALTER TABLE [dbo].[SalaryComponent] ADD [glName] NVARCHAR(150);

-- CreateTable
IF OBJECT_ID('dbo.Project', 'U') IS NULL
CREATE TABLE [dbo].[Project] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(150) NOT NULL,
    [clientName] NVARCHAR(150),
    [isActive] BIT NOT NULL CONSTRAINT [Project_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Project_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Project_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Project_companyId_code_key] UNIQUE NONCLUSTERED ([companyId],[code])
);

-- CreateTable
IF OBJECT_ID('dbo.EmployeeProjectAllocation', 'U') IS NULL
CREATE TABLE [dbo].[EmployeeProjectAllocation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [projectId] INT NOT NULL,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [percentage] DECIMAL(5,2) NOT NULL,
    [category] NVARCHAR(20) NOT NULL CONSTRAINT [EmployeeProjectAllocation_category_df] DEFAULT 'PRODUCTION',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeProjectAllocation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeProjectAllocation_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [EmployeeProjectAllocation_employeeId_projectId_year_month_category_key] UNIQUE NONCLUSTERED ([employeeId],[projectId],[year],[month],[category])
);

-- CreateTable
IF OBJECT_ID('dbo.CompanyPayableGl', 'U') IS NULL
CREATE TABLE [dbo].[CompanyPayableGl] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [key] NVARCHAR(40) NOT NULL,
    [glCode] NVARCHAR(30) NOT NULL,
    [glName] NVARCHAR(150) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompanyPayableGl_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CompanyPayableGl_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [CompanyPayableGl_companyId_key_key] UNIQUE NONCLUSTERED ([companyId],[key])
);

-- CreateTable
IF OBJECT_ID('dbo.DepartmentBudget', 'U') IS NULL
CREATE TABLE [dbo].[DepartmentBudget] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [departmentId] INT NOT NULL,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [amount] DECIMAL(14,2) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DepartmentBudget_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DepartmentBudget_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [DepartmentBudget_companyId_departmentId_year_month_key] UNIQUE NONCLUSTERED ([companyId],[departmentId],[year],[month])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'Project_companyId_idx' AND object_id = OBJECT_ID('dbo.Project'))
    CREATE NONCLUSTERED INDEX [Project_companyId_idx] ON [dbo].[Project]([companyId]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'EmployeeProjectAllocation_projectId_year_month_idx' AND object_id = OBJECT_ID('dbo.EmployeeProjectAllocation'))
    CREATE NONCLUSTERED INDEX [EmployeeProjectAllocation_projectId_year_month_idx] ON [dbo].[EmployeeProjectAllocation]([projectId], [year], [month]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'DepartmentBudget_companyId_year_month_idx' AND object_id = OBJECT_ID('dbo.DepartmentBudget'))
    CREATE NONCLUSTERED INDEX [DepartmentBudget_companyId_year_month_idx] ON [dbo].[DepartmentBudget]([companyId], [year], [month]);

-- AddForeignKey
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'Project_companyId_fkey')
    ALTER TABLE [dbo].[Project] ADD CONSTRAINT [Project_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'EmployeeProjectAllocation_employeeId_fkey')
    ALTER TABLE [dbo].[EmployeeProjectAllocation] ADD CONSTRAINT [EmployeeProjectAllocation_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'EmployeeProjectAllocation_projectId_fkey')
    ALTER TABLE [dbo].[EmployeeProjectAllocation] ADD CONSTRAINT [EmployeeProjectAllocation_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[Project]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'CompanyPayableGl_companyId_fkey')
    ALTER TABLE [dbo].[CompanyPayableGl] ADD CONSTRAINT [CompanyPayableGl_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'DepartmentBudget_companyId_fkey')
    ALTER TABLE [dbo].[DepartmentBudget] ADD CONSTRAINT [DepartmentBudget_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'DepartmentBudget_departmentId_fkey')
    ALTER TABLE [dbo].[DepartmentBudget] ADD CONSTRAINT [DepartmentBudget_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
