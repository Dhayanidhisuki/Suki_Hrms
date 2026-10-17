-- 20261017180000_benefit_rate_all_types
--
-- Benefit Components are no longer tied to one Employee Type. A component
-- with employeeTypeId = NULL applies to every type; the employees who get
-- it are the ones enrolled on their profile / during employee creation
-- (EmployeeBenefit). Existing rows keep the type they were created with.
-- The FK and index are dropped and re-created around the nullability change
-- because SQL Server refuses ALTER COLUMN on a column they depend on.
-- Idempotent.
--
-- Apply with: node scripts/apply-migration.mjs 20261017180000_benefit_rate_all_types --apply
-- (each statement runs on its own; the runner splits on ';', so no ';' inside a statement).

IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'BenefitRateByEmployeeType_employeeTypeId_fkey' AND parent_object_id = OBJECT_ID('dbo.BenefitRateByEmployeeType'))
    ALTER TABLE [dbo].[BenefitRateByEmployeeType] DROP CONSTRAINT [BenefitRateByEmployeeType_employeeTypeId_fkey];

IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'BenefitRateByEmployeeType_employeeTypeId_idx' AND object_id = OBJECT_ID('dbo.BenefitRateByEmployeeType'))
    DROP INDEX [BenefitRateByEmployeeType_employeeTypeId_idx] ON [dbo].[BenefitRateByEmployeeType];

IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.BenefitRateByEmployeeType') AND name = 'employeeTypeId' AND is_nullable = 0)
    ALTER TABLE [dbo].[BenefitRateByEmployeeType] ALTER COLUMN [employeeTypeId] INT NULL;

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'BenefitRateByEmployeeType_employeeTypeId_idx' AND object_id = OBJECT_ID('dbo.BenefitRateByEmployeeType'))
    CREATE NONCLUSTERED INDEX [BenefitRateByEmployeeType_employeeTypeId_idx] ON [dbo].[BenefitRateByEmployeeType]([employeeTypeId]);

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'BenefitRateByEmployeeType_employeeTypeId_fkey' AND parent_object_id = OBJECT_ID('dbo.BenefitRateByEmployeeType'))
    ALTER TABLE [dbo].[BenefitRateByEmployeeType] ADD CONSTRAINT [BenefitRateByEmployeeType_employeeTypeId_fkey] FOREIGN KEY ([employeeTypeId]) REFERENCES [dbo].[EmployeeType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
