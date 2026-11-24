-- "Cycle starts from": the first date a company's salary cycle follows its
-- cut-off day. A cut-off without it has no effect. Safe to run again.
IF COL_LENGTH('dbo.PayrollWorkflowConfig', 'cycleFrom') IS NULL
  ALTER TABLE [dbo].[PayrollWorkflowConfig] ADD [cycleFrom] DATE NULL;
