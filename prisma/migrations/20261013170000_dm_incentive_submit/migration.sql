-- 20261013170000_dm_incentive_submit
--
-- Double Machine & Other Incentives get a "submitted" step (an approver queue)
-- and record who submitted. Additive, nullable columns — existing rows and
-- statuses are untouched.

ALTER TABLE [dbo].[DoubleMachineIncentive] ADD
    [submittedByUserId] INT NULL,
    [submittedAt] DATETIME2 NULL;
