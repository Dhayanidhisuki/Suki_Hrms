BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[PerformanceCycle] ADD [achievementCapMaxPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_achievementCapMaxPct_df] DEFAULT 120,
[achievementCapMinPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_achievementCapMinPct_df] DEFAULT 0,
[chainType] NVARCHAR(30) NOT NULL CONSTRAINT [PerformanceCycle_chainType_df] DEFAULT 'SELF_MANAGER_HR',
[selfAssessmentDeadlineDays] INT NOT NULL CONSTRAINT [PerformanceCycle_selfAssessmentDeadlineDays_df] DEFAULT 7;

-- AlterTable
ALTER TABLE [dbo].[EmployeeGoalSet] ADD [chainType] NVARCHAR(30),
[hrFinalizedAt] DATETIME2,
[hrFinalizedByUserId] INT,
[managerActionByUserId] INT,
[managerAssessmentSubmittedAt] DATETIME2,
[overallAchievementPct] DECIMAL(7,2),
[overallScore] DECIMAL(7,2),
[ratingScaleId] INT,
[returnRemark] NVARCHAR(1000),
[returnedByStage] NVARCHAR(20),
[returnedToStage] NVARCHAR(20),
[reviewerActionByUserId] INT,
[reviewerAssessmentSubmittedAt] DATETIME2,
[selfAssessmentDueAt] DATETIME2,
[selfAssessmentSkipped] BIT NOT NULL CONSTRAINT [EmployeeGoalSet_selfAssessmentSkipped_df] DEFAULT 0,
[selfAssessmentSubmittedAt] DATETIME2;

-- AlterTable
ALTER TABLE [dbo].[EmployeeGoalKpi] ADD [achievementPct] DECIMAL(7,2),
[actualValue] DECIMAL(18,4),
[managerRating] DECIMAL(5,2),
[reviewerComments] NVARCHAR(1000),
[reviewerRating] DECIMAL(5,2),
[selfRating] DECIMAL(5,2),
[weightedScore] DECIMAL(7,2);

-- CreateTable
CREATE TABLE [dbo].[RatingScale] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [label] NVARCHAR(60) NOT NULL,
    [grade] NVARCHAR(10) NOT NULL,
    [minScore] DECIMAL(5,2) NOT NULL,
    [maxScore] DECIMAL(5,2) NOT NULL,
    [sortOrder] INT NOT NULL CONSTRAINT [RatingScale_sortOrder_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [RatingScale_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RatingScale_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [RatingScale_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [RatingScale_companyId_code_key] UNIQUE NONCLUSTERED ([companyId],[code])
);

-- CreateTable
CREATE TABLE [dbo].[KpiRevision] (
    [id] INT NOT NULL IDENTITY(1,1),
    [goalKpiId] INT NOT NULL,
    [originalTarget] DECIMAL(18,4) NOT NULL,
    [revisedTarget] DECIMAL(18,4) NOT NULL,
    [revisionDate] DATE NOT NULL,
    [reason] NVARCHAR(500) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [KpiRevision_status_df] DEFAULT 'pending',
    [requestedByUserId] INT,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [KpiRevision_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [KpiRevision_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RatingScale_companyId_isActive_idx] ON [dbo].[RatingScale]([companyId], [isActive]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [KpiRevision_goalKpiId_idx] ON [dbo].[KpiRevision]([goalKpiId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [KpiRevision_status_idx] ON [dbo].[KpiRevision]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeGoalSet_ratingScaleId_idx] ON [dbo].[EmployeeGoalSet]([ratingScaleId]);

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeGoalSet] ADD CONSTRAINT [EmployeeGoalSet_ratingScaleId_fkey] FOREIGN KEY ([ratingScaleId]) REFERENCES [dbo].[RatingScale]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[KpiRevision] ADD CONSTRAINT [KpiRevision_goalKpiId_fkey] FOREIGN KEY ([goalKpiId]) REFERENCES [dbo].[EmployeeGoalKpi]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

