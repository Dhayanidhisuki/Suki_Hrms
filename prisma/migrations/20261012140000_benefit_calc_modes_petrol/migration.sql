-- 3.6 Benefits: calc-mode fields on BenefitRateByEmployeeType + vehicleType on PetrolAllowanceEntry
ALTER TABLE [dbo].[BenefitRateByEmployeeType]
ADD [calcMode] NVARCHAR(20) NOT NULL CONSTRAINT [BenefitRateByEmployeeType_calcMode_df] DEFAULT 'MONTHLY',
    [costPerUnit] DECIMAL(18, 2) NULL,
    [unitLabel] NVARCHAR(30) NULL,
    [monthlyUnits] DECIMAL(10, 2) NULL,
    [bikeRatePerKm] DECIMAL(18, 2) NULL,
    [carRatePerKm] DECIMAL(18, 2) NULL;

ALTER TABLE [dbo].[PetrolAllowanceEntry]
ADD [vehicleType] NVARCHAR(10) NULL;
