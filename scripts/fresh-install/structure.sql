-- Table structure (tables, columns, PKs, uniques, indexes, FKs, defaults) of the snapshot database.
-- Generated 2026-11-05 by regenerate-snapshot.sh (prisma migrate diff --from-empty --to-url). Do not edit by hand.
BEGIN TRY

BEGIN TRAN;

-- CreateSchema
IF NOT EXISTS (SELECT * FROM sys.schemas WHERE name = N'dbo') EXEC sp_executesql N'CREATE SCHEMA [dbo];';

-- CreateTable
CREATE TABLE [dbo].[AllowanceConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [componentCode] NVARCHAR(30) NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [eligibilityType] NVARCHAR(20) NOT NULL CONSTRAINT [AllowanceConfig_eligibilityType_df] DEFAULT 'ALL',
    [eligibilityValue] NVARCHAR(200),
    [isActive] BIT NOT NULL CONSTRAINT [AllowanceConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_AllowanceConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [AllowanceConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Announcement] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [body] NVARCHAR(max) NOT NULL,
    [category] NVARCHAR(20) NOT NULL CONSTRAINT [DF__Announcem__categ__0B0940DD] DEFAULT 'GENERAL',
    [priority] NVARCHAR(10) NOT NULL CONSTRAINT [DF__Announcem__prior__0BFD6516] DEFAULT 'NORMAL',
    [status] NVARCHAR(12) NOT NULL CONSTRAINT [DF__Announcem__statu__0CF1894F] DEFAULT 'DRAFT',
    [publishedAt] DATETIME2,
    [expiresAt] DATETIME2,
    [createdByUserId] INT,
    [publishedByUserId] INT,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF__Announcem__creat__0DE5AD88] DEFAULT getutcdate(),
    [updatedAt] DATETIME2 NOT NULL,
    [audienceScopeType] NVARCHAR(20),
    [audienceScopeValues] NVARCHAR(2000),
    [attachmentFileName] NVARCHAR(260),
    [attachmentPath] NVARCHAR(500),
    [attachmentMimeType] NVARCHAR(100),
    [attachmentSizeBytes] INT,
    [scheduledAt] DATETIME2,
    CONSTRAINT [PK_Announcement] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AnnouncementRead] (
    [id] INT NOT NULL IDENTITY(1,1),
    [announcementId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [readAt] DATETIME2 NOT NULL CONSTRAINT [DF__Announcem__readA__10C21A33] DEFAULT getutcdate(),
    CONSTRAINT [PK_AnnouncementRead] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [AnnouncementRead_announcementId_employeeId_key] UNIQUE NONCLUSTERED ([announcementId] ASC,[employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AppointmentOrder] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [apptNo] NVARCHAR(40) NOT NULL,
    [offerLetterId] INT,
    [appointmentTemplateId] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [AppointmentOrder_status_df] DEFAULT 'Draft',
    [generatedPdfUrl] NVARCHAR(500),
    [sentAt] DATETIME2,
    [acceptedAt] DATETIME2,
    [declinedAt] DATETIME2,
    [remarks] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AppointmentOrder_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [AppointmentOrder_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [AppointmentOrder_apptNo_key] UNIQUE NONCLUSTERED ([apptNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AppointmentTemplate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [templateCode] NVARCHAR(20) NOT NULL,
    [templateName] NVARCHAR(100) NOT NULL,
    [subject] NVARCHAR(500) NOT NULL,
    [body] NVARCHAR(max) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [employmentType] NVARCHAR(30),
    [gradeId] INT,
    [locationId] INT,
    [version] NVARCHAR(20) NOT NULL CONSTRAINT [AppointmentTemplate_version_df] DEFAULT '1.0',
    [effectiveFrom] DATETIME2 NOT NULL CONSTRAINT [AppointmentTemplate_effectiveFrom_df] DEFAULT CURRENT_TIMESTAMP,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [AppointmentTemplate_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AppointmentTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [AppointmentTemplate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [AppointmentTemplate_templateCode_key] UNIQUE NONCLUSTERED ([templateCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ApprovalChainConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [module] NVARCHAR(50) NOT NULL,
    [stageName] NVARCHAR(50) NOT NULL,
    [stageOrder] INT NOT NULL,
    [approverType] NVARCHAR(20) NOT NULL,
    [approverRoleId] INT,
    [approverUserId] INT,
    [isActive] BIT NOT NULL CONSTRAINT [ApprovalChainConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ApprovalChainConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ApprovalChainConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ApprovalChainConfig_companyId_module_stageOrder_key] UNIQUE NONCLUSTERED ([companyId] ASC,[module] ASC,[stageOrder] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ApprovalFlowSetting] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [module] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [ApprovalFlowSetting_status_df] DEFAULT 'LIVE',
    [updatedByUserId] INT,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ApprovalFlowSetting_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ApprovalFlowSetting_companyId_module_key] UNIQUE NONCLUSTERED ([companyId] ASC,[module] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Assessment] (
    [id] INT NOT NULL CONSTRAINT [df_Assessment_id] DEFAULT NEXT VALUE FOR [dbo].[seq_Assessment],
    [companyId] INT NOT NULL,
    [trainingProgramId] INT,
    [trainingScheduleId] INT,
    [title] NVARCHAR(200) NOT NULL,
    [description] NVARCHAR(500),
    [assessmentType] NVARCHAR(20),
    [passingScore] FLOAT(53) NOT NULL CONSTRAINT [Assessment_passingScore_df] DEFAULT 70,
    [durationMinutes] INT,
    [questionIds] NVARCHAR(max),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Assessment_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [maxAttempts] INT NOT NULL CONSTRAINT [Assessment_maxAttempts_df] DEFAULT 1,
    [promoteOnPass] BIT NOT NULL CONSTRAINT [Assessment_promoteOnPass_df] DEFAULT 0,
    [promoteToLevelId] INT,
    CONSTRAINT [Assessment_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AssessmentAttempt] (
    [id] INT NOT NULL CONSTRAINT [df_AssessmentAttempt_id] DEFAULT NEXT VALUE FOR [dbo].[seq_AssessmentAttempt],
    [companyId] INT NOT NULL,
    [assessmentId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [answersJson] NVARCHAR(max),
    [totalScore] INT NOT NULL,
    [maxScore] INT NOT NULL,
    [scorePercent] INT NOT NULL,
    [result] NVARCHAR(20) NOT NULL,
    [startedAt] DATETIME2 NOT NULL CONSTRAINT [AssessmentAttempt_startedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [submittedAt] DATETIME2,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AssessmentAttempt_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [attemptNumber] INT NOT NULL CONSTRAINT [AssessmentAttempt_attemptNumber_df] DEFAULT 1,
    [timeTakenSeconds] INT,
    [questionIdsJson] NVARCHAR(max),
    CONSTRAINT [AssessmentAttempt_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AssetMaster] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [AssetMaster_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AssetMaster_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [AssetMaster_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [AssetMaster_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AttendanceBonusConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [bonusAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [AttendanceBonusConfig_bonusAmount_df] DEFAULT 0,
    [requiresZeroLop] BIT NOT NULL CONSTRAINT [AttendanceBonusConfig_requiresZeroLop_df] DEFAULT 1,
    [requiresZeroLate] BIT NOT NULL CONSTRAINT [AttendanceBonusConfig_requiresZeroLate_df] DEFAULT 0,
    [requiresZeroEarlyOut] BIT NOT NULL CONSTRAINT [AttendanceBonusConfig_requiresZeroEarlyOut_df] DEFAULT 0,
    [prorateByPayableDays] BIT NOT NULL CONSTRAINT [AttendanceBonusConfig_prorateByPayableDays_df] DEFAULT 0,
    [minPayableDaysPercent] DECIMAL(5,2) NOT NULL CONSTRAINT [AttendanceBonusConfig_minPayableDaysPercent_df] DEFAULT 100,
    [isActive] BIT NOT NULL CONSTRAINT [AttendanceBonusConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_AttendanceBonusConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [requiresZeroCl] BIT NOT NULL CONSTRAINT [AttendanceBonusConfig_requiresZeroCl_df] DEFAULT 0,
    CONSTRAINT [AttendanceBonusConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [AttendanceBonusConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AttendanceColorConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [zeroHoursColor] NVARCHAR(10) NOT NULL CONSTRAINT [AttendanceColorConfig_zeroHoursColor_df] DEFAULT '#ef4444',
    [shortHoursColor] NVARCHAR(10) NOT NULL CONSTRAINT [AttendanceColorConfig_shortHoursColor_df] DEFAULT '#f97316',
    [shortHoursThreshold] INT NOT NULL CONSTRAINT [AttendanceColorConfig_shortHoursThreshold_df] DEFAULT 4,
    [partialHoursColor] NVARCHAR(10) NOT NULL CONSTRAINT [AttendanceColorConfig_partialHoursColor_df] DEFAULT '#eab308',
    [partialHoursThreshold] INT NOT NULL CONSTRAINT [AttendanceColorConfig_partialHoursThreshold_df] DEFAULT 6,
    [normalHoursColor] NVARCHAR(10) NOT NULL CONSTRAINT [AttendanceColorConfig_normalHoursColor_df] DEFAULT '#22c55e',
    [normalHoursThreshold] INT NOT NULL CONSTRAINT [AttendanceColorConfig_normalHoursThreshold_df] DEFAULT 8,
    [extendedHoursColor] NVARCHAR(10) NOT NULL CONSTRAINT [AttendanceColorConfig_extendedHoursColor_df] DEFAULT '#15803d',
    [weeklyOffColor] NVARCHAR(10) NOT NULL CONSTRAINT [AttendanceColorConfig_weeklyOffColor_df] DEFAULT '#3b82f6',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_AttendanceColorConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [AttendanceColorConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [AttendanceColorConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AttendancePolicy] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [breakMinutesPerDay] INT NOT NULL CONSTRAINT [AttendancePolicy_breakMinutesPerDay_df] DEFAULT 30,
    [breakDeductible] BIT NOT NULL CONSTRAINT [AttendancePolicy_breakDeductible_df] DEFAULT 0,
    [lateGraceMinutes] INT NOT NULL CONSTRAINT [AttendancePolicy_lateGraceMinutes_df] DEFAULT 0,
    [earlyOutGraceMinutes] INT NOT NULL CONSTRAINT [AttendancePolicy_earlyOutGraceMinutes_df] DEFAULT 0,
    [halfDayMinHours] FLOAT(53),
    [halfDayMaxHours] FLOAT(53),
    [minFullDayHours] FLOAT(53) NOT NULL CONSTRAINT [AttendancePolicy_minFullDayHours_df] DEFAULT 8,
    [autoAbsentIfNoPunch] BIT NOT NULL CONSTRAINT [AttendancePolicy_autoAbsentIfNoPunch_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_AttendancePolicy_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [AttendancePolicy_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [AttendancePolicy_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AttendanceSourceDay] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [source] NVARCHAR(20) NOT NULL,
    [inTime] DATETIME2,
    [outTime] DATETIME2,
    [hours] FLOAT(53),
    [inLatitude] FLOAT(53),
    [inLongitude] FLOAT(53),
    [outLatitude] FLOAT(53),
    [outLongitude] FLOAT(53),
    [sourceRowId] NVARCHAR(50),
    [lastSeenAt] DATETIME2 NOT NULL CONSTRAINT [AttendanceSourceDay_lastSeenAt_df] DEFAULT CURRENT_TIMESTAMP,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AttendanceSourceDay_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [inPhoto] NVARCHAR(max),
    [outPhoto] NVARCHAR(max),
    CONSTRAINT [AttendanceSourceDay_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [AttendanceSourceDay_employeeId_date_source_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[date] ASC,[source] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AttendanceSyncRun] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [source] NVARCHAR(20) NOT NULL,
    [trigger] NVARCHAR(20) NOT NULL,
    [rangeStart] DATE NOT NULL,
    [rangeEnd] DATE NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [AttendanceSyncRun_status_df] DEFAULT 'running',
    [rowsFetched] INT NOT NULL CONSTRAINT [AttendanceSyncRun_rowsFetched_df] DEFAULT 0,
    [daysCreated] INT NOT NULL CONSTRAINT [AttendanceSyncRun_daysCreated_df] DEFAULT 0,
    [daysUpdated] INT NOT NULL CONSTRAINT [AttendanceSyncRun_daysUpdated_df] DEFAULT 0,
    [daysUnchanged] INT NOT NULL CONSTRAINT [AttendanceSyncRun_daysUnchanged_df] DEFAULT 0,
    [skippedFrozen] INT NOT NULL CONSTRAINT [AttendanceSyncRun_skippedFrozen_df] DEFAULT 0,
    [skippedProtected] INT NOT NULL CONSTRAINT [AttendanceSyncRun_skippedProtected_df] DEFAULT 0,
    [needsReview] INT NOT NULL CONSTRAINT [AttendanceSyncRun_needsReview_df] DEFAULT 0,
    [unmatchedUserIds] NVARCHAR(max),
    [error] NVARCHAR(2000),
    [triggeredByUserId] INT,
    [startedAt] DATETIME2 NOT NULL CONSTRAINT [AttendanceSyncRun_startedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [finishedAt] DATETIME2,
    CONSTRAINT [AttendanceSyncRun_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[AuditLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT,
    [entityType] NVARCHAR(60) NOT NULL,
    [entityId] INT,
    [entityRef] NVARCHAR(60),
    [action] NVARCHAR(30) NOT NULL,
    [actorUserId] INT,
    [actorEmpId] INT,
    [actorSource] NVARCHAR(20) NOT NULL CONSTRAINT [AuditLog_actorSource_df] DEFAULT 'user',
    [onBehalfOfEmpId] INT,
    [beforeJson] NVARCHAR(max),
    [afterJson] NVARCHAR(max),
    [changedFields] NVARCHAR(1000),
    [remark] NVARCHAR(1000),
    [correlationId] NVARCHAR(60),
    [ipAddress] NVARCHAR(45),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AuditLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [AuditLog_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BankFileTemplate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [bankName] NVARCHAR(100) NOT NULL,
    [fileFormat] NVARCHAR(20) NOT NULL CONSTRAINT [BankFileTemplate_fileFormat_df] DEFAULT 'CSV',
    [delimiter] NVARCHAR(5) NOT NULL CONSTRAINT [BankFileTemplate_delimiter_df] DEFAULT ',',
    [columnMapping] NVARCHAR(2000) NOT NULL,
    [headerRow] BIT NOT NULL CONSTRAINT [BankFileTemplate_headerRow_df] DEFAULT 1,
    [footerRow] BIT NOT NULL CONSTRAINT [BankFileTemplate_footerRow_df] DEFAULT 0,
    [footerTemplate] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [BankFileTemplate_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_BankFileTemplate_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [BankFileTemplate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [BankFileTemplate_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BankMailContact] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [bankName] NVARCHAR(100) NOT NULL,
    [toEmails] NVARCHAR(500) NOT NULL,
    [ccEmails] NVARCHAR(500),
    [contactName] NVARCHAR(100),
    [isActive] BIT NOT NULL CONSTRAINT [BankMailContact_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BankMailContact_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [BankMailContact_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [BankMailContact_companyId_bankName_key] UNIQUE NONCLUSTERED ([companyId] ASC,[bankName] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BankMailDispatch] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [payrollRunId] INT NOT NULL,
    [bankName] NVARCHAR(100) NOT NULL,
    [toEmails] NVARCHAR(500) NOT NULL,
    [ccEmails] NVARCHAR(500),
    [subject] NVARCHAR(300) NOT NULL,
    [body] NVARCHAR(max) NOT NULL,
    [attachments] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL,
    [error] NVARCHAR(500),
    [sentByUserId] INT,
    [sentAt] DATETIME2 NOT NULL CONSTRAINT [BankMailDispatch_sentAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [BankMailDispatch_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BankMailTemplate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [subject] NVARCHAR(300) NOT NULL,
    [body] NVARCHAR(max) NOT NULL,
    [updatedByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BankMailTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [BankMailTemplate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [BankMailTemplate_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BenefitRateByEmployeeType] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [employeeTypeId] INT,
    [amount] DECIMAL(18,2) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [BenefitRateByEmployeeType_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BenefitRateByEmployeeType_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [salaryComponentId] INT,
    [calcMode] NVARCHAR(20) NOT NULL CONSTRAINT [BenefitRateByEmployeeType_calcMode_df] DEFAULT 'MONTHLY',
    [costPerUnit] DECIMAL(18,2),
    [unitLabel] NVARCHAR(30),
    [monthlyUnits] DECIMAL(10,2),
    [bikeRatePerKm] DECIMAL(18,2),
    [carRatePerKm] DECIMAL(18,2),
    CONSTRAINT [BenefitRateByEmployeeType_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [BenefitRateByEmployeeType_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BenefitRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [benefitRateId] INT NOT NULL,
    [reason] NVARCHAR(500) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [BenefitRequest_status_df] DEFAULT 'PENDING',
    [requestedAt] DATETIME2 NOT NULL CONSTRAINT [BenefitRequest_requestedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [decidedAt] DATETIME2,
    [decidedByUserId] INT,
    [decisionRemarks] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BenefitRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [BenefitRequest_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [BenefitRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BgvStep] (
    [id] INT NOT NULL IDENTITY(1,1),
    [stepCode] NVARCHAR(20) NOT NULL,
    [stepName] NVARCHAR(100) NOT NULL,
    [sequence] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [BgvStep_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BgvStep_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [BgvStep_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [BgvStep_stepCode_key] UNIQUE NONCLUSTERED ([stepCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BiometricAttendanceImport] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [empIdRaw] NVARCHAR(20) NOT NULL,
    [year] INT NOT NULL,
    [attForMonth] NVARCHAR(30) NOT NULL,
    [periodStartDate] DATE NOT NULL,
    [refNo] INT,
    [total] DECIMAL(10,2) NOT NULL CONSTRAINT [BiometricAttendanceImport_total_df] DEFAULT 0,
    [totalLom] DECIMAL(10,2) NOT NULL CONSTRAINT [BiometricAttendanceImport_totalLom_df] DEFAULT 0,
    [totalOtHrs] DECIMAL(10,2) NOT NULL CONSTRAINT [BiometricAttendanceImport_totalOtHrs_df] DEFAULT 0,
    [fromWhere] NVARCHAR(20) NOT NULL CONSTRAINT [BiometricAttendanceImport_fromWhere_df] DEFAULT 'MANUAL',
    [attEndMonth] DATETIME2,
    [creatUserIdCd] NVARCHAR(50),
    [creatDt] DATETIME2,
    [lstUpdtUserIdCd] NVARCHAR(50),
    [lstUpdtTs] DATETIME2,
    [day1] DECIMAL(6,2),
    [day2] DECIMAL(6,2),
    [day3] DECIMAL(6,2),
    [day4] DECIMAL(6,2),
    [day5] DECIMAL(6,2),
    [day6] DECIMAL(6,2),
    [day7] DECIMAL(6,2),
    [day8] DECIMAL(6,2),
    [day9] DECIMAL(6,2),
    [day10] DECIMAL(6,2),
    [day11] DECIMAL(6,2),
    [day12] DECIMAL(6,2),
    [day13] DECIMAL(6,2),
    [day14] DECIMAL(6,2),
    [day15] DECIMAL(6,2),
    [day16] DECIMAL(6,2),
    [day17] DECIMAL(6,2),
    [day18] DECIMAL(6,2),
    [day19] DECIMAL(6,2),
    [day20] DECIMAL(6,2),
    [day21] DECIMAL(6,2),
    [day22] DECIMAL(6,2),
    [day23] DECIMAL(6,2),
    [day24] DECIMAL(6,2),
    [day25] DECIMAL(6,2),
    [day26] DECIMAL(6,2),
    [day27] DECIMAL(6,2),
    [day28] DECIMAL(6,2),
    [day29] DECIMAL(6,2),
    [day30] DECIMAL(6,2),
    [day31] DECIMAL(6,2),
    [day1InTime] DECIMAL(6,2),
    [day2InTime] DECIMAL(6,2),
    [day3InTime] DECIMAL(6,2),
    [day4InTime] DECIMAL(6,2),
    [day5InTime] DECIMAL(6,2),
    [day6InTime] DECIMAL(6,2),
    [day7InTime] DECIMAL(6,2),
    [day8InTime] DECIMAL(6,2),
    [day9InTime] DECIMAL(6,2),
    [day10InTime] DECIMAL(6,2),
    [day11InTime] DECIMAL(6,2),
    [day12InTime] DECIMAL(6,2),
    [day13InTime] DECIMAL(6,2),
    [day14InTime] DECIMAL(6,2),
    [day15InTime] DECIMAL(6,2),
    [day16InTime] DECIMAL(6,2),
    [day17InTime] DECIMAL(6,2),
    [day18InTime] DECIMAL(6,2),
    [day19InTime] DECIMAL(6,2),
    [day20InTime] DECIMAL(6,2),
    [day21InTime] DECIMAL(6,2),
    [day22InTime] DECIMAL(6,2),
    [day23InTime] DECIMAL(6,2),
    [day24InTime] DECIMAL(6,2),
    [day25InTime] DECIMAL(6,2),
    [day26InTime] DECIMAL(6,2),
    [day27InTime] DECIMAL(6,2),
    [day28InTime] DECIMAL(6,2),
    [day29InTime] DECIMAL(6,2),
    [day30InTime] DECIMAL(6,2),
    [day31InTime] DECIMAL(6,2),
    [day1OutTime] DECIMAL(6,2),
    [day2OutTime] DECIMAL(6,2),
    [day3OutTime] DECIMAL(6,2),
    [day4OutTime] DECIMAL(6,2),
    [day5OutTime] DECIMAL(6,2),
    [day6OutTime] DECIMAL(6,2),
    [day7OutTime] DECIMAL(6,2),
    [day8OutTime] DECIMAL(6,2),
    [day9OutTime] DECIMAL(6,2),
    [day10OutTime] DECIMAL(6,2),
    [day11OutTime] DECIMAL(6,2),
    [day12OutTime] DECIMAL(6,2),
    [day13OutTime] DECIMAL(6,2),
    [day14OutTime] DECIMAL(6,2),
    [day15OutTime] DECIMAL(6,2),
    [day16OutTime] DECIMAL(6,2),
    [day17OutTime] DECIMAL(6,2),
    [day18OutTime] DECIMAL(6,2),
    [day19OutTime] DECIMAL(6,2),
    [day20OutTime] DECIMAL(6,2),
    [day21OutTime] DECIMAL(6,2),
    [day22OutTime] DECIMAL(6,2),
    [day23OutTime] DECIMAL(6,2),
    [day24OutTime] DECIMAL(6,2),
    [day25OutTime] DECIMAL(6,2),
    [day26OutTime] DECIMAL(6,2),
    [day27OutTime] DECIMAL(6,2),
    [day28OutTime] DECIMAL(6,2),
    [day29OutTime] DECIMAL(6,2),
    [day30OutTime] DECIMAL(6,2),
    [day31OutTime] DECIMAL(6,2),
    [matchedEmployeeId] INT,
    [processedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BiometricAttendanceImport_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [BiometricAttendanceImport_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [BiometricAttendanceImport_companyId_empIdRaw_year_attForMonth_key] UNIQUE NONCLUSTERED ([companyId] ASC,[empIdRaw] ASC,[year] ASC,[attForMonth] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BiometricSyncRun] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [trigger] NVARCHAR(20) NOT NULL,
    [rangeStart] DATE NOT NULL,
    [rangeEnd] DATE NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [BiometricSyncRun_status_df] DEFAULT 'running',
    [rowsFetched] INT NOT NULL CONSTRAINT [BiometricSyncRun_rowsFetched_df] DEFAULT 0,
    [daysCreated] INT NOT NULL CONSTRAINT [BiometricSyncRun_daysCreated_df] DEFAULT 0,
    [daysUpdated] INT NOT NULL CONSTRAINT [BiometricSyncRun_daysUpdated_df] DEFAULT 0,
    [daysUnchanged] INT NOT NULL CONSTRAINT [BiometricSyncRun_daysUnchanged_df] DEFAULT 0,
    [skippedFrozen] INT NOT NULL CONSTRAINT [BiometricSyncRun_skippedFrozen_df] DEFAULT 0,
    [unmatchedUserIds] NVARCHAR(max),
    [error] NVARCHAR(2000),
    [triggeredByUserId] INT,
    [startedAt] DATETIME2 NOT NULL CONSTRAINT [BiometricSyncRun_startedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [finishedAt] DATETIME2,
    CONSTRAINT [BiometricSyncRun_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BonusRate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [ratePercent] DECIMAL(5,2) NOT NULL,
    [minRatePercent] DECIMAL(5,2) NOT NULL,
    [maxRatePercent] DECIMAL(5,2) NOT NULL,
    [wageEligibilityCeiling] DECIMAL(18,2) NOT NULL,
    [calculationWageCeiling] DECIMAL(18,2) NOT NULL,
    [minWorkingDays] INT NOT NULL CONSTRAINT [BonusRate_minWorkingDays_df] DEFAULT 30,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [BonusRate_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BonusRate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [companyId] INT NOT NULL,
    [calculationType] NVARCHAR(30) NOT NULL CONSTRAINT [BonusRate_calculationType_df] DEFAULT 'BASIC_PROJECTION',
    CONSTRAINT [BonusRate_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BonusRecord] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [acYear] INT NOT NULL,
    [currentGross] DECIMAL(18,2) NOT NULL,
    [currentBasic] DECIMAL(18,2) NOT NULL,
    [doj] DATETIME2 NOT NULL,
    [yearsOfService] DECIMAL(6,2) NOT NULL,
    [eligibilityStatus] NVARCHAR(30) NOT NULL,
    [eligibilityReason] NVARCHAR(500),
    [bonusPercent] DECIMAL(5,2),
    [bonusAmount] DECIMAL(18,2),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [BonusRecord_status_df] DEFAULT 'PENDING',
    [holdReason] NVARCHAR(500),
    [rejectReason] NVARCHAR(500),
    [remarks] NVARCHAR(500),
    [appliedPayrollRunId] INT,
    [appliedAt] DATETIME2,
    [calculatedAt] DATETIME2,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BonusRecord_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [annualBonusWage] DECIMAL(18,2),
    [calculationType] NVARCHAR(30) NOT NULL CONSTRAINT [BonusRecord_calculationType_df] DEFAULT 'BASIC_PROJECTION',
    [bonusType] NVARCHAR(30) NOT NULL CONSTRAINT [BonusRecord_bonusType_df] DEFAULT 'ANNUAL',
    [monthlyAccrual] DECIMAL(18,2) NOT NULL CONSTRAINT [BonusRecord_monthlyAccrual_df] DEFAULT 0,
    [totalAccrued] DECIMAL(18,2) NOT NULL CONSTRAINT [BonusRecord_totalAccrued_df] DEFAULT 0,
    [totalPaid] DECIMAL(18,2) NOT NULL CONSTRAINT [BonusRecord_totalPaid_df] DEFAULT 0,
    [balanceDue] DECIMAL(18,2) NOT NULL CONSTRAINT [BonusRecord_balanceDue_df] DEFAULT 0,
    CONSTRAINT [BonusRecord_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [BonusRecord_companyId_employeeId_acYear_key] UNIQUE NONCLUSTERED ([companyId] ASC,[employeeId] ASC,[acYear] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[BusinessUnit] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [headEmpId] INT,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [BusinessUnit_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [BusinessUnit_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [BusinessUnit_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [BusinessUnit_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CallInterview] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [recruiterId] INT,
    [callDate] DATETIME2 NOT NULL,
    [callTime] NVARCHAR(10),
    [callOutcome] NVARCHAR(40) NOT NULL,
    [candidateInterested] BIT NOT NULL CONSTRAINT [CallInterview_candidateInterested_df] DEFAULT 0,
    [expectedSalary] DECIMAL(18,2),
    [noticePeriod] NVARCHAR(100),
    [availableJoiningDate] DATETIME2,
    [remarks] NVARCHAR(max),
    [nextAction] NVARCHAR(200),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CallInterview_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CallInterview_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Candidate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [applicationNo] NVARCHAR(40) NOT NULL,
    [applicantDate] DATETIME2 NOT NULL CONSTRAINT [Candidate_applicantDate_df] DEFAULT CURRENT_TIMESTAMP,
    [title] NVARCHAR(10),
    [firstName] NVARCHAR(100) NOT NULL,
    [lastName] NVARCHAR(100) NOT NULL,
    [mobile] NVARCHAR(20) NOT NULL,
    [email] NVARCHAR(100) NOT NULL,
    [dateOfBirth] DATETIME2,
    [aadhaar] NVARCHAR(20),
    [departmentId] INT,
    [designationId] INT,
    [jobPostingId] INT,
    [sourceChannelId] INT,
    [referenceComments] NVARCHAR(500),
    [currentStatusId] INT,
    [createdById] INT,
    [isActive] BIT NOT NULL CONSTRAINT [Candidate_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Candidate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [convertedEmployeeId] INT,
    [experienceType] NVARCHAR(20),
    [experienceYears] DECIMAL(4,1),
    [previousCompany] NVARCHAR(150),
    CONSTRAINT [Candidate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Candidate_applicationNo_key] UNIQUE NONCLUSTERED ([applicationNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidateActivityLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [action] NVARCHAR(200) NOT NULL,
    [fromStatus] NVARCHAR(40),
    [toStatus] NVARCHAR(40),
    [performedById] INT,
    [remarks] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateActivityLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CandidateActivityLog_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidateBgv] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [bgvStepId] INT NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateBgv_status_df] DEFAULT 'Not Initiated',
    [contactName] NVARCHAR(100),
    [contactPhone] NVARCHAR(20),
    [performedAt] DATETIME2,
    [outcome] NVARCHAR(500),
    [remarks] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateBgv_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CandidateBgv_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidateChecklistItem] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [checklistMasterId] INT NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateChecklistItem_status_df] DEFAULT 'Not Received',
    [updatedAt] DATETIME2 NOT NULL,
    [updatedById] INT,
    CONSTRAINT [CandidateChecklistItem_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CandidateChecklistItem_candidateId_checklistMasterId_key] UNIQUE NONCLUSTERED ([candidateId] ASC,[checklistMasterId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidateDetail] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [gender] NVARCHAR(10),
    [nationality] NVARCHAR(50),
    [religion] NVARCHAR(50),
    [bloodGroup] NVARCHAR(10),
    [maritalStatus] NVARCHAR(20),
    [communicationAddress] NVARCHAR(max),
    [permanentAddress] NVARCHAR(max),
    [languages] NVARCHAR(500),
    [spouseName] NVARCHAR(100),
    [dependents] NVARCHAR(max),
    [references] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateDetail_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CandidateDetail_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CandidateDetail_candidateId_key] UNIQUE NONCLUSTERED ([candidateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidateDocument] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [documentTypeId] INT NOT NULL,
    [fileUrl] NVARCHAR(500),
    [fileName] NVARCHAR(200),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateDocument_status_df] DEFAULT 'Uploaded',
    [verifiedById] INT,
    [verifiedAt] DATETIME2,
    [remarks] NVARCHAR(500),
    [version] INT NOT NULL CONSTRAINT [CandidateDocument_version_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateDocument_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [verifierRemarks] NVARCHAR(500),
    [storagePath] NVARCHAR(500),
    [mimeType] NVARCHAR(100),
    [fileSize] INT,
    [expiryDate] DATE,
    CONSTRAINT [CandidateDocument_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidateFollowUp] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [dueDate] DATE NOT NULL,
    [dueTime] NVARCHAR(10),
    [type] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateFollowUp_type_df] DEFAULT 'Call',
    [notes] NVARCHAR(1000),
    [assignedToId] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateFollowUp_status_df] DEFAULT 'Open',
    [outcome] NVARCHAR(1000),
    [completedAt] DATETIME2,
    [createdById] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateFollowUp_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CandidateFollowUp_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidateJoining] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [offerLetterId] INT,
    [joiningDate] DATETIME2,
    [joiningStatus] NVARCHAR(30) NOT NULL CONSTRAINT [CandidateJoining_joiningStatus_df] DEFAULT 'Offer Released',
    [actualJoiningDate] DATETIME2,
    [approvalStatus] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateJoining_approvalStatus_df] DEFAULT 'Pending',
    [approverId] INT,
    [approvedAt] DATETIME2,
    [approvalRemarks] NVARCHAR(max),
    [remarks] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateJoining_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CandidateJoining_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CandidateJoining_candidateId_key] UNIQUE NONCLUSTERED ([candidateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidateOtherDocument] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [otherDocTypeId] INT NOT NULL,
    [documentName] NVARCHAR(200) NOT NULL,
    [fileName] NVARCHAR(200),
    [filePath] NVARCHAR(500),
    [verificationStatus] NVARCHAR(20) NOT NULL CONSTRAINT [CandidateOtherDocument_verificationStatus_df] DEFAULT 'Pending',
    [remarks] NVARCHAR(500),
    [uploadedAt] DATETIME2 NOT NULL CONSTRAINT [CandidateOtherDocument_uploadedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [verifiedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidateOtherDocument_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CandidateOtherDocument_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidatePortalMessage] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [fromRole] NVARCHAR(20) NOT NULL,
    [fromName] NVARCHAR(200) NOT NULL,
    [message] NVARCHAR(max) NOT NULL,
    [isRead] BIT NOT NULL CONSTRAINT [CandidatePortalMessage_isRead_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidatePortalMessage_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CandidatePortalMessage_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CandidatePortalToken] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [token] NVARCHAR(100) NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    [revokedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CandidatePortalToken_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [lastUsedAt] DATETIME2,
    CONSTRAINT [CandidatePortalToken_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CandidatePortalToken_token_key] UNIQUE NONCLUSTERED ([token] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CanteenToken] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [tokensUsed] INT NOT NULL CONSTRAINT [CanteenToken_tokensUsed_df] DEFAULT 0,
    [ratePerToken] DECIMAL(18,2) NOT NULL,
    [employeeContribution] DECIMAL(18,2) NOT NULL,
    [companyContribution] DECIMAL(18,2) NOT NULL CONSTRAINT [CanteenToken_companyContribution_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_CanteenToken_createdAt] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CanteenToken_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Category] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Category_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Category_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Category_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Category_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CertificationMaster] (
    [id] INT NOT NULL CONSTRAINT [CertificationMaster_id_df] DEFAULT NEXT VALUE FOR [dbo].[CertificationMaster_seq],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(150) NOT NULL,
    [issuingBody] NVARCHAR(150),
    [validityMonths] INT,
    [category] NVARCHAR(100),
    [isMandatory] BIT NOT NULL CONSTRAINT [CertificationMaster_isMandatory_df] DEFAULT 0,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [CertificationMaster_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CertificationMaster_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CertificationMaster_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ChatGroup] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [kind] NVARCHAR(10) NOT NULL CONSTRAINT [ChatGroup_kind_df] DEFAULT 'GROUP',
    [name] NVARCHAR(120),
    [description] NVARCHAR(500),
    [directKey] NVARCHAR(40),
    [createdByUserId] INT NOT NULL,
    [isArchived] BIT NOT NULL CONSTRAINT [ChatGroup_isArchived_df] DEFAULT 0,
    [lastMessageAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ChatGroup_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ChatGroup_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ChatGroup_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ChatGroupMember] (
    [id] INT NOT NULL IDENTITY(1,1),
    [groupId] INT NOT NULL,
    [userId] INT NOT NULL,
    [role] NVARCHAR(10) NOT NULL CONSTRAINT [ChatGroupMember_role_df] DEFAULT 'MEMBER',
    [addedByUserId] INT,
    [lastReadAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ChatGroupMember_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ChatGroupMember_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ChatGroupMember_groupId_userId_key] UNIQUE NONCLUSTERED ([groupId] ASC,[userId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ChatMessage] (
    [id] INT NOT NULL IDENTITY(1,1),
    [groupId] INT NOT NULL,
    [senderUserId] INT NOT NULL,
    [body] NVARCHAR(max),
    [attachmentPath] NVARCHAR(500),
    [attachmentName] NVARCHAR(255),
    [attachmentType] NVARCHAR(100),
    [attachmentSize] INT,
    [editedAt] DATETIME2,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ChatMessage_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ChatMessage_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ChecklistMaster] (
    [id] INT NOT NULL IDENTITY(1,1),
    [itemCode] NVARCHAR(20) NOT NULL,
    [itemName] NVARCHAR(200) NOT NULL,
    [sourceForm] NVARCHAR(100),
    [mandatory] BIT NOT NULL CONSTRAINT [ChecklistMaster_mandatory_df] DEFAULT 1,
    [isActive] BIT NOT NULL CONSTRAINT [ChecklistMaster_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ChecklistMaster_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ChecklistMaster_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ChecklistMaster_itemCode_key] UNIQUE NONCLUSTERED ([itemCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CommunicationLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [emailTemplateId] INT,
    [eventType] NVARCHAR(40) NOT NULL,
    [toEmail] NVARCHAR(100) NOT NULL,
    [subject] NVARCHAR(500) NOT NULL,
    [body] NVARCHAR(max) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [CommunicationLog_status_df] DEFAULT 'Sent',
    [deliveryStatus] NVARCHAR(20),
    [createdById] INT,
    [sentAt] DATETIME2 NOT NULL CONSTRAINT [CommunicationLog_sentAt_df] DEFAULT CURRENT_TIMESTAMP,
    [errorMessage] NVARCHAR(500),
    [attachmentName] NVARCHAR(200),
    [triggeredBy] NVARCHAR(20),
    CONSTRAINT [CommunicationLog_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Company] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Company_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Company_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [address] NVARCHAR(500),
    [factoryRegNo] NVARCHAR(50),
    [addressLine1] NVARCHAR(150),
    [addressLine2] NVARCHAR(150),
    [city] NVARCHAR(60),
    [state] NVARCHAR(60),
    [pincode] NVARCHAR(10),
    [phone] NVARCHAR(30),
    [email] NVARCHAR(120),
    [hrmsAttendancePunchEnabled] BIT NOT NULL CONSTRAINT [DF_Company_hrmsAttendancePunchEnabled] DEFAULT 0,
    [logoFilePath] NVARCHAR(500),
    [biometricSyncEnabled] BIT NOT NULL CONSTRAINT [DF_Company_biometricSyncEnabled] DEFAULT 1,
    [appSyncEnabled] BIT NOT NULL CONSTRAINT [DF_Company_appSyncEnabled] DEFAULT 1,
    [essSelfEditEnabled] BIT NOT NULL CONSTRAINT [Company_essSelfEditEnabled_df] DEFAULT 0,
    CONSTRAINT [Company_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Company_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CompanyModule] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [moduleKey] NVARCHAR(50) NOT NULL,
    [enabled] BIT NOT NULL CONSTRAINT [CompanyModule_enabled_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompanyModule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CompanyModule_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CompanyModule_companyId_moduleKey_key] UNIQUE NONCLUSTERED ([companyId] ASC,[moduleKey] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CompanyPayableGl] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [key] NVARCHAR(40) NOT NULL,
    [glCode] NVARCHAR(30) NOT NULL,
    [glName] NVARCHAR(150) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompanyPayableGl_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CompanyPayableGl_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CompanyPayableGl_companyId_key_key] UNIQUE NONCLUSTERED ([companyId] ASC,[key] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Competency] (
    [id] INT NOT NULL CONSTRAINT [df_Competency_id] DEFAULT NEXT VALUE FOR [dbo].[seq_Competency],
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20),
    [name] NVARCHAR(100) NOT NULL,
    [category] NVARCHAR(50) NOT NULL,
    [type] NVARCHAR(50),
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Competency_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Competency_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CompetencyRequirement] (
    [id] INT NOT NULL CONSTRAINT [df_CompetencyRequirement_id] DEFAULT NEXT VALUE FOR [dbo].[seq_CompetencyRequirement],
    [companyId] INT NOT NULL,
    [competencyId] INT NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [gradeId] INT,
    [requiredLevelId] INT NOT NULL,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompetencyRequirement_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [jobRole] NVARCHAR(100),
    CONSTRAINT [CompetencyRequirement_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CompOffBalance] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [balance] DECIMAL(8,2) NOT NULL CONSTRAINT [CompOffBalance_balance_df] DEFAULT 0,
    [earned] DECIMAL(8,2) NOT NULL CONSTRAINT [CompOffBalance_earned_df] DEFAULT 0,
    [used] DECIMAL(8,2) NOT NULL CONSTRAINT [CompOffBalance_used_df] DEFAULT 0,
    [expired] DECIMAL(8,2) NOT NULL CONSTRAINT [CompOffBalance_expired_df] DEFAULT 0,
    [encashed] DECIMAL(8,2) NOT NULL CONSTRAINT [CompOffBalance_encashed_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_CompOffBalance_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CompOffBalance_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CompOffBalance_employeeId_key] UNIQUE NONCLUSTERED ([employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CompOffPolicy] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [minQualifyingHours] FLOAT(53) NOT NULL CONSTRAINT [CompOffPolicy_minQualifyingHours_df] DEFAULT 4,
    [qualifyingDayTypes] NVARCHAR(100) NOT NULL CONSTRAINT [CompOffPolicy_qualifyingDayTypes_df] DEFAULT 'WEEKLY_OFF,HOLIDAY',
    [requiresApproval] BIT NOT NULL CONSTRAINT [CompOffPolicy_requiresApproval_df] DEFAULT 1,
    [expiryMonths] INT NOT NULL CONSTRAINT [CompOffPolicy_expiryMonths_df] DEFAULT 3,
    [allowEncashment] BIT NOT NULL CONSTRAINT [CompOffPolicy_allowEncashment_df] DEFAULT 0,
    [encashmentRatePerDay] DECIMAL(18,2),
    [autoCreditOnApproval] BIT NOT NULL CONSTRAINT [CompOffPolicy_autoCreditOnApproval_df] DEFAULT 1,
    [isActive] BIT NOT NULL CONSTRAINT [CompOffPolicy_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_CompOffPolicy_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CompOffPolicy_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CompOffPolicy_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CompOffRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [workedDate] DATE NOT NULL,
    [requestedDate] DATE NOT NULL,
    [reason] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [CompOffRequest_status_df] DEFAULT 'pending',
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [rejectedByUserId] INT,
    [rejectedAt] DATETIME2,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompOffRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [approvalStage] INT,
    CONSTRAINT [CompOffRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CompOffTransaction] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [type] NVARCHAR(20) NOT NULL,
    [days] DECIMAL(8,2) NOT NULL,
    [balanceAfter] DECIMAL(8,2) NOT NULL,
    [reason] NVARCHAR(500),
    [sourceType] NVARCHAR(20),
    [sourceId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_CompOffTransaction_createdAt] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CompOffTransaction_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ConfigSnapshot] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [snapshotTypeCode] NVARCHAR(30) NOT NULL,
    [sourceEntityType] NVARCHAR(40) NOT NULL,
    [sourceEntityId] INT NOT NULL,
    [triggerRequestId] INT,
    [contentJson] NVARCHAR(max) NOT NULL,
    [sha256Hash] CHAR(64) NOT NULL,
    [takenAt] DATETIME2 NOT NULL CONSTRAINT [ConfigSnapshot_takenAt_df] DEFAULT CURRENT_TIMESTAMP,
    [takenByUserId] INT,
    [supersededById] INT,
    [supersededAt] DATETIME2,
    [supersededReason] NVARCHAR(500),
    [note] NVARCHAR(500),
    CONSTRAINT [ConfigSnapshot_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CostCentre] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [departmentId] INT,
    [ownerEmpId] INT,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [CostCentre_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CostCentre_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [glCode] NVARCHAR(30),
    [glName] NVARCHAR(150),
    CONSTRAINT [CostCentre_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [CostCentre_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[CrossCompanyAccessLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [targetCompanyId] INT NOT NULL,
    [userId] INT,
    [path] NVARCHAR(300) NOT NULL,
    [method] NVARCHAR(10) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CrossCompanyAccessLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CrossCompanyAccessLog_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DailyAttendance] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [shiftMasterId] INT,
    [status] NVARCHAR(20) NOT NULL,
    [inTime] DATETIME2,
    [outTime] DATETIME2,
    [workingMinutes] INT NOT NULL CONSTRAINT [DailyAttendance_workingMinutes_df] DEFAULT 0,
    [lateMinutes] INT NOT NULL CONSTRAINT [DailyAttendance_lateMinutes_df] DEFAULT 0,
    [earlyOutMinutes] INT NOT NULL CONSTRAINT [DailyAttendance_earlyOutMinutes_df] DEFAULT 0,
    [otMinutesCalculated] INT NOT NULL CONSTRAINT [DailyAttendance_otMinutesCalculated_df] DEFAULT 0,
    [otMinutesApproved] INT,
    [otApprovalStatus] NVARCHAR(20),
    [source] NVARCHAR(20) NOT NULL CONSTRAINT [DailyAttendance_source_df] DEFAULT 'manual',
    [remarks] NVARCHAR(500),
    [createdByUserId] INT,
    [updatedByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DailyAttendance_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [otSettlementType] NVARCHAR(20),
    [otManagerActionByUserId] INT,
    [otManagerActionAt] DATETIME2,
    [otHrActionByUserId] INT,
    [otHrActionAt] DATETIME2,
    [otRejectionReason] NVARCHAR(500),
    [isHolidayWorked] BIT NOT NULL CONSTRAINT [DailyAttendance_isHolidayWorked_df] DEFAULT 0,
    [isWeeklyOffWorked] BIT NOT NULL CONSTRAINT [DailyAttendance_isWeeklyOffWorked_df] DEFAULT 0,
    [lomApprovalStatus] NVARCHAR(20),
    [lomApprovedMinutes] INT,
    [lomActionByUserId] INT,
    [lomActionAt] DATETIME2,
    [lomRejectionReason] NVARCHAR(500),
    [verifiedAt] DATETIME2,
    [verifiedByUserId] INT,
    [inLatitude] FLOAT(53),
    [inLongitude] FLOAT(53),
    [outLatitude] FLOAT(53),
    [outLongitude] FLOAT(53),
    [inSource] NVARCHAR(20),
    [outSource] NVARCHAR(20),
    [inSourceRef] NVARCHAR(50),
    [outSourceRef] NVARCHAR(50),
    [leaveApplicationId] INT,
    [leaveDayKind] NVARCHAR(20),
    [leaveConflictInTime] DATETIME2,
    [leaveConflictOutTime] DATETIME2,
    [leaveConflictSource] NVARCHAR(20),
    [leaveConflictDecision] NVARCHAR(20),
    [leaveConflictDecidedAt] DATETIME2,
    [leaveConflictDecidedByUserId] INT,
    [permissionOverrideMinutes] INT,
    [metricsManual] BIT NOT NULL CONSTRAINT [DF_DailyAttendance_metricsManual] DEFAULT 0,
    [otApprovalStage] INT,
    [lomApprovalStage] INT,
    [leaveConflictStage] INT,
    CONSTRAINT [DailyAttendance_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DailyAttendance_employeeId_date_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[date] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DailyAttendanceHistory] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [status] NVARCHAR(20) NOT NULL,
    [inTime] DATETIME2,
    [outTime] DATETIME2,
    [workingMinutes] INT NOT NULL CONSTRAINT [DailyAttendanceHistory_workingMinutes_df] DEFAULT 0,
    [lateMinutes] INT NOT NULL CONSTRAINT [DailyAttendanceHistory_lateMinutes_df] DEFAULT 0,
    [earlyOutMinutes] INT NOT NULL CONSTRAINT [DailyAttendanceHistory_earlyOutMinutes_df] DEFAULT 0,
    [otMinutesCalculated] INT NOT NULL CONSTRAINT [DailyAttendanceHistory_otMinutesCalculated_df] DEFAULT 0,
    [otMinutesApproved] INT,
    [otApprovalStatus] NVARCHAR(20),
    [source] NVARCHAR(20) NOT NULL,
    [remarks] NVARCHAR(500),
    [changedByUserId] INT,
    [changedBySource] NVARCHAR(20) NOT NULL,
    [changedAt] DATETIME2 NOT NULL CONSTRAINT [DailyAttendanceHistory_changedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [isWeeklyOffWorked] BIT NOT NULL CONSTRAINT [DailyAttendanceHistory_isWeeklyOffWorked_df] DEFAULT 0,
    [isHolidayWorked] BIT NOT NULL CONSTRAINT [DailyAttendanceHistory_isHolidayWorked_df] DEFAULT 0,
    [inLatitude] FLOAT(53),
    [inLongitude] FLOAT(53),
    [outLatitude] FLOAT(53),
    [outLongitude] FLOAT(53),
    [inSource] NVARCHAR(20),
    [outSource] NVARCHAR(20),
    [inSourceRef] NVARCHAR(50),
    [outSourceRef] NVARCHAR(50),
    [leaveApplicationId] INT,
    CONSTRAINT [DailyAttendanceHistory_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DeductionRate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [deductionType] NVARCHAR(10) NOT NULL,
    [rateValue] DECIMAL(10,2) NOT NULL,
    [isLop] BIT NOT NULL CONSTRAINT [DeductionRate_isLop_df] DEFAULT 0,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [DeductionRate_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DeductionRate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DeductionRate_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Department] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Department_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Department_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [sanctionedHeadcount] INT,
    CONSTRAINT [Department_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Department_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DepartmentBudget] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [departmentId] INT NOT NULL,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [amount] DECIMAL(14,2) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DepartmentBudget_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DepartmentBudget_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DepartmentBudget_companyId_departmentId_year_month_key] UNIQUE NONCLUSTERED ([companyId] ASC,[departmentId] ASC,[year] ASC,[month] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DepartmentWeeklyOff] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [departmentId] INT NOT NULL,
    [weekOffDay] INT NOT NULL,
    [isFrozen] BIT NOT NULL CONSTRAINT [DepartmentWeeklyOff_isFrozen_df] DEFAULT 0,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DepartmentWeeklyOff_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DepartmentWeeklyOff_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DepartmentWeeklyOff_companyId_departmentId_weekOffDay_key] UNIQUE NONCLUSTERED ([companyId] ASC,[departmentId] ASC,[weekOffDay] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Designation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Designation_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Designation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [jobDescription] NVARCHAR(max),
    [budget] DECIMAL(18,2),
    [experienceYears] DECIMAL(4,1),
    [qualification] NVARCHAR(200),
    [sanctionedHeadcount] INT,
    [reportsToId] INT,
    CONSTRAINT [Designation_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Designation_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DesignationLevel] (
    [id] INT NOT NULL IDENTITY(1,1),
    [levelCode] NVARCHAR(20) NOT NULL,
    [levelName] NVARCHAR(50) NOT NULL,
    [description] NVARCHAR(500),
    [defaultApproverId] INT,
    [isActive] BIT NOT NULL CONSTRAINT [DesignationLevel_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DesignationLevel_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DesignationLevel_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DesignationLevel_levelCode_key] UNIQUE NONCLUSTERED ([levelCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DesignationLevelMapping] (
    [id] INT NOT NULL IDENTITY(1,1),
    [designationLevelId] INT NOT NULL,
    [designationId] INT NOT NULL,
    CONSTRAINT [DesignationLevelMapping_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DesignationLevelMapping_designationLevelId_designationId_key] UNIQUE NONCLUSTERED ([designationLevelId] ASC,[designationId] ASC)
);

-- CreateTable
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
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [DocumentTemplateFile_isActive_df] DEFAULT 1,
    [description] NVARCHAR(500),
    [uploadedByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DocumentTemplateFile_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [layoutJson] NVARCHAR(max),
    [fieldsJson] NVARCHAR(max),
    CONSTRAINT [DocumentTemplateFile_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DocumentTemplateFile_companyId_docType_versionNo_key] UNIQUE NONCLUSTERED ([companyId] ASC,[docType] ASC,[versionNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DocumentType] (
    [id] INT NOT NULL IDENTITY(1,1),
    [documentCode] NVARCHAR(20) NOT NULL,
    [documentName] NVARCHAR(100) NOT NULL,
    [category] NVARCHAR(40) NOT NULL,
    [description] NVARCHAR(500),
    [mandatory] BIT NOT NULL CONSTRAINT [DocumentType_mandatory_df] DEFAULT 0,
    [departmentId] INT,
    [designationId] INT,
    [employmentType] NVARCHAR(30),
    [verificationRequired] BIT NOT NULL CONSTRAINT [DocumentType_verificationRequired_df] DEFAULT 1,
    [allowedFileTypes] NVARCHAR(200),
    [maxFileSizeMb] INT NOT NULL CONSTRAINT [DocumentType_maxFileSizeMb_df] DEFAULT 5,
    [multipleFiles] BIT NOT NULL CONSTRAINT [DocumentType_multipleFiles_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [DocumentType_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DocumentType_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [expiryRequired] BIT NOT NULL CONSTRAINT [DocumentType_expiryRequired_df] DEFAULT 0,
    [requiredStage] NVARCHAR(20),
    [applicableTo] NVARCHAR(20),
    CONSTRAINT [DocumentType_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DocumentType_documentCode_key] UNIQUE NONCLUSTERED ([documentCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DoubleMachineEntry] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [machine1] NVARCHAR(50),
    [machine2] NVARCHAR(50),
    [numMachines] INT NOT NULL CONSTRAINT [DoubleMachineEntry_numMachines_df] DEFAULT 1,
    [workingHours] DECIMAL(5,2) NOT NULL,
    [incentiveRate] DECIMAL(18,2) NOT NULL,
    [calculatedIncentive] DECIMAL(18,2) NOT NULL,
    [hrRemarks] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DoubleMachineEntry_status_df] DEFAULT 'PENDING',
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_DoubleMachineEntry_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DoubleMachineEntry_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DoubleMachineIncentive] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [doubleMachine] DECIMAL(18,2) NOT NULL CONSTRAINT [DoubleMachineIncentive_doubleMachine_df] DEFAULT 0,
    [attendanceBonus] DECIMAL(18,2) NOT NULL CONSTRAINT [DoubleMachineIncentive_attendanceBonus_df] DEFAULT 0,
    [shiftIncentive] DECIMAL(18,2) NOT NULL CONSTRAINT [DoubleMachineIncentive_shiftIncentive_df] DEFAULT 0,
    [otWeeklyInc] DECIMAL(18,2) NOT NULL CONSTRAINT [DoubleMachineIncentive_otWeeklyInc_df] DEFAULT 0,
    [employeeR] DECIMAL(18,2) NOT NULL CONSTRAINT [DoubleMachineIncentive_employeeR_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DoubleMachineIncentive_status_df] DEFAULT 'draft',
    [remarks] NVARCHAR(500),
    [createdByUserId] INT,
    [updatedByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DoubleMachineIncentive_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [submittedByUserId] INT,
    [submittedAt] DATETIME2,
    CONSTRAINT [DoubleMachineIncentive_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DoubleMachineIncentive_employeeId_year_month_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[year] ASC,[month] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[DropdownMaster] (
    [id] INT NOT NULL IDENTITY(1,1),
    [category] NVARCHAR(50) NOT NULL,
    [label] NVARCHAR(100) NOT NULL,
    [value] NVARCHAR(100) NOT NULL,
    [sortOrder] INT NOT NULL CONSTRAINT [DropdownMaster_sortOrder_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [DropdownMaster_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DropdownMaster_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DropdownMaster_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [DropdownMaster_category_value_key] UNIQUE NONCLUSTERED ([category] ASC,[value] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmailTemplate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [templateCode] NVARCHAR(20) NOT NULL,
    [templateName] NVARCHAR(100) NOT NULL,
    [event] NVARCHAR(40) NOT NULL,
    [subject] NVARCHAR(500) NOT NULL,
    [body] NVARCHAR(max) NOT NULL,
    [toRecipients] NVARCHAR(500),
    [ccRecipients] NVARCHAR(500),
    [bccRecipients] NVARCHAR(500),
    [attachmentUrl] NVARCHAR(500),
    [language] NVARCHAR(10) NOT NULL CONSTRAINT [EmailTemplate_language_df] DEFAULT 'en',
    [departmentId] INT,
    [designationId] INT,
    [isActive] BIT NOT NULL CONSTRAINT [EmailTemplate_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmailTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmailTemplate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmailTemplate_templateCode_key] UNIQUE NONCLUSTERED ([templateCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Employee] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeCode] NVARCHAR(20) NOT NULL,
    [firstName] NVARCHAR(100) NOT NULL,
    [middleName] NVARCHAR(100),
    [lastName] NVARCHAR(100) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [Employee_status_df] DEFAULT 'active',
    [reportingManagerId] INT,
    [isActive] BIT NOT NULL CONSTRAINT [Employee_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Employee_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [companyId] INT NOT NULL,
    [guestEmployee] BIT NOT NULL CONSTRAINT [Employee_guestEmployee_df] DEFAULT 0,
    [inductionStatus] NVARCHAR(30),
    [oldEmployeeCode] NVARCHAR(20),
    [profilePhotoPath] NVARCHAR(500),
    [signaturePath] NVARCHAR(500),
    [title] NVARCHAR(10),
    [userId] INT,
    [secondReportingManagerId] INT,
    [jdId] INT,
    [officeEmail] NVARCHAR(100),
    [lifecycleState] NVARCHAR(24),
    [personUid] NVARCHAR(40),
    [fatherName] NVARCHAR(100),
    [profilePhoto] VARBINARY(max),
    [profilePhotoMime] NVARCHAR(50),
    CONSTRAINT [Employee_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Employee_companyId_employeeCode_key] UNIQUE NONCLUSTERED ([companyId] ASC,[employeeCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeActivity] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [activityType] NVARCHAR(50) NOT NULL,
    [activityAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeActivity_activityAt_df] DEFAULT CURRENT_TIMESTAMP,
    [performedByUserId] INT,
    [module] NVARCHAR(50) NOT NULL,
    [oldValue] NVARCHAR(2000),
    [newValue] NVARCHAR(2000),
    [remarks] NVARCHAR(500),
    [source] NVARCHAR(30),
    [relatedRecordId] INT,
    CONSTRAINT [EmployeeActivity_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeAssetAllocation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [assetMasterId] INT NOT NULL,
    [allocatedDate] DATETIME2 NOT NULL CONSTRAINT [EmployeeAssetAllocation_allocatedDate_df] DEFAULT CURRENT_TIMESTAMP,
    [returnedDate] DATETIME2,
    [notes] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeAssetAllocation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [serialNumber] NVARCHAR(50),
    [model] NVARCHAR(100),
    [assetValue] DECIMAL(12,2),
    [expectedReturnDate] DATETIME2,
    CONSTRAINT [EmployeeAssetAllocation_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeAttendanceSite] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [siteId] INT NOT NULL,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeAttendanceSite_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [EmployeeAttendanceSite_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeAttendanceSite_employeeId_siteId_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[siteId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeBankDetail] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [bankName] NVARCHAR(100),
    [branchName] NVARCHAR(100),
    [accountNumber] NVARCHAR(30),
    [ifscCode] NVARCHAR(20),
    [accountType] NVARCHAR(20),
    [isPrimary] BIT NOT NULL CONSTRAINT [EmployeeBankDetail_isPrimary_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeBankDetail_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeBankDetail_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeBankDetail_employeeId_key] UNIQUE NONCLUSTERED ([employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeBenefit] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [benefitRateId] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [EmployeeBenefit_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeBenefit_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeBenefit_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeBenefit_employeeId_benefitRateId_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[benefitRateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeCodePolicy] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [prefix] NVARCHAR(5) NOT NULL CONSTRAINT [EmployeeCodePolicy_prefix_df] DEFAULT 'EMP',
    [width] INT NOT NULL CONSTRAINT [EmployeeCodePolicy_width_df] DEFAULT 3,
    [nextSequence] INT NOT NULL CONSTRAINT [EmployeeCodePolicy_nextSequence_df] DEFAULT 1,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeCodePolicy_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeCodePolicy_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeCompetency] (
    [id] INT NOT NULL CONSTRAINT [df_EmployeeCompetency_id] DEFAULT NEXT VALUE FOR [dbo].[seq_EmployeeCompetency],
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [competencyId] INT NOT NULL,
    [currentLevelId] INT NOT NULL,
    [targetLevelId] INT,
    [certificationNumber] NVARCHAR(50),
    [certifiedDate] DATETIME2,
    [expiryDate] DATETIME2,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeCompetency_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeCompetency_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeCompetency_companyId_employeeId_competencyId_key] UNIQUE NONCLUSTERED ([companyId] ASC,[employeeId] ASC,[competencyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeContactDetails] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [permanentAddressLine1] NVARCHAR(200),
    [permanentAddressLine2] NVARCHAR(200),
    [permanentCity] NVARCHAR(100),
    [permanentState] NVARCHAR(100),
    [permanentPincode] NVARCHAR(10),
    [permanentMobile] NVARCHAR(20),
    [sameAsPermanent] BIT NOT NULL CONSTRAINT [EmployeeContactDetails_sameAsPermanent_df] DEFAULT 0,
    [presentAddressLine1] NVARCHAR(200),
    [presentAddressLine2] NVARCHAR(200),
    [presentCity] NVARCHAR(100),
    [presentState] NVARCHAR(100),
    [presentPincode] NVARCHAR(10),
    [presentMobile] NVARCHAR(20),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeContactDetails_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeContactDetails_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeContactDetails_employeeId_key] UNIQUE NONCLUSTERED ([employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeCtc] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [basic] DECIMAL(18,2) NOT NULL,
    [specialAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_specialAllowance_df] DEFAULT 0,
    [hra] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_hra_df] DEFAULT 0,
    [conveyanceAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_conveyanceAllowance_df] DEFAULT 0,
    [washAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_washAllowance_df] DEFAULT 0,
    [canteen] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_canteen_df] DEFAULT 0,
    [dislocationAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_dislocationAllowance_df] DEFAULT 0,
    [otherAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_otherAllowance_df] DEFAULT 0,
    [shiftAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_shiftAllowance_df] DEFAULT 0,
    [attendanceBonus] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_attendanceBonus_df] DEFAULT 0,
    [employeePf] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_employeePf_df] DEFAULT 0,
    [employeeEsi] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_employeeEsi_df] DEFAULT 0,
    [bonus] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_bonus_df] DEFAULT 0,
    [lta] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_lta_df] DEFAULT 0,
    [medicalClaim] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_medicalClaim_df] DEFAULT 0,
    [gratuity] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_gratuity_df] DEFAULT 0,
    [employerPf] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_employerPf_df] DEFAULT 0,
    [employerEsi] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_employerEsi_df] DEFAULT 0,
    [otherBenefits] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_otherBenefits_df] DEFAULT 0,
    [nonMonetaryBenefits] DECIMAL(18,2) NOT NULL CONSTRAINT [EmployeeCtc_nonMonetaryBenefits_df] DEFAULT 0,
    [monthlyCtc] DECIMAL(18,2) NOT NULL,
    [annualCtc] DECIMAL(18,2) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeCtc_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeCtc_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeCtcComponent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeCtcId] INT NOT NULL,
    [salaryComponentId] INT NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    CONSTRAINT [EmployeeCtcComponent_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeCtcComponent_employeeCtcId_salaryComponentId_key] UNIQUE NONCLUSTERED ([employeeCtcId] ASC,[salaryComponentId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeDeductionExclusion] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [deductionCode] NVARCHAR(20) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_EmployeeDeductionExclusion_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [excluded] BIT NOT NULL CONSTRAINT [DF_EmployeeDeductionExclusion_excluded] DEFAULT 1,
    [overrideAmount] DECIMAL(18,2),
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_EmployeeDeductionExclusion_updatedAt] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PK_EmployeeDeductionExclusion] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeDeductionExclusion_employeeId_deductionCode_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[deductionCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeDependent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [relationship] NVARCHAR(50) NOT NULL,
    [dateOfBirth] DATETIME2,
    [isDependent] BIT NOT NULL CONSTRAINT [EmployeeDependent_isDependent_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeDependent_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeDependent_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeDocument] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [docType] NVARCHAR(30) NOT NULL,
    [docNumber] NVARCHAR(50),
    [fileName] NVARCHAR(200),
    [filePath] NVARCHAR(500),
    [issuedDate] DATETIME2,
    [expiryDate] DATETIME2,
    [isVerified] BIT NOT NULL CONSTRAINT [EmployeeDocument_isVerified_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeDocument_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeDocument_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeEducation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [qualification] NVARCHAR(100) NOT NULL,
    [institution] NVARCHAR(200),
    [university] NVARCHAR(200),
    [yearOfPassing] INT,
    [percentage] DECIMAL(5,2),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeEducation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeEducation_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeEmergencyContact] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [contactName] NVARCHAR(100) NOT NULL,
    [relationship] NVARCHAR(50) NOT NULL,
    [address] NVARCHAR(500),
    [homePhone] NVARCHAR(20),
    [mobile] NVARCHAR(20),
    [alternatePhone] NVARCHAR(20),
    [email] NVARCHAR(100),
    [isPrimary] BIT NOT NULL CONSTRAINT [EmployeeEmergencyContact_isPrimary_df] DEFAULT 0,
    [remarks] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeEmergencyContact_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeEmergencyContact_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeExperience] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [companyName] NVARCHAR(100) NOT NULL,
    [designation] NVARCHAR(100) NOT NULL,
    [fromDate] DATETIME2 NOT NULL,
    [toDate] DATETIME2,
    [reasonForLeaving] NVARCHAR(500),
    [lastDrawnSalary] DECIMAL(18,2),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeExperience_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeExperience_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeGoalKpi] (
    [id] INT NOT NULL IDENTITY(1,1),
    [goalKraId] INT NOT NULL,
    [kpiId] INT NOT NULL,
    [description] NVARCHAR(1000) NOT NULL,
    [measurementType] NVARCHAR(30) NOT NULL,
    [unit] NVARCHAR(30) NOT NULL,
    [target] DECIMAL(18,4) NOT NULL,
    [minThreshold] DECIMAL(18,4),
    [maxTarget] DECIMAL(18,4),
    [weightage] DECIMAL(5,2) NOT NULL,
    [startDate] DATE NOT NULL,
    [endDate] DATE NOT NULL,
    [frequency] NVARCHAR(20) NOT NULL,
    [evidenceRequired] BIT NOT NULL CONSTRAINT [DF_EmployeeGoalKpi_evidenceRequired] DEFAULT 0,
    [employeeComments] NVARCHAR(1000),
    [managerComments] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_EmployeeGoalKpi_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [achievementPct] DECIMAL(7,2),
    [actualValue] DECIMAL(18,4),
    [managerRating] DECIMAL(5,2),
    [reviewerComments] NVARCHAR(1000),
    [reviewerRating] DECIMAL(5,2),
    [selfRating] DECIMAL(5,2),
    [weightedScore] DECIMAL(7,2),
    CONSTRAINT [EmployeeGoalKpi_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeGoalKpi_goalKraId_kpiId_key] UNIQUE NONCLUSTERED ([goalKraId] ASC,[kpiId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeGoalKra] (
    [id] INT NOT NULL IDENTITY(1,1),
    [goalSetId] INT NOT NULL,
    [kraId] INT NOT NULL,
    [weightage] DECIMAL(5,2) NOT NULL,
    [kraCode] NVARCHAR(30),
    [kraName] NVARCHAR(150),
    [kraCategory] NVARCHAR(50),
    CONSTRAINT [EmployeeGoalKra_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeGoalKra_goalSetId_kraId_key] UNIQUE NONCLUSTERED ([goalSetId] ASC,[kraId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeGoalSet] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [cycleId] INT NOT NULL,
    [templateId] INT,
    [status] NVARCHAR(30) NOT NULL CONSTRAINT [DF_EmployeeGoalSet_status] DEFAULT 'DRAFT',
    [assignedByUserId] INT,
    [submittedAt] DATETIME2,
    [acceptedAt] DATETIME2,
    [returnedAt] DATETIME2,
    [employeeRemark] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_EmployeeGoalSet_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [chainType] NVARCHAR(30),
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
    [selfAssessmentSubmittedAt] DATETIME2,
    CONSTRAINT [EmployeeGoalSet_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeGoalSet_companyId_employeeId_cycleId_key] UNIQUE NONCLUSTERED ([companyId] ASC,[employeeId] ASC,[cycleId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeIdConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [prefix] NVARCHAR(10) NOT NULL CONSTRAINT [EmployeeIdConfig_prefix_df] DEFAULT 'KUN',
    [includeYear] BIT NOT NULL CONSTRAINT [EmployeeIdConfig_includeYear_df] DEFAULT 1,
    [includeDepartment] BIT NOT NULL CONSTRAINT [EmployeeIdConfig_includeDepartment_df] DEFAULT 0,
    [sequenceLength] INT NOT NULL CONSTRAINT [EmployeeIdConfig_sequenceLength_df] DEFAULT 4,
    [separator] NVARCHAR(5) NOT NULL CONSTRAINT [EmployeeIdConfig_separator_df] DEFAULT '-',
    [startNumber] INT NOT NULL CONSTRAINT [EmployeeIdConfig_startNumber_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeIdConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeIdConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeIdSequence] (
    [counterKey] NVARCHAR(1000) NOT NULL CONSTRAINT [EmployeeIdSequence_counterKey_df] DEFAULT 'default',
    [lastNumber] INT NOT NULL,
    CONSTRAINT [EmployeeIdSequence_pkey] PRIMARY KEY CLUSTERED ([counterKey] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeKraCycle] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [financialYear] NVARCHAR(9) NOT NULL,
    [periodLabel] NVARCHAR(20) NOT NULL CONSTRAINT [EmployeeKraCycle_periodLabel_df] DEFAULT 'ANNUAL',
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [EmployeeKraCycle_status_df] DEFAULT 'DRAFT',
    [overallScore] DECIMAL(6,2),
    [managerRemark] NVARCHAR(1000),
    [submittedAt] DATETIME2,
    [lockedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKraCycle_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKraCycle_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [EmployeeKraCycle_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeKraCycle_companyId_employeeId_financialYear_periodLabel_key] UNIQUE NONCLUSTERED ([companyId] ASC,[employeeId] ASC,[financialYear] ASC,[periodLabel] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeKraLine] (
    [id] INT NOT NULL IDENTITY(1,1),
    [cycleId] INT NOT NULL,
    [kpiTemplateId] INT,
    [goalId] INT,
    [name] NVARCHAR(200) NOT NULL,
    [weightage] DECIMAL(5,2) NOT NULL,
    [targetValue] NVARCHAR(100),
    [actualValue] NVARCHAR(100),
    [score] DECIMAL(6,2),
    [maxScore] DECIMAL(6,2) NOT NULL CONSTRAINT [EmployeeKraLine_maxScore_df] DEFAULT 100,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKraLine_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKraLine_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [EmployeeKraLine_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeKyc] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [pfNumber] NVARCHAR(30),
    [uanNumber] NVARCHAR(20),
    [esiNumber] NVARCHAR(20),
    [panNumberEnc] NVARCHAR(255),
    [aadhaarNumberEnc] NVARCHAR(255),
    [drivingLicenceNumber] NVARCHAR(30),
    [drivingLicenceExpiry] DATETIME2,
    [electionCardNumber] NVARCHAR(30),
    [rationCardNumber] NVARCHAR(30),
    [verificationStatus] NVARCHAR(20),
    [verifiedByUserId] INT,
    [verifiedDate] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeKyc_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeKyc_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeKyc_employeeId_key] UNIQUE NONCLUSTERED ([employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeePassport] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [passportNumber] NVARCHAR(30),
    [placeOfIssue] NVARCHAR(100),
    [countryOfIssue] NVARCHAR(50),
    [issueDate] DATETIME2,
    [expiryDate] DATETIME2,
    [filePath] NVARCHAR(500),
    [verificationStatus] NVARCHAR(20),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeePassport_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeePassport_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeePassport_employeeId_key] UNIQUE NONCLUSTERED ([employeeId] ASC)
);

-- CreateTable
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
    CONSTRAINT [EmployeeProjectAllocation_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeProjectAllocation_employeeId_projectId_year_month_category_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[projectId] ASC,[year] ASC,[month] ASC,[category] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeReportingHistory] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [primaryManagerId] INT,
    [secondaryManagerId] INT,
    [effectiveFrom] DATE NOT NULL,
    [effectiveTo] DATE,
    [changeReason] NVARCHAR(30),
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeReportingHistory_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [EmployeeReportingHistory_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeSalaryComponent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [salaryRevisionId] INT NOT NULL,
    [salaryComponentId] INT NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    CONSTRAINT [EmployeeSalaryComponent_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeSalaryComponent_salaryRevisionId_salaryComponentId_key] UNIQUE NONCLUSTERED ([salaryRevisionId] ASC,[salaryComponentId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeSalaryRevision] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [financialYear] NVARCHAR(10),
    [grossSalary] DECIMAL(18,2) NOT NULL,
    [netSalary] DECIMAL(18,2),
    [lastUpdatedByUserId] INT,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeSalaryRevision_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeSalaryRevision_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeSkill] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [skillCategory] NVARCHAR(100),
    [skillName] NVARCHAR(100) NOT NULL,
    [proficiencyLevel] NVARCHAR(30),
    [levelPercentage] DECIMAL(5,2),
    [certified] BIT NOT NULL CONSTRAINT [EmployeeSkill_certified_df] DEFAULT 0,
    [certificateNumber] NVARCHAR(50),
    [certifiedDate] DATETIME2,
    [expiryDate] DATETIME2,
    [evaluatedBy] NVARCHAR(100),
    [remarks] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeSkill_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeSkill_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeSkillLevel] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [skillId] INT NOT NULL,
    [currentLevelId] INT NOT NULL,
    [targetLevelId] INT,
    [isActive] BIT NOT NULL CONSTRAINT [EmployeeSkillLevel_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeSkillLevel_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeSkillLevel_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeSkillLevel_companyId_employeeId_skillId_key] UNIQUE NONCLUSTERED ([companyId] ASC,[employeeId] ASC,[skillId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeStateTransition] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [fromState] NVARCHAR(24),
    [toState] NVARCHAR(24) NOT NULL,
    [trigger] NVARCHAR(40) NOT NULL,
    [effectiveDate] DATE NOT NULL,
    [reason] NVARCHAR(500),
    [referenceNo] NVARCHAR(60),
    [performedByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeStateTransition_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [EmployeeStateTransition_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EmployeeType] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [EmployeeType_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmployeeType_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmployeeType_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EmployeeType_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EsiApplication] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [applicable] BIT NOT NULL CONSTRAINT [EsiApplication_applicable_df] DEFAULT 1,
    [ipNumber] NVARCHAR(40),
    [mobile] NVARCHAR(20),
    [dateOfJoining] DATETIME2,
    [photoUrl] NVARCHAR(500),
    [aadhaarMobile] NVARCHAR(20),
    [aadhaar] NVARCHAR(20),
    [dateOfBirth] DATETIME2,
    [presentAddress] NVARCHAR(max),
    [nomineeDetails] NVARCHAR(max),
    [bankIfsc] NVARCHAR(20),
    [bankAccount] NVARCHAR(30),
    [reasonIfNotApplicable] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [EsiApplication_status_df] DEFAULT 'Pending',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EsiApplication_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EsiApplication_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [EsiApplication_candidateId_key] UNIQUE NONCLUSTERED ([candidateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EsiRate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [employeeContributionRate] DECIMAL(5,2) NOT NULL,
    [employerContributionRate] DECIMAL(5,2) NOT NULL,
    [wageCeilingMonthly] DECIMAL(18,2) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [EsiRate_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EsiRate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EsiRate_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[EsiRateComponent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [esiRateId] INT NOT NULL,
    [salaryComponentId] INT NOT NULL,
    [calculationType] NVARCHAR(10) NOT NULL,
    [value] DECIMAL(10,4) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EsiRateComponent_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [EsiRateComponent_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ExitClearanceCheck] (
    [id] INT NOT NULL IDENTITY(1,1),
    [exitInterviewId] INT NOT NULL,
    [checkCode] NVARCHAR(20) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_ExitClearanceCheck_status] DEFAULT 'PENDING',
    [remark] NVARCHAR(500),
    [clearedByUserId] INT,
    [clearedAt] DATETIME2,
    CONSTRAINT [ExitClearanceCheck_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ExitClearanceCheck_exitInterviewId_checkCode_key] UNIQUE NONCLUSTERED ([exitInterviewId] ASC,[checkCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ExitInterview] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [exitDate] DATETIME2 NOT NULL,
    [exitReason] NVARCHAR(500),
    [exitType] NVARCHAR(20) NOT NULL,
    [interviewNotes] NVARCHAR(2000),
    [interviewDate] DATETIME2,
    [interviewedBy] NVARCHAR(100),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ExitInterview_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [resignationDate] DATE,
    [noticePeriodDays] INT,
    [noticeServedDays] INT,
    [noticeWaivedDays] INT NOT NULL CONSTRAINT [DF_ExitInterview_noticeWaivedDays] DEFAULT 0,
    [clearanceStatus] NVARCHAR(20) NOT NULL CONSTRAINT [DF_ExitInterview_clearanceStatus] DEFAULT 'PENDING',
    [approvedLastWorkingDay] DATE,
    [rehireEligible] BIT NOT NULL CONSTRAINT [DF_ExitInterview_rehireEligible] DEFAULT 1,
    CONSTRAINT [ExitInterview_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ExitInterview_employeeId_key] UNIQUE NONCLUSTERED ([employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ExpenseReimbursement] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_ExpenseReimbursement_status] DEFAULT 'DRAFT',
    [submissionDate] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursement_submissionDate] DEFAULT getutcdate(),
    [purpose] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(max),
    [totalAmount] DECIMAL(18,2) NOT NULL,
    [approvedAmount] DECIMAL(18,2),
    [approvedBy] INT,
    [approvalDate] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [paymentDate] DATETIME2,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursement_createdAt] DEFAULT getutcdate(),
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursement_updatedAt] DEFAULT getutcdate(),
    [deletedAt] DATETIME2,
    CONSTRAINT [PK_ExpenseReimbursement] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ExpenseReimbursementItem] (
    [id] INT NOT NULL IDENTITY(1,1),
    [expenseReimbursementId] INT NOT NULL,
    [category] NVARCHAR(30) NOT NULL,
    [description] NVARCHAR(500) NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [receiptDate] DATE NOT NULL,
    [receiptAttachmentPath] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursementItem_createdAt] DEFAULT getutcdate(),
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF_ExpenseReimbursementItem_updatedAt] DEFAULT getutcdate(),
    CONSTRAINT [PK_ExpenseReimbursementItem] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ExternalTraining] (
    [id] INT NOT NULL CONSTRAINT [ExternalTraining_id_df] DEFAULT NEXT VALUE FOR [dbo].[ExternalTraining_seq],
    [companyId] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [providerName] NVARCHAR(200) NOT NULL,
    [providerContact] NVARCHAR(200),
    [trainingProgramId] INT,
    [employeeIds] NVARCHAR(max),
    [startDate] DATE,
    [endDate] DATE,
    [poNumber] NVARCHAR(50),
    [poAmount] DECIMAL(18,2),
    [invoiceNumber] NVARCHAR(50),
    [invoiceAmount] DECIMAL(18,2),
    [invoiceDate] DATE,
    [paymentStatus] NVARCHAR(20) NOT NULL CONSTRAINT [ExternalTraining_paymentStatus_df] DEFAULT 'UNPAID',
    [paidAmount] DECIMAL(18,2),
    [paidDate] DATE,
    [certificateIssued] BIT NOT NULL CONSTRAINT [ExternalTraining_certificateIssued_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [ExternalTraining_status_df] DEFAULT 'PLANNED',
    [remarks] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [ExternalTraining_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ExternalTraining_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [currentStageOrder] INT NOT NULL CONSTRAINT [ExternalTraining_currentStageOrder_df] DEFAULT 0,
    [rejectionReason] NVARCHAR(500),
    [providerId] INT,
    [trainerName] NVARCHAR(100),
    CONSTRAINT [ExternalTraining_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ExternalTrainingParticipant] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [externalTrainingId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [ExternalTrainingParticipant_status_df] DEFAULT 'NOMINATED',
    [certificateId] INT,
    [feedbackRating] INT,
    [feedbackComments] NVARCHAR(1000),
    [effectivenessRating] NVARCHAR(20),
    [isActive] BIT NOT NULL CONSTRAINT [ExternalTrainingParticipant_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ExternalTrainingParticipant_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ExternalTrainingParticipant_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ExternalTrainingParticipant_companyId_externalTrainingId_employeeId_key] UNIQUE NONCLUSTERED ([companyId] ASC,[externalTrainingId] ASC,[employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[FnFSettlement] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [exitInterviewId] INT NOT NULL,
    [lastWorkingDay] DATE NOT NULL,
    [settlementDate] DATETIME2,
    [unpaidSalary] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_unpaidSalary_df] DEFAULT 0,
    [leaveEncashment] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_leaveEncashment_df] DEFAULT 0,
    [leaveEncashmentDays] INT NOT NULL CONSTRAINT [FnFSettlement_leaveEncashmentDays_df] DEFAULT 0,
    [gratuity] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_gratuity_df] DEFAULT 0,
    [bonusProportion] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_bonusProportion_df] DEFAULT 0,
    [noticePay] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_noticePay_df] DEFAULT 0,
    [loanRecovery] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_loanRecovery_df] DEFAULT 0,
    [assetRecovery] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_assetRecovery_df] DEFAULT 0,
    [otherPayments] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_otherPayments_df] DEFAULT 0,
    [otherDeductions] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_otherDeductions_df] DEFAULT 0,
    [totalPayable] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_totalPayable_df] DEFAULT 0,
    [totalRecovery] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_totalRecovery_df] DEFAULT 0,
    [netPayable] DECIMAL(18,2) NOT NULL CONSTRAINT [FnFSettlement_netPayable_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [FnFSettlement_status_df] DEFAULT 'pending',
    [calculatedByUserId] INT,
    [calculatedAt] DATETIME2,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [remarks] NVARCHAR(500),
    [paymentDate] DATETIME2,
    [paymentReference] NVARCHAR(100),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_FnFSettlement_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [arrearsAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_FnFSettlement_arrearsAmount] DEFAULT 0,
    [incentiveAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_FnFSettlement_incentiveAmount] DEFAULT 0,
    [tdsDeduction] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_FnFSettlement_tdsDeduction] DEFAULT 0,
    [pfDeduction] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_FnFSettlement_pfDeduction] DEFAULT 0,
    [esiDeduction] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_FnFSettlement_esiDeduction] DEFAULT 0,
    [payableDays] DECIMAL(8,2) NOT NULL CONSTRAINT [DF_FnFSettlement_payableDays] DEFAULT 0,
    [salaryDivisor] INT NOT NULL CONSTRAINT [DF_FnFSettlement_salaryDivisor] DEFAULT 30,
    [noticeServedDays] INT NOT NULL CONSTRAINT [DF_FnFSettlement_noticeServedDays] DEFAULT 0,
    [noticeWaivedDays] INT NOT NULL CONSTRAINT [DF_FnFSettlement_noticeWaivedDays] DEFAULT 0,
    [noticeShortfallDays] INT NOT NULL CONSTRAINT [DF_FnFSettlement_noticeShortfallDays] DEFAULT 0,
    [snapshotJson] NVARCHAR(max),
    [overrideRemark] NVARCHAR(500),
    [submittedByUserId] INT,
    [submittedAt] DATETIME2,
    [completedAt] DATETIME2,
    [freezeSnapshotId] INT,
    [journalJson] NVARCHAR(max),
    [clearanceOverrideRemark] NVARCHAR(500),
    [holdReason] NVARCHAR(500),
    [financeVerifiedByUserId] INT,
    [financeVerifiedAt] DATETIME2,
    [ptDeduction] DECIMAL(18,2) NOT NULL CONSTRAINT [DF_FnFSettlement_ptDeduction] DEFAULT 0,
    [managerApprovedByUserId] INT,
    [managerApprovedAt] DATETIME2,
    [paidByUserId] INT,
    CONSTRAINT [FnFSettlement_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [FnFSettlement_exitInterviewId_key] UNIQUE NONCLUSTERED ([exitInterviewId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[FnFSettlementLine] (
    [id] INT NOT NULL IDENTITY(1,1),
    [settlementId] INT NOT NULL,
    [kind] NVARCHAR(20) NOT NULL,
    [code] NVARCHAR(40) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [source] NVARCHAR(20) NOT NULL CONSTRAINT [DF_FnFSettlementLine_source] DEFAULT 'SYSTEM',
    [amount] DECIMAL(18,2) NOT NULL,
    [editable] BIT NOT NULL CONSTRAINT [DF_FnFSettlementLine_editable] DEFAULT 0,
    [remark] NVARCHAR(500),
    [sortOrder] INT NOT NULL CONSTRAINT [DF_FnFSettlementLine_sortOrder] DEFAULT 0,
    CONSTRAINT [FnFSettlementLine_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[FullAndFinalConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [includeUnpaidSalary] BIT NOT NULL CONSTRAINT [FullAndFinalConfig_includeUnpaidSalary_df] DEFAULT 1,
    [includeLeaveEncashment] BIT NOT NULL CONSTRAINT [FullAndFinalConfig_includeLeaveEncashment_df] DEFAULT 1,
    [includeGratuity] BIT NOT NULL CONSTRAINT [FullAndFinalConfig_includeGratuity_df] DEFAULT 1,
    [includeBonusProportion] BIT NOT NULL CONSTRAINT [FullAndFinalConfig_includeBonusProportion_df] DEFAULT 0,
    [includeNoticePay] BIT NOT NULL CONSTRAINT [FullAndFinalConfig_includeNoticePay_df] DEFAULT 1,
    [noticePeriodDays] INT NOT NULL CONSTRAINT [FullAndFinalConfig_noticePeriodDays_df] DEFAULT 30,
    [includeLoanRecovery] BIT NOT NULL CONSTRAINT [FullAndFinalConfig_includeLoanRecovery_df] DEFAULT 1,
    [includeAssetRecovery] BIT NOT NULL CONSTRAINT [FullAndFinalConfig_includeAssetRecovery_df] DEFAULT 1,
    [approvalStages] NVARCHAR(100) NOT NULL CONSTRAINT [FullAndFinalConfig_approvalStages_df] DEFAULT 'HR_FINANCE',
    [isActive] BIT NOT NULL CONSTRAINT [FullAndFinalConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_FullAndFinalConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [salaryDivisor] INT NOT NULL CONSTRAINT [DF_FullAndFinalConfig_salaryDivisor] DEFAULT 30,
    [noticeRateBasis] NVARCHAR(20) NOT NULL CONSTRAINT [DF_FullAndFinalConfig_noticeRateBasis] DEFAULT 'GROSS',
    [includeTds] BIT NOT NULL CONSTRAINT [DF_FullAndFinalConfig_includeTds] DEFAULT 1,
    [includePf] BIT NOT NULL CONSTRAINT [DF_FullAndFinalConfig_includePf] DEFAULT 1,
    [includeEsi] BIT NOT NULL CONSTRAINT [DF_FullAndFinalConfig_includeEsi] DEFAULT 1,
    [salaryDivisorMode] NVARCHAR(20) NOT NULL CONSTRAINT [DF_FullAndFinalConfig_salaryDivisorMode] DEFAULT 'DAYS_30',
    [includePt] BIT NOT NULL CONSTRAINT [DF_FullAndFinalConfig_includePt] DEFAULT 1,
    [clearanceRequired] BIT NOT NULL CONSTRAINT [DF_FullAndFinalConfig_clearanceRequired] DEFAULT 1,
    [enforceSegregationOfDuties] BIT NOT NULL CONSTRAINT [DF_FnFConfig_enforceSoD] DEFAULT 1,
    CONSTRAINT [FullAndFinalConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [FullAndFinalConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GateLocation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [GateLocation_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GateLocation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [description] NVARCHAR(300),
    CONSTRAINT [GateLocation_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GateLocation_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GateNumberRegister] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [gnrNo] NVARCHAR(50) NOT NULL,
    [dcNo] NVARCHAR(100) NOT NULL,
    [dcDate] DATE,
    [movementType] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(30) NOT NULL CONSTRAINT [GateNumberRegister_status_df] DEFAULT 'DRAFT',
    [counterpartyType] NVARCHAR(20),
    [counterpartyName] NVARCHAR(200),
    [transporterName] NVARCHAR(200),
    [sourceLocation] NVARCHAR(200),
    [destinationLocation] NVARCHAR(200),
    [contactName] NVARCHAR(100),
    [contactMobile] NVARCHAR(15),
    [purchaseOrderRef] NVARCHAR(100),
    [workOrderRef] NVARCHAR(100),
    [authorizationRef] NVARCHAR(100),
    [vehicleNumber] NVARCHAR(20),
    [vehicleType] NVARCHAR(50),
    [driverName] NVARCHAR(100),
    [driverMobile] NVARCHAR(15),
    [driverId] NVARCHAR(50),
    [gateId] NVARCHAR(50),
    [inwardBy] INT,
    [inwardTime] DATETIME2,
    [inwardRemarks] NVARCHAR(500),
    [outwardBy] INT,
    [outwardTime] DATETIME2,
    [outwardRemarks] NVARCHAR(500),
    [authorizedBy] INT,
    [authorizedAt] DATETIME2,
    [exceptionReason] NVARCHAR(500),
    [rejectionReason] NVARCHAR(500),
    [dcDocumentUrl] NVARCHAR(500),
    [supportingDocumentUrl] NVARCHAR(500),
    [createdBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF__GateNumbe__creat__2DD1C37F] DEFAULT CURRENT_TIMESTAMP,
    [updatedBy] INT,
    [updatedAt] DATETIME2 NOT NULL,
    [deletedAt] DATETIME2,
    [remarks] NVARCHAR(500),
    CONSTRAINT [GateNumberRegister_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GateNumberRegister_gnrNo_key] UNIQUE NONCLUSTERED ([gnrNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GeneratedHrLetter] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [letterType] NVARCHAR(40) NOT NULL,
    [referenceNo] NVARCHAR(60) NOT NULL,
    [employeeId] INT,
    [applicantId] INT,
    [issuedDate] DATE NOT NULL,
    [purpose] NVARCHAR(200),
    [bodySnapshot] NVARCHAR(max) NOT NULL,
    [platformDocumentId] INT,
    [issuedByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GeneratedHrLetter_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [valuesJson] NVARCHAR(max),
    CONSTRAINT [GeneratedHrLetter_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GeneratedHrLetter_companyId_referenceNo_key] UNIQUE NONCLUSTERED ([companyId] ASC,[referenceNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GNRLineItem] (
    [id] INT NOT NULL IDENTITY(1,1),
    [gnrId] INT NOT NULL,
    [materialDescription] NVARCHAR(500) NOT NULL,
    [itemCode] NVARCHAR(100),
    [quantity] DECIMAL(18,4),
    [unit] NVARCHAR(30),
    [packageCount] INT,
    [returnable] BIT NOT NULL CONSTRAINT [GNRLineItem_returnable_df] DEFAULT 0,
    [receivedQuantity] DECIMAL(18,4),
    [remarks] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF__GNRLineIt__creat__338A9CD5] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [GNRLineItem_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GNRNotificationRule] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [movementType] NVARCHAR(50) NOT NULL,
    [notifyEmpId] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [GNRNotificationRule_active_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GNRNotificationRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [GNRNotificationRule_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GoalTemplate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(150) NOT NULL,
    [description] NVARCHAR(1000),
    [departmentId] INT,
    [designationId] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_GoalTemplate_status] DEFAULT 'ACTIVE',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_GoalTemplate_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [jobRole] NVARCHAR(100),
    [createdByUserId] INT,
    [clonedFromId] INT,
    CONSTRAINT [GoalTemplate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GoalTemplate_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GoalTemplateKpi] (
    [id] INT NOT NULL IDENTITY(1,1),
    [templateKraId] INT NOT NULL,
    [kpiId] INT NOT NULL,
    [target] DECIMAL(18,4) NOT NULL,
    [weightage] DECIMAL(5,2) NOT NULL,
    [description] NVARCHAR(1000) NOT NULL,
    [measurementType] NVARCHAR(30) NOT NULL,
    [unit] NVARCHAR(30) NOT NULL,
    [minThreshold] DECIMAL(18,4),
    [maxTarget] DECIMAL(18,4),
    [frequency] NVARCHAR(20) NOT NULL,
    CONSTRAINT [GoalTemplateKpi_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GoalTemplateKpi_templateKraId_kpiId_key] UNIQUE NONCLUSTERED ([templateKraId] ASC,[kpiId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GoalTemplateKra] (
    [id] INT NOT NULL IDENTITY(1,1),
    [templateId] INT NOT NULL,
    [kraId] INT NOT NULL,
    [weightage] DECIMAL(5,2) NOT NULL,
    [kraCode] NVARCHAR(30),
    [kraName] NVARCHAR(150),
    [kraCategory] NVARCHAR(50),
    CONSTRAINT [GoalTemplateKra_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GoalTemplateKra_templateId_kraId_key] UNIQUE NONCLUSTERED ([templateId] ASC,[kraId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Grade] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Grade_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Grade_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [designationId] INT,
    [defaultNoticeDays] INT,
    CONSTRAINT [Grade_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Grade_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GradeDesignationMapping] (
    [id] INT NOT NULL IDENTITY(1,1),
    [gradeId] INT NOT NULL,
    [designationId] INT NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GradeDesignationMapping_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [GradeDesignationMapping_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GradeDesignationMapping_gradeId_designationId_key] UNIQUE NONCLUSTERED ([gradeId] ASC,[designationId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GratuityNomination] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [employerRefNo] NVARCHAR(40),
    [employeeName] NVARCHAR(200) NOT NULL,
    [sex] NVARCHAR(10),
    [religion] NVARCHAR(50),
    [maritalStatus] NVARCHAR(20),
    [department] NVARCHAR(100),
    [postHeld] NVARCHAR(100),
    [appointmentDate] DATETIME2,
    [permanentAddress] NVARCHAR(max),
    [employeeSignatureUrl] NVARCHAR(500),
    [employerSignatureUrl] NVARCHAR(500),
    [witnesses] NVARCHAR(max),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [GratuityNomination_status_df] DEFAULT 'Pending',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GratuityNomination_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [GratuityNomination_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GratuityNomination_candidateId_key] UNIQUE NONCLUSTERED ([candidateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GratuityNominee] (
    [id] INT NOT NULL IDENTITY(1,1),
    [nominationId] INT NOT NULL,
    [nomineeName] NVARCHAR(200) NOT NULL,
    [relationship] NVARCHAR(50) NOT NULL,
    [age] INT,
    [proportion] DECIMAL(5,2),
    CONSTRAINT [GratuityNominee_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GratuityPolicy] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [policyName] NVARCHAR(100) NOT NULL,
    [multiplierNumerator] DECIMAL(5,2) NOT NULL CONSTRAINT [GratuityPolicy_multiplierNumerator_df] DEFAULT 15,
    [multiplierDenominator] DECIMAL(5,2) NOT NULL CONSTRAINT [GratuityPolicy_multiplierDenominator_df] DEFAULT 26,
    [minEligibleServiceYears] DECIMAL(5,2) NOT NULL CONSTRAINT [GratuityPolicy_minEligibleServiceYears_df] DEFAULT 5,
    [maxGratuityCeiling] DECIMAL(18,2) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [GratuityPolicy_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GratuityPolicy_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [GratuityPolicy_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GratuityRecord] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [exitInterviewId] INT NOT NULL,
    [doj] DATETIME2 NOT NULL,
    [separationDate] DATETIME2 NOT NULL,
    [qualifyingServiceYears] DECIMAL(6,2) NOT NULL,
    [eligibilityStatus] NVARCHAR(30) NOT NULL,
    [eligibilityReason] NVARCHAR(500),
    [eligibleSalary] DECIMAL(18,2),
    [multiplierNumerator] DECIMAL(5,2),
    [multiplierDenominator] DECIMAL(5,2),
    [grossGratuity] DECIMAL(18,2),
    [payableGratuity] DECIMAL(18,2),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [GratuityRecord_status_df] DEFAULT 'CALCULATED',
    [holdReason] NVARCHAR(500),
    [rejectReason] NVARCHAR(500),
    [remarks] NVARCHAR(500),
    [paymentDate] DATETIME2,
    [paymentReference] NVARCHAR(100),
    [calculatedAt] DATETIME2 NOT NULL CONSTRAINT [GratuityRecord_calculatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GratuityRecord_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [GratuityRecord_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GratuityRecord_exitInterviewId_key] UNIQUE NONCLUSTERED ([exitInterviewId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[GrossSplitRule] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [salaryComponentId] INT NOT NULL,
    [percentOfGross] DECIMAL(5,2) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [GrossSplitRule_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [GrossSplitRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [GrossSplitRule_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [GrossSplitRule_salaryComponentId_key] UNIQUE NONCLUSTERED ([salaryComponentId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[HealthInsuranceConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeContributionRate] DECIMAL(5,2) NOT NULL CONSTRAINT [HealthInsuranceConfig_employeeContributionRate_df] DEFAULT 0,
    [employerContributionRate] DECIMAL(5,2) NOT NULL CONSTRAINT [HealthInsuranceConfig_employerContributionRate_df] DEFAULT 0,
    [monthlyPremium] DECIMAL(18,2) NOT NULL CONSTRAINT [HealthInsuranceConfig_monthlyPremium_df] DEFAULT 0,
    [applyToAllEmployees] BIT NOT NULL CONSTRAINT [HealthInsuranceConfig_applyToAllEmployees_df] DEFAULT 1,
    [isActive] BIT NOT NULL CONSTRAINT [HealthInsuranceConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_HealthInsuranceConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [HealthInsuranceConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [HealthInsuranceConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[HolidayMaster] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [date] DATE NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [HolidayMaster_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [HolidayMaster_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [holidayType] NVARCHAR(20) NOT NULL CONSTRAINT [HolidayMaster_holidayType_df] DEFAULT 'OTHER',
    CONSTRAINT [HolidayMaster_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [HolidayMaster_companyId_date_key] UNIQUE NONCLUSTERED ([companyId] ASC,[date] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[IncentivePolicy] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [type] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [calculationType] NVARCHAR(20) NOT NULL CONSTRAINT [IncentivePolicy_calculationType_df] DEFAULT 'FLAT',
    [formula] NVARCHAR(500),
    [eligibility] NVARCHAR(500),
    [eligibleShiftCodes] NVARCHAR(200),
    [isActive] BIT NOT NULL CONSTRAINT [IncentivePolicy_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_IncentivePolicy_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [IncentivePolicy_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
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
    CONSTRAINT [IncomeTaxSlab_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[IndividualDevelopmentPlan] (
    [id] INT NOT NULL CONSTRAINT [IndividualDevelopmentPlan_id_df] DEFAULT NEXT VALUE FOR [dbo].[IndividualDevelopmentPlan_seq],
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [goal] NVARCHAR(500),
    [competencyId] INT,
    [skillId] INT,
    [currentLevelId] INT,
    [targetLevelId] INT,
    [trainingProgramId] INT,
    [mentorEmployeeId] INT,
    [startDate] DATE,
    [targetDate] DATE,
    [progressNotes] NVARCHAR(max),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [IndividualDevelopmentPlan_status_df] DEFAULT 'ACTIVE',
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [IndividualDevelopmentPlan_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [IndividualDevelopmentPlan_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [IndividualDevelopmentPlan_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InductionAssignment] (
    [id] INT NOT NULL CONSTRAINT [df_InductionAssignment_id] DEFAULT NEXT VALUE FOR [dbo].[seq_InductionAssignment],
    [companyId] INT NOT NULL,
    [inductionProgramId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [assignedDate] DATETIME2 NOT NULL CONSTRAINT [InductionAssignment_assignedDate_df] DEFAULT CURRENT_TIMESTAMP,
    [targetDate] DATE,
    [completedDate] DATE,
    [status] NVARCHAR(20) NOT NULL,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InductionAssignment_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [checklistJson] NVARCHAR(max),
    [employeeConfirmed] BIT NOT NULL CONSTRAINT [InductionAssignment_employeeConfirmed_df] DEFAULT 0,
    [confirmedAt] DATETIME2,
    CONSTRAINT [InductionAssignment_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InductionProgram] (
    [id] INT NOT NULL CONSTRAINT [df_InductionProgram_id] DEFAULT NEXT VALUE FOR [dbo].[seq_InductionProgram],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [durationDays] INT,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InductionProgram_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [locationId] INT,
    [topicsJson] NVARCHAR(max),
    CONSTRAINT [InductionProgram_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InsuranceForm] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [employeeName] NVARCHAR(200) NOT NULL,
    [employeeId] INT,
    [policyNo] NVARCHAR(50) NOT NULL,
    [provider] NVARCHAR(200) NOT NULL,
    [coverageType] NVARCHAR(50) NOT NULL,
    [coverageAmount] DECIMAL(18,2),
    [premiumAmount] DECIMAL(18,2),
    [nomineeName] NVARCHAR(200) NOT NULL,
    [nomineeRelationship] NVARCHAR(50),
    [nomineeAge] INT,
    [nomineeAddress] NVARCHAR(max),
    [dependentsCovered] NVARCHAR(max),
    [employeeSignatureUrl] NVARCHAR(500),
    [hrVerificationUrl] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [InsuranceForm_status_df] DEFAULT 'Pending',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InsuranceForm_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [InsuranceForm_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InsuranceForm_candidateId_key] UNIQUE NONCLUSTERED ([candidateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Internship] (
    [id] INT NOT NULL IDENTITY(1,1),
    [internId] NVARCHAR(40) NOT NULL,
    [candidateId] INT NOT NULL,
    [college] NVARCHAR(200),
    [regNo] NVARCHAR(50),
    [course] NVARCHAR(200),
    [departmentId] INT,
    [mentorId] INT,
    [trainingStart] DATETIME2 NOT NULL,
    [trainingEnd] DATETIME2 NOT NULL,
    [stipend] DECIMAL(18,2),
    [policyId] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [Internship_status_df] DEFAULT 'Applied',
    [convertedEmployeeId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Internship_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Internship_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Internship_internId_key] UNIQUE NONCLUSTERED ([internId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InternshipPolicy] (
    [id] INT NOT NULL IDENTITY(1,1),
    [policyCode] NVARCHAR(20) NOT NULL,
    [policyName] NVARCHAR(100) NOT NULL,
    [stipendApplicable] BIT NOT NULL CONSTRAINT [InternshipPolicy_stipendApplicable_df] DEFAULT 0,
    [defaultStipendAmount] DECIMAL(18,2),
    [stipendFrequency] NVARCHAR(20),
    [allowancesApplicable] BIT NOT NULL CONSTRAINT [InternshipPolicy_allowancesApplicable_df] DEFAULT 0,
    [allowanceComponents] NVARCHAR(max),
    [effectiveFrom] DATETIME2 NOT NULL CONSTRAINT [InternshipPolicy_effectiveFrom_df] DEFAULT CURRENT_TIMESTAMP,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [InternshipPolicy_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InternshipPolicy_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [InternshipPolicy_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InternshipPolicy_policyCode_key] UNIQUE NONCLUSTERED ([policyCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewCriteria] (
    [id] INT NOT NULL IDENTITY(1,1),
    [criteriaCode] NVARCHAR(20) NOT NULL,
    [criteriaName] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [category] NVARCHAR(40) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [interviewTypeId] INT NOT NULL,
    [interviewLevelId] INT,
    [scoreType] NVARCHAR(10) NOT NULL CONSTRAINT [InterviewCriteria_scoreType_df] DEFAULT '10',
    [minScore] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewCriteria_minScore_df] DEFAULT 0,
    [maxScore] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewCriteria_maxScore_df] DEFAULT 10,
    [weightage] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewCriteria_weightage_df] DEFAULT 0,
    [mandatory] BIT NOT NULL CONSTRAINT [InterviewCriteria_mandatory_df] DEFAULT 1,
    [remarksRequired] BIT NOT NULL CONSTRAINT [InterviewCriteria_remarksRequired_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [InterviewCriteria_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterviewCriteria_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [InterviewCriteria_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InterviewCriteria_criteriaCode_key] UNIQUE NONCLUSTERED ([criteriaCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewEvaluation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [scheduleId] INT NOT NULL,
    [criteriaId] INT NOT NULL,
    [score] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewEvaluation_score_df] DEFAULT 0,
    [maxScore] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewEvaluation_maxScore_df] DEFAULT 10,
    [remarks] NVARCHAR(max),
    [submittedById] INT,
    [submittedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterviewEvaluation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [InterviewEvaluation_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewEvaluationSummary] (
    [id] INT NOT NULL IDENTITY(1,1),
    [scheduleId] INT NOT NULL,
    [totalScore] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewEvaluationSummary_totalScore_df] DEFAULT 0,
    [weightedScore] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewEvaluationSummary_weightedScore_df] DEFAULT 0,
    [result] NVARCHAR(20) NOT NULL,
    [recommendation] NVARCHAR(40),
    [strengths] NVARCHAR(max),
    [weaknesses] NVARCHAR(max),
    [finalRemarks] NVARCHAR(max),
    [calculatedAt] DATETIME2 NOT NULL CONSTRAINT [InterviewEvaluationSummary_calculatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [computedResult] NVARCHAR(20),
    [overrideStatus] NVARCHAR(20),
    [overrideRemarks] NVARCHAR(max),
    [overrideRequestedByUserId] INT,
    CONSTRAINT [InterviewEvaluationSummary_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InterviewEvaluationSummary_scheduleId_key] UNIQUE NONCLUSTERED ([scheduleId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewLevel] (
    [id] INT NOT NULL IDENTITY(1,1),
    [levelCode] NVARCHAR(20) NOT NULL,
    [levelName] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [sequenceNo] INT NOT NULL,
    [interviewTypeId] INT NOT NULL,
    [mandatory] BIT NOT NULL CONSTRAINT [InterviewLevel_mandatory_df] DEFAULT 1,
    [minPassingScore] DECIMAL(5,2),
    [maxAttempts] INT,
    [autoProgressNext] BIT NOT NULL CONSTRAINT [InterviewLevel_autoProgressNext_df] DEFAULT 0,
    [allowReinterview] BIT NOT NULL CONSTRAINT [InterviewLevel_allowReinterview_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [InterviewLevel_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterviewLevel_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [InterviewLevel_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InterviewLevel_levelCode_key] UNIQUE NONCLUSTERED ([levelCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewPanel] (
    [id] INT NOT NULL IDENTITY(1,1),
    [panelCode] NVARCHAR(20) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [interviewLevelId] INT NOT NULL,
    [interviewTypeId] INT NOT NULL,
    [eligibleInterviewerId] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [InterviewPanel_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterviewPanel_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [InterviewPanel_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InterviewPanel_panelCode_key] UNIQUE NONCLUSTERED ([panelCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewProcess] (
    [id] INT NOT NULL IDENTITY(1,1),
    [processName] NVARCHAR(200) NOT NULL,
    [departmentId] INT NOT NULL,
    [designationId] INT NOT NULL,
    [employmentType] NVARCHAR(30),
    [effectiveFrom] DATETIME2 NOT NULL CONSTRAINT [InterviewProcess_effectiveFrom_df] DEFAULT CURRENT_TIMESTAMP,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [InterviewProcess_status_df] DEFAULT 'Active',
    [isActive] BIT NOT NULL CONSTRAINT [InterviewProcess_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterviewProcess_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [processCode] NVARCHAR(30),
    CONSTRAINT [InterviewProcess_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewProcessLevel] (
    [id] INT NOT NULL IDENTITY(1,1),
    [processId] INT NOT NULL,
    [interviewLevelId] INT NOT NULL,
    [interviewTypeId] INT NOT NULL,
    [sequence] INT NOT NULL,
    [mandatory] BIT NOT NULL CONSTRAINT [InterviewProcessLevel_mandatory_df] DEFAULT 1,
    [passScore] DECIMAL(5,2),
    [weightage] DECIMAL(5,2) NOT NULL CONSTRAINT [DF_InterviewProcessLevel_weightage] DEFAULT 0,
    CONSTRAINT [InterviewProcessLevel_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InterviewProcessLevel_processId_interviewLevelId_key] UNIQUE NONCLUSTERED ([processId] ASC,[interviewLevelId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewSchedule] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [interviewLevelId] INT NOT NULL,
    [interviewTypeId] INT NOT NULL,
    [interviewerId] INT NOT NULL,
    [scheduledDate] DATETIME2 NOT NULL,
    [startTime] NVARCHAR(10) NOT NULL,
    [endTime] NVARCHAR(10),
    [mode] NVARCHAR(20) NOT NULL,
    [locationOrLink] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [InterviewSchedule_status_df] DEFAULT 'Pending',
    [processSnapshot] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterviewSchedule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [unitId] INT,
    [meetingSpot] NVARCHAR(100),
    CONSTRAINT [InterviewSchedule_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewScoreConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [configCode] NVARCHAR(20) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [interviewLevelId] INT NOT NULL,
    [interviewTypeId] INT NOT NULL,
    [criteriaId] INT NOT NULL,
    [maxScore] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewScoreConfig_maxScore_df] DEFAULT 10,
    [minScore] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewScoreConfig_minScore_df] DEFAULT 0,
    [weightage] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewScoreConfig_weightage_df] DEFAULT 0,
    [passingScore] DECIMAL(5,2) NOT NULL CONSTRAINT [InterviewScoreConfig_passingScore_df] DEFAULT 70,
    [ratingScale] NVARCHAR(10) NOT NULL CONSTRAINT [InterviewScoreConfig_ratingScale_df] DEFAULT '10',
    [isActive] BIT NOT NULL CONSTRAINT [InterviewScoreConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterviewScoreConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [InterviewScoreConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InterviewScoreConfig_configCode_key] UNIQUE NONCLUSTERED ([configCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[InterviewType] (
    [id] INT NOT NULL IDENTITY(1,1),
    [typeCode] NVARCHAR(20) NOT NULL,
    [typeName] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [mode] NVARCHAR(20) NOT NULL,
    [durationMins] INT,
    [evaluationRequired] BIT NOT NULL CONSTRAINT [InterviewType_evaluationRequired_df] DEFAULT 1,
    [scoreRequired] BIT NOT NULL CONSTRAINT [InterviewType_scoreRequired_df] DEFAULT 1,
    [remarksRequired] BIT NOT NULL CONSTRAINT [InterviewType_remarksRequired_df] DEFAULT 1,
    [interviewerRequired] BIT NOT NULL CONSTRAINT [InterviewType_interviewerRequired_df] DEFAULT 1,
    [meetingLinkRequired] BIT NOT NULL CONSTRAINT [InterviewType_meetingLinkRequired_df] DEFAULT 0,
    [locationRequired] BIT NOT NULL CONSTRAINT [InterviewType_locationRequired_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [InterviewType_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [InterviewType_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [InterviewType_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [InterviewType_typeCode_key] UNIQUE NONCLUSTERED ([typeCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JobDescription] (
    [id] INT NOT NULL IDENTITY(1,1),
    [jdCode] NVARCHAR(40) NOT NULL,
    [departmentId] INT NOT NULL,
    [designationId] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [description] NVARCHAR(max) NOT NULL,
    [jdFileUrl] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [JobDescription_status_df] DEFAULT 'Draft',
    [createdByUserId] INT,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [JobDescription_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [minExperienceYears] DECIMAL(4,1),
    [maxExperienceYears] DECIMAL(4,1),
    [salaryPackage] NVARCHAR(100),
    CONSTRAINT [JobDescription_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [JobDescription_jdCode_key] UNIQUE NONCLUSTERED ([jdCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JobDescriptionSequence] (
    [departmentId] INT NOT NULL,
    [lastNumber] INT NOT NULL,
    CONSTRAINT [JobDescriptionSequence_pkey] PRIMARY KEY CLUSTERED ([departmentId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JobDescriptionTag] (
    [id] INT NOT NULL IDENTITY(1,1),
    [jobDescriptionId] INT NOT NULL,
    [tag] NVARCHAR(50) NOT NULL,
    CONSTRAINT [JobDescriptionTag_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [JobDescriptionTag_jobDescriptionId_tag_key] UNIQUE NONCLUSTERED ([jobDescriptionId] ASC,[tag] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JobDescriptionVersion] (
    [id] INT NOT NULL IDENTITY(1,1),
    [jobDescriptionId] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [description] NVARCHAR(max) NOT NULL,
    [jdFileUrl] NVARCHAR(500),
    [editedByUserId] INT,
    [editedAt] DATETIME2 NOT NULL CONSTRAINT [JobDescriptionVersion_editedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [minExperienceYears] DECIMAL(4,1),
    [maxExperienceYears] DECIMAL(4,1),
    [salaryPackage] NVARCHAR(100),
    CONSTRAINT [JobDescriptionVersion_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JobInfo] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [departmentId] INT NOT NULL,
    [subDepartmentId] INT,
    [designationId] INT NOT NULL,
    [employeeTypeId] INT NOT NULL,
    [categoryId] INT,
    [gradeId] INT,
    [levelId] INT,
    [unitId] INT,
    [shiftMasterId] INT,
    [jobTitle] NVARCHAR(100),
    [joinDate] DATETIME2 NOT NULL,
    [confirmationDate] DATETIME2,
    [probationEndDate] DATETIME2,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [JobInfo_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [additionalRole] NVARCHAR(100),
    [allowedLossOfMinutes] INT,
    [bonusApplicable] BIT NOT NULL CONSTRAINT [JobInfo_bonusApplicable_df] DEFAULT 0,
    [companyContact1] NVARCHAR(20),
    [companyContact2] NVARCHAR(20),
    [dailySheetRequired] BIT NOT NULL CONSTRAINT [JobInfo_dailySheetRequired_df] DEFAULT 0,
    [esiApplicable] BIT NOT NULL CONSTRAINT [JobInfo_esiApplicable_df] DEFAULT 0,
    [ipAddress1] NVARCHAR(50),
    [ipAddress2] NVARCHAR(50),
    [lossOfMinutesDeductionApplicable] BIT NOT NULL CONSTRAINT [JobInfo_lossOfMinutesDeductionApplicable_df] DEFAULT 0,
    [ltaEligible] BIT NOT NULL CONSTRAINT [JobInfo_ltaEligible_df] DEFAULT 0,
    [numberOfLeavesAllowed] DECIMAL(5,2),
    [officialEmail] NVARCHAR(100),
    [overtimeAllowed] BIT NOT NULL CONSTRAINT [JobInfo_overtimeAllowed_df] DEFAULT 0,
    [overtimeFactor] DECIMAL(5,2),
    [overtimeRatePerHour] DECIMAL(18,2),
    [paymentMode] NVARCHAR(20),
    [permissionHours] DECIMAL(5,2),
    [permissionRequestAllowed] BIT NOT NULL CONSTRAINT [JobInfo_permissionRequestAllowed_df] DEFAULT 0,
    [petrolAllowance] BIT NOT NULL CONSTRAINT [JobInfo_petrolAllowance_df] DEFAULT 0,
    [pfRestrictionAmount] DECIMAL(18,2),
    [productionLine] NVARCHAR(100),
    [professionalTaxApplicable] BIT NOT NULL CONSTRAINT [JobInfo_professionalTaxApplicable_df] DEFAULT 0,
    [shiftRequired] BIT NOT NULL CONSTRAINT [JobInfo_shiftRequired_df] DEFAULT 0,
    [subCategory] NVARCHAR(50),
    [teamGroup] NVARCHAR(100),
    [wageType] NVARCHAR(20),
    [probationPeriodMonths] INT,
    [shiftAssignmentType] NVARCHAR(20) CONSTRAINT [JobInfo_shiftAssignmentType_df] DEFAULT 'GENERAL',
    [shiftRotationPlanId] INT,
    [managerRecommendation] NVARCHAR(20),
    [managerRecommendationByUserId] INT,
    [managerRecommendationAt] DATETIME2,
    [managerRemarks] NVARCHAR(500),
    [locationId] INT,
    [costCentreId] INT,
    [noticePeriodDays] INT,
    [noticePeriodSource] NVARCHAR(20),
    [changeReason] NVARCHAR(30),
    [changeReference] NVARCHAR(60),
    [pfApplicable] BIT NOT NULL CONSTRAINT [DF_JobInfo_pfApplicable] DEFAULT 1,
    CONSTRAINT [JobInfo_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JobPosting] (
    [id] INT NOT NULL IDENTITY(1,1),
    [title] NVARCHAR(200) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [jdId] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [JobPosting_status_df] DEFAULT 'Open',
    [createdByUserId] INT,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [JobPosting_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [vacancies] INT NOT NULL CONSTRAINT [JobPosting_vacancies_df] DEFAULT 1,
    [employmentType] NVARCHAR(30),
    [minExperienceYears] DECIMAL(4,1),
    [maxExperienceYears] DECIMAL(4,1),
    [minSalary] DECIMAL(18,2),
    [maxSalary] DECIMAL(18,2),
    [closingDate] DATETIME2,
    [locationId] INT,
    [requisitionId] INT,
    [jobCode] NVARCHAR(30),
    CONSTRAINT [JobPosting_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JoiningApprovalMatrix] (
    [id] INT NOT NULL IDENTITY(1,1),
    [matrixCode] NVARCHAR(20) NOT NULL,
    [departmentId] INT,
    [designationLevelId] INT NOT NULL,
    [approvalLevel] INT NOT NULL,
    [approverId] INT NOT NULL,
    [approverRole] NVARCHAR(100),
    [mandatory] BIT NOT NULL CONSTRAINT [JoiningApprovalMatrix_mandatory_df] DEFAULT 1,
    [sequence] INT NOT NULL,
    [escalationDays] INT,
    [isActive] BIT NOT NULL CONSTRAINT [JoiningApprovalMatrix_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [JoiningApprovalMatrix_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [JoiningApprovalMatrix_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [JoiningApprovalMatrix_matrixCode_key] UNIQUE NONCLUSTERED ([matrixCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JoiningForm] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [applicationNo] NVARCHAR(40) NOT NULL,
    [postApplied] NVARCHAR(200) NOT NULL,
    [applicantName] NVARCHAR(200) NOT NULL,
    [fatherName] NVARCHAR(200),
    [dateOfBirth] DATETIME2,
    [age] INT,
    [gender] NVARCHAR(10),
    [nationality] NVARCHAR(50),
    [religion] NVARCHAR(50),
    [communicationAddress] NVARCHAR(max),
    [permanentAddress] NVARCHAR(max),
    [experience] NVARCHAR(max),
    [languages] NVARCHAR(500),
    [educationalQualification] NVARCHAR(max),
    [technicalQualification] NVARCHAR(500),
    [maritalStatus] NVARCHAR(20),
    [email] NVARCHAR(100),
    [bloodGroup] NVARCHAR(10),
    [mobile] NVARCHAR(20),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [JoiningForm_status_df] DEFAULT 'Pending',
    [verifiedById] INT,
    [verifiedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [JoiningForm_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [JoiningForm_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [JoiningForm_candidateId_key] UNIQUE NONCLUSTERED ([candidateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[JoiningReport] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [joiningDate] DATETIME2 NOT NULL,
    [locationId] INT,
    [grade] NVARCHAR(20),
    [bloodGroup] NVARCHAR(10),
    [designationId] INT,
    [reportedTo] NVARCHAR(200),
    [panNo] NVARCHAR(20),
    [presentAddress] NVARCHAR(max),
    [permanentAddress] NVARCHAR(max),
    [contactNumber] NVARCHAR(20) NOT NULL,
    [emergencyContact] NVARCHAR(200),
    [certificatesVerifiedBy] NVARCHAR(200),
    [candidateSignatureUrl] NVARCHAR(500),
    [reportingAuthoritySignatureUrl] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [JoiningReport_status_df] DEFAULT 'Pending',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [JoiningReport_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [JoiningReport_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [JoiningReport_candidateId_key] UNIQUE NONCLUSTERED ([candidateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Kpi] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [kraId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(150) NOT NULL,
    [description] NVARCHAR(1000) NOT NULL,
    [measurementType] NVARCHAR(30) NOT NULL,
    [unit] NVARCHAR(30) NOT NULL,
    [target] DECIMAL(18,4) NOT NULL,
    [minThreshold] DECIMAL(18,4),
    [maxTarget] DECIMAL(18,4),
    [weightage] DECIMAL(5,2) NOT NULL,
    [frequency] NVARCHAR(20) NOT NULL,
    [dataSource] NVARCHAR(150),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_Kpi_status] DEFAULT 'ACTIVE',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Kpi_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Kpi_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Kpi_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[KpiGoal] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [measurementCriteria] NVARCHAR(500) NOT NULL,
    [monitoringFrequency] NVARCHAR(20) NOT NULL CONSTRAINT [KpiGoal_monitoringFrequency_df] DEFAULT 'MONTHLY',
    [reportingFrequency] NVARCHAR(20) NOT NULL CONSTRAINT [KpiGoal_reportingFrequency_df] DEFAULT 'QUARTERLY',
    [responsibility] NVARCHAR(200),
    [condition] NVARCHAR(200),
    [targetValue] NVARCHAR(100),
    [isActive] BIT NOT NULL CONSTRAINT [KpiGoal_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [KpiGoal_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [KpiGoal_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [KpiGoal_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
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
    CONSTRAINT [KpiRevision_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[KpiTemplate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [kpiFor] NVARCHAR(20) NOT NULL CONSTRAINT [KpiTemplate_kpiFor_df] DEFAULT 'COMPANY',
    [departmentId] INT,
    [designationId] INT,
    [criteria] NVARCHAR(500) NOT NULL,
    [targetValue] NVARCHAR(100),
    [kpiType] NVARCHAR(20) NOT NULL CONSTRAINT [KpiTemplate_kpiType_df] DEFAULT 'QUANTITATIVE',
    [required] BIT NOT NULL CONSTRAINT [KpiTemplate_required_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [KpiTemplate_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [KpiTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [KpiTemplate_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [KpiTemplate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [KpiTemplate_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Kra] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(150) NOT NULL,
    [description] NVARCHAR(1000) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [jobRole] NVARCHAR(100),
    [category] NVARCHAR(50) NOT NULL,
    [defaultWeightage] DECIMAL(5,2),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_Kra_status] DEFAULT 'ACTIVE',
    [effectiveFrom] DATE NOT NULL,
    [effectiveTo] DATE,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Kra_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Kra_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Kra_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveAccrualRun] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [leaveYear] NVARCHAR(9) NOT NULL,
    [period] NVARCHAR(7) NOT NULL,
    [runType] NVARCHAR(24) NOT NULL,
    [status] NVARCHAR(12) NOT NULL CONSTRAINT [LeaveAccrualRun_status_df] DEFAULT 'RUNNING',
    [employeesProcessed] INT NOT NULL CONSTRAINT [LeaveAccrualRun_employeesProcessed_df] DEFAULT 0,
    [txnsPosted] INT NOT NULL CONSTRAINT [LeaveAccrualRun_txnsPosted_df] DEFAULT 0,
    [exceptionsJson] NVARCHAR(max),
    [startedAt] DATETIME2 NOT NULL CONSTRAINT [LeaveAccrualRun_startedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [finishedAt] DATETIME2,
    [triggeredByUserId] INT,
    [reason] NVARCHAR(500),
    CONSTRAINT [LeaveAccrualRun_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveApplication] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [leaveMasterId] INT NOT NULL,
    [fromDate] DATE NOT NULL,
    [toDate] DATE NOT NULL,
    [numberOfDays] DECIMAL(5,2) NOT NULL,
    [isHalfDay] BIT NOT NULL CONSTRAINT [LeaveApplication_isHalfDay_df] DEFAULT 0,
    [reason] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [LeaveApplication_status_df] DEFAULT 'pending_manager',
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [appliedAt] DATETIME2 NOT NULL CONSTRAINT [LeaveApplication_appliedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [LeaveApplication_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [managerRejectionReason] NVARCHAR(500),
    [addressDuringLeave] NVARCHAR(300),
    [calendarDays] DECIMAL(6,2),
    [cancelledAt] DATETIME2,
    [cancelledByUserId] INT,
    [companyId] INT,
    [contactDuringLeave] NVARCHAR(50),
    [documentId] INT,
    [nonWorkingDaysCounted] DECIMAL(6,2),
    [outcomeOnExit] NVARCHAR(20),
    [workflowRequestId] INT,
    [daysReversed] DECIMAL(5,2) NOT NULL CONSTRAINT [DF_LeaveApplication_daysReversed] DEFAULT 0,
    [reversalNote] NVARCHAR(500),
    [entryMode] NVARCHAR(12),
    [createdByUserId] INT,
    [approvalStage] INT,
    CONSTRAINT [LeaveApplication_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveBalance] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [leaveMasterId] INT NOT NULL,
    [year] INT NOT NULL,
    [openingBalance] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_openingBalance_df] DEFAULT 0,
    [accrued] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_accrued_df] DEFAULT 0,
    [availed] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_availed_df] DEFAULT 0,
    [adjusted] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_adjusted_df] DEFAULT 0,
    [closingBalance] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_closingBalance_df] DEFAULT 0,
    [carryForwardIn] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_carryForwardIn_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [LeaveBalance_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [encashed] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_encashed_df] DEFAULT 0,
    [expired] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_expired_df] DEFAULT 0,
    [held] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_held_df] DEFAULT 0,
    [lapsed] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_lapsed_df] DEFAULT 0,
    [leaveYear] NVARCHAR(9),
    [pendingApproval] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveBalance_pendingApproval_df] DEFAULT 0,
    CONSTRAINT [LeaveBalance_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LeaveBalance_employeeId_leaveMasterId_year_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[leaveMasterId] ASC,[year] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveEncashmentConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [calculationBasis] NVARCHAR(20) NOT NULL CONSTRAINT [LeaveEncashmentConfig_calculationBasis_df] DEFAULT 'GROSS',
    [denominator] INT NOT NULL CONSTRAINT [LeaveEncashmentConfig_denominator_df] DEFAULT 26,
    [minServiceMonths] INT NOT NULL CONSTRAINT [LeaveEncashmentConfig_minServiceMonths_df] DEFAULT 0,
    [maxEncashableDays] FLOAT(53) NOT NULL CONSTRAINT [LeaveEncashmentConfig_maxEncashableDays_df] DEFAULT 45,
    [includeEarnedOnly] BIT NOT NULL CONSTRAINT [LeaveEncashmentConfig_includeEarnedOnly_df] DEFAULT 1,
    [prorateByLop] BIT NOT NULL CONSTRAINT [LeaveEncashmentConfig_prorateByLop_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [LeaveEncashmentConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_LeaveEncashmentConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [LeaveEncashmentConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LeaveEncashmentConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveEncashmentRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [leaveMasterId] INT NOT NULL,
    [leaveYear] NVARCHAR(9) NOT NULL,
    [daysRequested] DECIMAL(6,2) NOT NULL,
    [daysApproved] DECIMAL(6,2),
    [estimatedAmount] DECIMAL(18,2),
    [finalAmount] DECIMAL(18,2),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [LeaveEncashmentRequest_status_df] DEFAULT 'SUBMITTED',
    [workflowRequestId] INT,
    [payrollRunId] INT,
    [requestedAt] DATETIME2 NOT NULL CONSTRAINT [LeaveEncashmentRequest_requestedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [decidedAt] DATETIME2,
    [decidedByUserId] INT,
    [paidAt] DATETIME2,
    [remark] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [LeaveEncashmentRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [LeaveEncashmentRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveMaster] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [LeaveMaster_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [LeaveMaster_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [defaultAnnualDays] DECIMAL(5,2) NOT NULL CONSTRAINT [LeaveMaster_defaultAnnualDays_df] DEFAULT 0,
    [accrualType] NVARCHAR(30) NOT NULL CONSTRAINT [LeaveMaster_accrualType_df] DEFAULT 'FIXED_ANNUAL',
    [daysWorkedPerAccrualUnit] INT,
    [carryForwardAllowed] BIT NOT NULL CONSTRAINT [LeaveMaster_carryForwardAllowed_df] DEFAULT 0,
    [carryForwardMaxDays] DECIMAL(5,2),
    [probationEligible] BIT NOT NULL CONSTRAINT [LeaveMaster_probationEligible_df] DEFAULT 1,
    [probationMaxDays] DECIMAL(5,2),
    [accrualBasis] NVARCHAR(20),
    [annualCeilingDays] DECIMAL(6,2),
    [applicableEmployeeTypes] NVARCHAR(300),
    [applicableGender] NVARCHAR(10),
    [backDatedAllowed] BIT NOT NULL CONSTRAINT [LeaveMaster_backDatedAllowed_df] DEFAULT 1,
    [backDatedLimitDays] INT,
    [carryForwardValidityMonths] INT,
    [countIntermediateNonWorking] BIT NOT NULL CONSTRAINT [LeaveMaster_countIntermediateNonWorking_df] DEFAULT 1,
    [countSandwichedNonWorking] BIT NOT NULL CONSTRAINT [LeaveMaster_countSandwichedNonWorking_df] DEFAULT 1,
    [creditValidityDays] INT,
    [cutOffDay] INT CONSTRAINT [LeaveMaster_cutOffDay_df] DEFAULT 15,
    [displayOrder] INT,
    [documentRequiredBeyondDays] DECIMAL(6,2),
    [eventEntitlementDays] DECIMAL(6,2),
    [halfDayAllowed] BIT NOT NULL CONSTRAINT [LeaveMaster_halfDayAllowed_df] DEFAULT 1,
    [isEncashable] BIT NOT NULL CONSTRAINT [LeaveMaster_isEncashable_df] DEFAULT 0,
    [isPaid] BIT NOT NULL CONSTRAINT [LeaveMaster_isPaid_df] DEFAULT 1,
    [maxDaysPerApplication] DECIMAL(6,2),
    [maxEncashableDaysAtExit] DECIMAL(6,2),
    [maxEncashableDaysPerYear] DECIMAL(6,2),
    [midPeriodJoinRule] NVARCHAR(24),
    [minDaysPerApplication] DECIMAL(6,2),
    [negativeBalanceAllowed] BIT NOT NULL CONSTRAINT [LeaveMaster_negativeBalanceAllowed_df] DEFAULT 0,
    [noticeDays] INT,
    [probationAccrualMode] NVARCHAR(20),
    [roundingRule] NVARCHAR(20),
    CONSTRAINT [LeaveMaster_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LeaveMaster_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveTransaction] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [leaveMasterId] INT NOT NULL,
    [leaveYear] NVARCHAR(9) NOT NULL,
    [txnType] NVARCHAR(24) NOT NULL,
    [txnDate] DATE NOT NULL,
    [postedAt] DATETIME2 NOT NULL CONSTRAINT [LeaveTransaction_postedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [days] DECIMAL(6,2) NOT NULL,
    [rawValue] DECIMAL(10,4),
    [isHeld] BIT NOT NULL CONSTRAINT [LeaveTransaction_isHeld_df] DEFAULT 0,
    [validUntil] DATE,
    [sourceRefType] NVARCHAR(30),
    [sourceRefId] INT,
    [reasonCode] NVARCHAR(30),
    [remark] NVARCHAR(500),
    [runId] INT,
    [createdByUserId] INT,
    CONSTRAINT [LeaveTransaction_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveTypeMaster] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [color] NVARCHAR(20) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [LeaveTypeMaster_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [LeaveTypeMaster_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [LeaveTypeMaster_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LeaveTypeMaster_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LeaveYearConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [basis] NVARCHAR(12) NOT NULL CONSTRAINT [LeaveYearConfig_basis_df] DEFAULT 'FINANCIAL',
    [iseWindowStartMonth] INT NOT NULL CONSTRAINT [LeaveYearConfig_iseWindowStartMonth_df] DEFAULT 1,
    [iseWindowStartDay] INT NOT NULL CONSTRAINT [LeaveYearConfig_iseWindowStartDay_df] DEFAULT 1,
    [iseWindowEndMonth] INT NOT NULL CONSTRAINT [LeaveYearConfig_iseWindowEndMonth_df] DEFAULT 1,
    [iseWindowEndDay] INT NOT NULL CONSTRAINT [LeaveYearConfig_iseWindowEndDay_df] DEFAULT 31,
    [lapseWarningDays] NVARCHAR(40) NOT NULL CONSTRAINT [LeaveYearConfig_lapseWarningDays_df] DEFAULT '60,15',
    [accrualRunHour] INT NOT NULL CONSTRAINT [LeaveYearConfig_accrualRunHour_df] DEFAULT 1,
    [accrualRunMinute] INT NOT NULL CONSTRAINT [LeaveYearConfig_accrualRunMinute_df] DEFAULT 30,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [LeaveYearConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [LeaveYearConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LeaveYearConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LetterNumberSequence] (
    [companyId] INT NOT NULL,
    [letterType] NVARCHAR(40) NOT NULL,
    [year] INT NOT NULL,
    [lastNumber] INT NOT NULL,
    CONSTRAINT [LetterNumberSequence_pkey] PRIMARY KEY CLUSTERED ([companyId] ASC,[letterType] ASC,[year] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Level] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Level_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Level_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [gradeId] INT,
    CONSTRAINT [Level_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Level_gradeId_code_key] UNIQUE NONCLUSTERED ([gradeId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LicDeductionConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [deductionType] NVARCHAR(20) NOT NULL CONSTRAINT [LicDeductionConfig_deductionType_df] DEFAULT 'FLAT',
    [amount] DECIMAL(18,2) NOT NULL CONSTRAINT [LicDeductionConfig_amount_df] DEFAULT 0,
    [minAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [LicDeductionConfig_minAmount_df] DEFAULT 0,
    [maxAmount] DECIMAL(18,2),
    [isActive] BIT NOT NULL CONSTRAINT [LicDeductionConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_LicDeductionConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [LicDeductionConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LicDeductionConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Loan] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [loanTypeId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [principal] DECIMAL(18,2) NOT NULL,
    [interestRate] DECIMAL(5,2) NOT NULL CONSTRAINT [Loan_interestRate_df] DEFAULT 0,
    [tenureMonths] INT NOT NULL,
    [installmentAmount] DECIMAL(18,2) NOT NULL,
    [disbursementDate] DATE NOT NULL,
    [firstDeductionMonth] INT,
    [firstDeductionYear] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [Loan_status_df] DEFAULT 'pending',
    [requestedByUserId] INT,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [disbursedByUserId] INT,
    [disbursedAt] DATETIME2,
    [disbursementReference] NVARCHAR(100),
    [principalPaid] DECIMAL(18,2) NOT NULL CONSTRAINT [Loan_principalPaid_df] DEFAULT 0,
    [interestPaid] DECIMAL(18,2) NOT NULL CONSTRAINT [Loan_interestPaid_df] DEFAULT 0,
    [outstandingBalance] DECIMAL(18,2) NOT NULL,
    [installmentsPaid] INT NOT NULL CONSTRAINT [Loan_installmentsPaid_df] DEFAULT 0,
    [closedAt] DATETIME2,
    [closureReason] NVARCHAR(500),
    [remarks] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_Loan_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [approvalStage] INT,
    CONSTRAINT [Loan_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Loan_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LoanInstallment] (
    [id] INT NOT NULL IDENTITY(1,1),
    [loanId] INT NOT NULL,
    [installmentNumber] INT NOT NULL,
    [dueDate] DATE NOT NULL,
    [principalComponent] DECIMAL(18,2) NOT NULL,
    [interestComponent] DECIMAL(18,2) NOT NULL,
    [totalAmount] DECIMAL(18,2) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [LoanInstallment_status_df] DEFAULT 'pending',
    [payrollRunId] INT,
    [deductedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_LoanInstallment_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [LoanInstallment_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LoanType] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [LoanType_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [LoanType_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [minAmount] DECIMAL(18,2),
    [maxAmount] DECIMAL(18,2),
    [maxPercentOfNetSalary] DECIMAL(5,2),
    CONSTRAINT [LoanType_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LoanType_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Location] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [siteId] INT,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [locationType] NVARCHAR(20) NOT NULL CONSTRAINT [Location_locationType_df] DEFAULT 'PLANT',
    [address] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Location_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Location_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Location_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Location_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LomConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [calculationBasis] NVARCHAR(20) NOT NULL CONSTRAINT [LomConfig_calculationBasis_df] DEFAULT 'GROSS',
    [multiplier] DECIMAL(5,2) NOT NULL CONSTRAINT [LomConfig_multiplier_df] DEFAULT 1,
    [shiftDurationSource] NVARCHAR(20) NOT NULL CONSTRAINT [LomConfig_shiftDurationSource_df] DEFAULT 'FIXED_8',
    [payrollDaysDenominator] NVARCHAR(20) NOT NULL CONSTRAINT [LomConfig_payrollDaysDenominator_df] DEFAULT 'CALENDAR',
    [graceMinutesExempt] INT NOT NULL CONSTRAINT [LomConfig_graceMinutesExempt_df] DEFAULT 0,
    [dailyLomCap] INT,
    [isActive] BIT NOT NULL CONSTRAINT [LomConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_LomConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [LomConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LomConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[LwfRate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [state] NVARCHAR(50) NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [employeeRate] DECIMAL(10,2) NOT NULL,
    [employerRate] DECIMAL(10,2) NOT NULL,
    [rateType] NVARCHAR(10) NOT NULL CONSTRAINT [LwfRate_rateType_df] DEFAULT 'FLAT',
    [frequency] NVARCHAR(20) NOT NULL CONSTRAINT [LwfRate_frequency_df] DEFAULT 'MONTHLY',
    [deductionMonth] INT NOT NULL CONSTRAINT [LwfRate_deductionMonth_df] DEFAULT 1,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [LwfRate_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_LwfRate_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [LwfRate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [LwfRate_companyId_state_effectiveFrom_key] UNIQUE NONCLUSTERED ([companyId] ASC,[state] ASC,[effectiveFrom] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[MailSettings] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [provider] NVARCHAR(10) NOT NULL CONSTRAINT [MailSettings_provider_df] DEFAULT 'NONE',
    [fromName] NVARCHAR(100),
    [fromAddress] NVARCHAR(200),
    [smtpHost] NVARCHAR(200),
    [smtpPort] INT,
    [smtpSecure] BIT NOT NULL CONSTRAINT [MailSettings_smtpSecure_df] DEFAULT 0,
    [smtpUser] NVARCHAR(200),
    [smtpPasswordEnc] NVARCHAR(max),
    [ms365TenantId] NVARCHAR(100),
    [ms365ClientId] NVARCHAR(100),
    [ms365ClientSecretEnc] NVARCHAR(max),
    [ms365Mailbox] NVARCHAR(200),
    [isActive] BIT NOT NULL CONSTRAINT [MailSettings_isActive_df] DEFAULT 0,
    [lastTestAt] DATETIME2,
    [lastTestOk] BIT,
    [lastTestError] NVARCHAR(500),
    [updatedByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MailSettings_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [MailSettings_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [MailSettings_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ManpowerRequisition] (
    [id] INT NOT NULL IDENTITY(1,1),
    [requisitionNo] NVARCHAR(30) NOT NULL,
    [companyId] INT,
    [title] NVARCHAR(200) NOT NULL,
    [departmentId] INT NOT NULL,
    [designationId] INT NOT NULL,
    [vacancies] INT NOT NULL CONSTRAINT [ManpowerRequisition_vacancies_df] DEFAULT 1,
    [employmentType] NVARCHAR(30),
    [locationId] INT,
    [recruitmentType] NVARCHAR(20) NOT NULL CONSTRAINT [ManpowerRequisition_recruitmentType_df] DEFAULT 'New',
    [requiredByDate] DATE,
    [justification] NVARCHAR(1000),
    [minExperienceYears] DECIMAL(4,1),
    [maxExperienceYears] DECIMAL(4,1),
    [minSalary] DECIMAL(18,2),
    [maxSalary] DECIMAL(18,2),
    [jdId] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [ManpowerRequisition_status_df] DEFAULT 'Draft',
    [approvalRound] INT NOT NULL CONSTRAINT [ManpowerRequisition_approvalRound_df] DEFAULT 0,
    [rejectionReason] NVARCHAR(500),
    [submittedAt] DATETIME2,
    [decidedAt] DATETIME2,
    [raisedByUserId] INT,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ManpowerRequisition_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ManpowerRequisition_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ManpowerRequisition_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ManpowerRequisition_requisitionNo_key] UNIQUE NONCLUSTERED ([requisitionNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ManualArrear] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [arrearType] NVARCHAR(30) NOT NULL,
    [amountType] NVARCHAR(10) NOT NULL CONSTRAINT [ManualArrear_amountType_df] DEFAULT 'EARNING',
    [amount] DECIMAL(18,2) NOT NULL,
    [arrearYear] INT NOT NULL,
    [arrearMonth] INT NOT NULL,
    [description] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [ManualArrear_status_df] DEFAULT 'PENDING',
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectReason] NVARCHAR(500),
    [appliedPayrollRunId] INT,
    [appliedAt] DATETIME2,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_ManualArrear_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ManualArrear_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[MispunchCorrection] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [requestedInTime] DATETIME2,
    [requestedOutTime] DATETIME2,
    [reason] NVARCHAR(500) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [MispunchCorrection_status_df] DEFAULT 'pending_manager',
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [managerRejectionReason] NVARCHAR(500),
    [hrActionByUserId] INT,
    [hrActionAt] DATETIME2,
    [hrRejectionReason] NVARCHAR(500),
    [appliedAt] DATETIME2 NOT NULL CONSTRAINT [MispunchCorrection_appliedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MispunchCorrection_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [approvalStage] INT,
    CONSTRAINT [MispunchCorrection_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[MispunchPolicy] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [maxBackdateDays] INT NOT NULL CONSTRAINT [DF_MispunchPolicy_maxBackdateDays] DEFAULT 60,
    [maxRequestsPerMonth] INT NOT NULL CONSTRAINT [DF_MispunchPolicy_maxRequestsPerMonth] DEFAULT 3,
    [isActive] BIT NOT NULL CONSTRAINT [DF_MispunchPolicy_isActive] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_MispunchPolicy_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PK_MispunchPolicy] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [UQ_MispunchPolicy_companyId] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[MonthlyAttendanceSummary] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [totalWorkingDays] INT NOT NULL CONSTRAINT [MonthlyAttendanceSummary_totalWorkingDays_df] DEFAULT 0,
    [presentDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_presentDays_df] DEFAULT 0,
    [absentDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_absentDays_df] DEFAULT 0,
    [leaveDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_leaveDays_df] DEFAULT 0,
    [lopDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_lopDays_df] DEFAULT 0,
    [otMinutesTotal] INT NOT NULL CONSTRAINT [MonthlyAttendanceSummary_otMinutesTotal_df] DEFAULT 0,
    [lateMinutesTotal] INT NOT NULL CONSTRAINT [MonthlyAttendanceSummary_lateMinutesTotal_df] DEFAULT 0,
    [earlyOutMinutesTotal] INT NOT NULL CONSTRAINT [MonthlyAttendanceSummary_earlyOutMinutesTotal_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_status_df] DEFAULT 'OPEN',
    [finalizedAt] DATETIME2,
    [finalizedByUserId] INT,
    [frozenAt] DATETIME2,
    [reopenedAt] DATETIME2,
    [reopenedByUserId] INT,
    [reopenReason] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MonthlyAttendanceSummary_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [payableDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_payableDays_df] DEFAULT 0,
    [elDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_elDays_df] DEFAULT 0,
    [clDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_clDays_df] DEFAULT 0,
    [slDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_slDays_df] DEFAULT 0,
    [mlDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_mlDays_df] DEFAULT 0,
    [plDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_plDays_df] DEFAULT 0,
    [compOffDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_compOffDays_df] DEFAULT 0,
    [otherLeaveDays] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_otherLeaveDays_df] DEFAULT 0,
    [holidayWorkedDays] INT NOT NULL CONSTRAINT [MonthlyAttendanceSummary_holidayWorkedDays_df] DEFAULT 0,
    [permissionHours] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_permissionHours_df] DEFAULT 0,
    [permissionExcessHours] DECIMAL(5,2) NOT NULL CONSTRAINT [MonthlyAttendanceSummary_permissionExcessHours_df] DEFAULT 0,
    [readyForPayrollAt] DATETIME2,
    [readyForPayrollByUserId] INT,
    [readyForPayrollRemarks] NVARCHAR(500),
    [verifiedAt] DATETIME2,
    [verifiedByUserId] INT,
    CONSTRAINT [MonthlyAttendanceSummary_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [MonthlyAttendanceSummary_employeeId_year_month_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[year] ASC,[month] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[MonthlyTrainingPlan] (
    [id] INT NOT NULL CONSTRAINT [MonthlyTrainingPlan_id_df] DEFAULT NEXT VALUE FOR [dbo].[seq_MonthlyTrainingPlan],
    [companyId] INT NOT NULL,
    [trainingPlanId] INT,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [departmentId] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [MonthlyTrainingPlan_status_df] DEFAULT 'DRAFT',
    [remarks] NVARCHAR(500),
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [MonthlyTrainingPlan_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MonthlyTrainingPlan_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [MonthlyTrainingPlan_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[MonthlyTrainingPlanLine] (
    [id] INT NOT NULL CONSTRAINT [MonthlyTrainingPlanLine_id_df] DEFAULT NEXT VALUE FOR [dbo].[seq_MonthlyTrainingPlanLine],
    [companyId] INT NOT NULL,
    [monthlyPlanId] INT NOT NULL,
    [trainingProgramId] INT NOT NULL,
    [departmentId] INT,
    [employeeGroup] NVARCHAR(100),
    [participantCount] INT,
    [trainerId] INT,
    [mentorEmployeeId] INT,
    [plannedDate] DATE,
    [duration] DECIMAL(8,2),
    [durationUnit] NVARCHAR(20) CONSTRAINT [MonthlyTrainingPlanLine_durationUnit_df] DEFAULT 'HOURS',
    [venueId] INT,
    [method] NVARCHAR(50),
    [budget] DECIMAL(18,2),
    [estimatedCost] DECIMAL(18,2),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [MonthlyTrainingPlanLine_status_df] DEFAULT 'PLANNED',
    [isActive] BIT NOT NULL CONSTRAINT [MonthlyTrainingPlanLine_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MonthlyTrainingPlanLine_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [MonthlyTrainingPlanLine_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[NotificationDelivery] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [correlationId] NVARCHAR(60),
    [eventCode] NVARCHAR(40) NOT NULL,
    [eventInstanceId] NVARCHAR(60),
    [moduleCode] NVARCHAR(4),
    [sourceEntityType] NVARCHAR(40),
    [sourceEntityId] INT,
    [templateId] INT,
    [templateVersionNo] INT,
    [language] NVARCHAR(5),
    [channel] NVARCHAR(10) NOT NULL,
    [recipientType] NVARCHAR(12) NOT NULL,
    [recipientId] INT,
    [recipientAddress] NVARCHAR(320),
    [recipientAddressMasked] NVARCHAR(200),
    [recipientExpression] NVARCHAR(60),
    [renderedSubject] NVARCHAR(300),
    [renderedBody] NVARCHAR(max),
    [priority] NVARCHAR(10) NOT NULL CONSTRAINT [NotificationDelivery_priority_df] DEFAULT 'NORMAL',
    [status] NVARCHAR(32) NOT NULL CONSTRAINT [NotificationDelivery_status_df] DEFAULT 'Queued',
    [attemptCount] INT NOT NULL CONSTRAINT [NotificationDelivery_attemptCount_df] DEFAULT 0,
    [lastAttemptAt] DATETIME2,
    [nextAttemptAt] DATETIME2,
    [gatewayMessageId] NVARCHAR(120),
    [gatewayResponseCode] NVARCHAR(40),
    [gatewayResponseText] NVARCHAR(500),
    [failureReason] NVARCHAR(500),
    [queuedAt] DATETIME2 NOT NULL CONSTRAINT [NotificationDelivery_queuedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [sentAt] DATETIME2,
    [deliveredAt] DATETIME2,
    [readAt] DATETIME2,
    [expiresAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [NotificationDelivery_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [NotificationDelivery_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[NotificationEvent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(40) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [moduleCode] NVARCHAR(4) NOT NULL,
    [category] NVARCHAR(20) NOT NULL CONSTRAINT [NotificationEvent_category_df] DEFAULT 'TRANSACTIONAL',
    [defaultPriority] NVARCHAR(10) NOT NULL CONSTRAINT [NotificationEvent_defaultPriority_df] DEFAULT 'NORMAL',
    [defaultRecipients] NVARCHAR(400),
    [contextSchemaJson] NVARCHAR(max),
    [inAppEnabled] BIT NOT NULL CONSTRAINT [NotificationEvent_inAppEnabled_df] DEFAULT 1,
    [emailEnabled] BIT NOT NULL CONSTRAINT [NotificationEvent_emailEnabled_df] DEFAULT 1,
    [smsEnabled] BIT NOT NULL CONSTRAINT [NotificationEvent_smsEnabled_df] DEFAULT 0,
    [pushEnabled] BIT NOT NULL CONSTRAINT [NotificationEvent_pushEnabled_df] DEFAULT 0,
    [quietHoursExempt] BIT NOT NULL CONSTRAINT [NotificationEvent_quietHoursExempt_df] DEFAULT 0,
    [digestEligible] BIT NOT NULL CONSTRAINT [NotificationEvent_digestEligible_df] DEFAULT 0,
    [retentionDays] INT NOT NULL CONSTRAINT [NotificationEvent_retentionDays_df] DEFAULT 365,
    [isActive] BIT NOT NULL CONSTRAINT [NotificationEvent_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [NotificationEvent_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [NotificationEvent_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [NotificationEvent_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[NotificationInApp] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [deliveryId] INT,
    [recipientUserId] INT,
    [recipientEmpId] INT,
    [eventCode] NVARCHAR(40) NOT NULL,
    [title] NVARCHAR(300) NOT NULL,
    [body] NVARCHAR(max),
    [linkPath] NVARCHAR(500),
    [priority] NVARCHAR(10) NOT NULL CONSTRAINT [NotificationInApp_priority_df] DEFAULT 'NORMAL',
    [isRead] BIT NOT NULL CONSTRAINT [NotificationInApp_isRead_df] DEFAULT 0,
    [readAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [NotificationInApp_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [NotificationInApp_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[NotificationTemplate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(40) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [eventCode] NVARCHAR(40) NOT NULL,
    [channel] NVARCHAR(10) NOT NULL,
    [language] NVARCHAR(5) NOT NULL CONSTRAINT [NotificationTemplate_language_df] DEFAULT 'en-IN',
    [versionNo] INT NOT NULL CONSTRAINT [NotificationTemplate_versionNo_df] DEFAULT 1,
    [effectiveFrom] DATE NOT NULL,
    [effectiveTo] DATE,
    [subject] NVARCHAR(300),
    [bodyHtml] NVARCHAR(max),
    [bodyText] NVARCHAR(max) NOT NULL,
    [smsText] NVARCHAR(320),
    [designationFilter] NVARCHAR(200),
    [departmentFilter] NVARCHAR(200),
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [NotificationTemplate_status_df] DEFAULT 'Active',
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [NotificationTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [NotificationTemplate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [NotificationTemplate_companyId_code_versionNo_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC,[versionNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OfferLetter] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [offerNo] NVARCHAR(40) NOT NULL,
    [offerTemplateId] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [OfferLetter_status_df] DEFAULT 'Draft',
    [proposedSalary] DECIMAL(18,2),
    [ctc] DECIMAL(18,2),
    [joiningDate] DATETIME2,
    [employmentType] NVARCHAR(30),
    [reportingManagerId] INT,
    [locationId] INT,
    [probationMonths] INT NOT NULL CONSTRAINT [OfferLetter_probationMonths_df] DEFAULT 6,
    [generatedPdfUrl] NVARCHAR(500),
    [sentAt] DATETIME2,
    [acceptedAt] DATETIME2,
    [expiredAt] DATETIME2,
    [remarks] NVARCHAR(max),
    [createdById] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OfferLetter_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [validUntil] DATE,
    [unitId] INT,
    CONSTRAINT [OfferLetter_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [OfferLetter_offerNo_key] UNIQUE NONCLUSTERED ([offerNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OfferTemplate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [templateCode] NVARCHAR(20) NOT NULL,
    [templateName] NVARCHAR(100) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [employmentType] NVARCHAR(30),
    [gradeId] INT,
    [locationId] INT,
    [version] NVARCHAR(20) NOT NULL CONSTRAINT [OfferTemplate_version_df] DEFAULT '1.0',
    [effectiveFrom] DATETIME2 NOT NULL CONSTRAINT [OfferTemplate_effectiveFrom_df] DEFAULT CURRENT_TIMESTAMP,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [OfferTemplate_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OfferTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [OfferTemplate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [OfferTemplate_templateCode_key] UNIQUE NONCLUSTERED ([templateCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OjtAssignment] (
    [id] INT NOT NULL CONSTRAINT [df_OjtAssignment_id] DEFAULT NEXT VALUE FOR [dbo].[seq_OjtAssignment],
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [mentorEmployeeId] INT,
    [trainerId] INT,
    [competencyId] INT,
    [trainingProgramId] INT,
    [startDate] DATE,
    [endDate] DATE,
    [status] NVARCHAR(20) NOT NULL,
    [remarks] NVARCHAR(500),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OjtAssignment_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [checklistId] INT,
    [skillsCovered] NVARCHAR(500),
    [observation] NVARCHAR(1000),
    [signOffByUserId] INT,
    [signOffDate] DATE,
    [assessmentId] INT,
    [assessmentScore] DECIMAL(5,2),
    CONSTRAINT [OjtAssignment_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OnDutyRequest] (
    [employeeId] INT NOT NULL,
    [fromDate] DATE NOT NULL,
    [toDate] DATE NOT NULL,
    [location] NVARCHAR(200) NOT NULL,
    [purpose] NVARCHAR(500) NOT NULL,
    [customerProject] NVARCHAR(200),
    [remarks] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL,
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [managerRejectionReason] NVARCHAR(500),
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [appliedAt] DATETIME2 NOT NULL,
    [createdAt] DATETIME2 NOT NULL,
    [updatedAt] DATETIME2 NOT NULL,
    [durationType] NVARCHAR(20),
    [latitude] FLOAT(53),
    [longitude] FLOAT(53),
    [locationCapturedAt] DATETIME2,
    [id] INT NOT NULL IDENTITY(1,1),
    [approvalStage] INT,
    CONSTRAINT [OnDutyRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OtConversionRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [workedDate] DATE NOT NULL,
    [direction] NVARCHAR(20) NOT NULL,
    [reason] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [OtConversionRequest_status_df] DEFAULT 'pending',
    [decidedByUserId] INT,
    [decidedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OtConversionRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [OtConversionRequest_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [approvalStage] INT,
    CONSTRAINT [OtConversionRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OtherJoiningDocType] (
    [id] INT NOT NULL IDENTITY(1,1),
    [docCode] NVARCHAR(20) NOT NULL,
    [docName] NVARCHAR(200) NOT NULL,
    [description] NVARCHAR(500),
    [mandatory] BIT NOT NULL CONSTRAINT [OtherJoiningDocType_mandatory_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [OtherJoiningDocType_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OtherJoiningDocType_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [OtherJoiningDocType_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [OtherJoiningDocType_docCode_key] UNIQUE NONCLUSTERED ([docCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OTIncentiveSlab] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [minOtHours] DECIMAL(8,2) NOT NULL,
    [maxOtHours] DECIMAL(8,2),
    [incentiveMultiplier] DECIMAL(5,2) NOT NULL CONSTRAINT [OTIncentiveSlab_incentiveMultiplier_df] DEFAULT 1,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [OTIncentiveSlab_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_OTIncentiveSlab_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [flatBonusAmount] DECIMAL(18,2),
    CONSTRAINT [OTIncentiveSlab_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OTPlan] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [otRateMultiplier] DECIMAL(5,2) NOT NULL,
    [applicableAfterMinutes] INT NOT NULL CONSTRAINT [OTPlan_applicableAfterMinutes_df] DEFAULT 0,
    [maxOtHoursPerDay] FLOAT(53),
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [OTPlan_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OTPlan_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [payComponentId] INT,
    [weekdayFactor] DECIMAL(5,2) NOT NULL CONSTRAINT [OTPlan_weekdayFactor_df] DEFAULT 1,
    [weeklyOffFactor] DECIMAL(5,2) NOT NULL CONSTRAINT [OTPlan_weeklyOffFactor_df] DEFAULT 1.5,
    [holidayFactor] DECIMAL(5,2) NOT NULL CONSTRAINT [OTPlan_holidayFactor_df] DEFAULT 2,
    [maxOtHoursPerWeek] FLOAT(53),
    [maxOtHoursPerMonth] FLOAT(53),
    [weeklyOffSettlement] NVARCHAR(20) NOT NULL CONSTRAINT [OTPlan_weeklyOffSettlement_df] DEFAULT 'PAYMENT',
    [otCalculationBasis] NVARCHAR(20) NOT NULL CONSTRAINT [OTPlan_otCalculationBasis_df] DEFAULT 'GROSS',
    [roundingSlabMinutes] INT,
    CONSTRAINT [OTPlan_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [OTPlan_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[OTRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [requestedMinutes] INT NOT NULL,
    [reason] NVARCHAR(500) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [OTRequest_status_df] DEFAULT 'pending_manager',
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [managerRejectionReason] NVARCHAR(500),
    [hrActionByUserId] INT,
    [hrActionAt] DATETIME2,
    [hrRejectionReason] NVARCHAR(500),
    [appliedAt] DATETIME2 NOT NULL CONSTRAINT [OTRequest_appliedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OTRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [OTRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PasswordResetToken] (
    [id] INT NOT NULL IDENTITY(1,1),
    [userId] INT NOT NULL,
    [tokenHash] NVARCHAR(64) NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    [usedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PasswordResetToken_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PasswordResetToken_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PasswordResetToken_tokenHash_key] UNIQUE NONCLUSTERED ([tokenHash] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PayrollDisplayConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [showDeductionPercent] BIT NOT NULL CONSTRAINT [PayrollDisplayConfig_showDeductionPercent_df] DEFAULT 1,
    [decimalPlaces] INT NOT NULL CONSTRAINT [PayrollDisplayConfig_decimalPlaces_df] DEFAULT 2,
    [showYTD] BIT NOT NULL CONSTRAINT [PayrollDisplayConfig_showYTD_df] DEFAULT 0,
    [showLeaveBalance] BIT NOT NULL CONSTRAINT [PayrollDisplayConfig_showLeaveBalance_df] DEFAULT 0,
    [showTaxBreakdown] BIT NOT NULL CONSTRAINT [PayrollDisplayConfig_showTaxBreakdown_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_PayrollDisplayConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PayrollDisplayConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PayrollDisplayConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PayrollLine] (
    [id] INT NOT NULL IDENTITY(1,1),
    [payrollRunId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [totalWorkingDays] INT NOT NULL CONSTRAINT [PayrollLine_totalWorkingDays_df] DEFAULT 0,
    [payableDays] DECIMAL(5,2) NOT NULL CONSTRAINT [PayrollLine_payableDays_df] DEFAULT 0,
    [lopDays] INT NOT NULL CONSTRAINT [PayrollLine_lopDays_df] DEFAULT 0,
    [grossEarnings] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_grossEarnings_df] DEFAULT 0,
    [otAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_otAmount_df] DEFAULT 0,
    [otherEarningsTotal] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_otherEarningsTotal_df] DEFAULT 0,
    [pfEmployee] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_pfEmployee_df] DEFAULT 0,
    [esiEmployee] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_esiEmployee_df] DEFAULT 0,
    [professionalTax] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_professionalTax_df] DEFAULT 0,
    [tds] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_tds_df] DEFAULT 0,
    [otherDeductionsTotal] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_otherDeductionsTotal_df] DEFAULT 0,
    [netSalary] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_netSalary_df] DEFAULT 0,
    [pfApplicable] BIT NOT NULL CONSTRAINT [PayrollLine_pfApplicable_df] DEFAULT 1,
    [esiApplicable] BIT NOT NULL CONSTRAINT [PayrollLine_esiApplicable_df] DEFAULT 0,
    [ptApplicable] BIT NOT NULL CONSTRAINT [PayrollLine_ptApplicable_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PayrollLine_status_df] DEFAULT 'OK',
    [holdReason] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PayrollLine_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [lomAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_lomAmount_df] DEFAULT 0,
    [lwfAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_lwfAmount_df] DEFAULT 0,
    [healthInsurance] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_healthInsurance_df] DEFAULT 0,
    [licAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_licAmount_df] DEFAULT 0,
    [pfEmployer] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_pfEmployer_df] DEFAULT 0,
    [epsEmployer] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_epsEmployer_df] DEFAULT 0,
    [esiEmployer] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_esiEmployer_df] DEFAULT 0,
    [fixedGross] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_fixedGross_df] DEFAULT 0,
    [additionalGross] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_additionalGross_df] DEFAULT 0,
    [performanceIncentive] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_performanceIncentive_df] DEFAULT 0,
    [otIncentiveAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PayrollLine_otIncentiveAmount_df] DEFAULT 0,
    CONSTRAINT [PayrollLine_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PayrollLine_payrollRunId_employeeId_key] UNIQUE NONCLUSTERED ([payrollRunId] ASC,[employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PayrollLineComponent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [payrollLineId] INT NOT NULL,
    [salaryComponentId] INT NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [isAdhoc] BIT NOT NULL CONSTRAINT [PayrollLineComponent_isAdhoc_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PayrollLineComponent_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PayrollLineComponent_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PayrollRun] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PayrollRun_status_df] DEFAULT 'DRAFT',
    [calculatedAt] DATETIME2,
    [approvedAt] DATETIME2,
    [approvedByUserId] INT,
    [lockedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PayrollRun_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [validatedAt] DATETIME2,
    [validatedByUserId] INT,
    [submittedAt] DATETIME2,
    [submittedByUserId] INT,
    [postedAt] DATETIME2,
    [postedByUserId] INT,
    CONSTRAINT [PayrollRun_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PayrollRun_companyId_year_month_key] UNIQUE NONCLUSTERED ([companyId] ASC,[year] ASC,[month] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PayrollValidationConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [allowNegativeNet] BIT NOT NULL CONSTRAINT [PayrollValidationConfig_allowNegativeNet_df] DEFAULT 0,
    [minNetPercentOfGross] DECIMAL(5,2) NOT NULL CONSTRAINT [PayrollValidationConfig_minNetPercentOfGross_df] DEFAULT 0,
    [requireApprovalIfNegative] BIT NOT NULL CONSTRAINT [PayrollValidationConfig_requireApprovalIfNegative_df] DEFAULT 1,
    [maxDeductionPercent] DECIMAL(5,2) NOT NULL CONSTRAINT [PayrollValidationConfig_maxDeductionPercent_df] DEFAULT 100,
    [statutoryIncludedInLimit] BIT NOT NULL CONSTRAINT [PayrollValidationConfig_statutoryIncludedInLimit_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_PayrollValidationConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [maxOtHoursPerMonth] DECIMAL(5,2),
    [maxOtPercentOfGross] DECIMAL(5,2),
    [checkGrossReconciliation] BIT NOT NULL CONSTRAINT [PayrollValidationConfig_checkGrossReconciliation_df] DEFAULT 0,
    [maxLopDaysPerMonth] INT,
    [checkAttendanceFrozen] BIT NOT NULL CONSTRAINT [PayrollValidationConfig_checkAttendanceFrozen_df] DEFAULT 0,
    [checkDuplicateComponents] BIT NOT NULL CONSTRAINT [PayrollValidationConfig_checkDuplicateComponents_df] DEFAULT 1,
    [minPayableDays] DECIMAL(5,2),
    [warnIfZeroGross] BIT NOT NULL CONSTRAINT [PayrollValidationConfig_warnIfZeroGross_df] DEFAULT 1,
    CONSTRAINT [PayrollValidationConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PayrollValidationConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PayrollWorkflowConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [enableValidatedStage] BIT NOT NULL CONSTRAINT [PayrollWorkflowConfig_enableValidatedStage_df] DEFAULT 0,
    [enableSubmittedStage] BIT NOT NULL CONSTRAINT [PayrollWorkflowConfig_enableSubmittedStage_df] DEFAULT 0,
    [enablePostedStage] BIT NOT NULL CONSTRAINT [PayrollWorkflowConfig_enablePostedStage_df] DEFAULT 0,
    [approvalStages] NVARCHAR(100) NOT NULL CONSTRAINT [PayrollWorkflowConfig_approvalStages_df] DEFAULT 'HR',
    [cutoffDayOfMonth] INT,
    [allowReopenAfterLock] BIT NOT NULL CONSTRAINT [PayrollWorkflowConfig_allowReopenAfterLock_df] DEFAULT 1,
    [reopenRequiresReason] BIT NOT NULL CONSTRAINT [PayrollWorkflowConfig_reopenRequiresReason_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_PayrollWorkflowConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PayrollWorkflowConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PayrollWorkflowConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PerformanceCycle] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(150) NOT NULL,
    [cycleType] NVARCHAR(20) NOT NULL CONSTRAINT [DF_PerformanceCycle_cycleType] DEFAULT 'ANNUAL',
    [startDate] DATE NOT NULL,
    [endDate] DATE NOT NULL,
    [goalSettingStart] DATE NOT NULL,
    [goalSettingEnd] DATE NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF_PerformanceCycle_status] DEFAULT 'DRAFT',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_PerformanceCycle_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [achievementCapMaxPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_achievementCapMaxPct_df] DEFAULT 120,
    [achievementCapMinPct] DECIMAL(5,2) NOT NULL CONSTRAINT [PerformanceCycle_achievementCapMinPct_df] DEFAULT 0,
    [chainType] NVARCHAR(30) NOT NULL CONSTRAINT [PerformanceCycle_chainType_df] DEFAULT 'SELF_MANAGER_HR',
    [selfAssessmentDeadlineDays] INT NOT NULL CONSTRAINT [PerformanceCycle_selfAssessmentDeadlineDays_df] DEFAULT 7,
    CONSTRAINT [PerformanceCycle_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PerformanceCycle_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Permission] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(50) NOT NULL,
    [module] NVARCHAR(50) NOT NULL,
    [submodule] NVARCHAR(50),
    [page] NVARCHAR(50),
    [action] NVARCHAR(20) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Permission_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Permission_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Permission_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Permission_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PermissionPolicy] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [freeHoursPerMonth] DECIMAL(4,2) NOT NULL CONSTRAINT [PermissionPolicy_freeHoursPerMonth_df] DEFAULT 2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PermissionPolicy_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PermissionPolicy_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PermissionPolicy_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PermissionRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [fromTime] DATETIME2 NOT NULL,
    [toTime] DATETIME2 NOT NULL,
    [hours] DECIMAL(4,2) NOT NULL,
    [reason] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PermissionRequest_status_df] DEFAULT 'pending_manager',
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [exceedsAllowance] BIT NOT NULL CONSTRAINT [PermissionRequest_exceedsAllowance_df] DEFAULT 0,
    [excessHours] DECIMAL(4,2) NOT NULL CONSTRAINT [PermissionRequest_excessHours_df] DEFAULT 0,
    [appliedAt] DATETIME2 NOT NULL CONSTRAINT [PermissionRequest_appliedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PermissionRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [managerRejectionReason] NVARCHAR(500),
    [approvalStage] INT,
    CONSTRAINT [PermissionRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PersonalDetails] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [dateOfBirth] DATETIME2,
    [gender] NVARCHAR(20),
    [bloodGroup] NVARCHAR(10),
    [maritalStatus] NVARCHAR(20),
    [nationality] NVARCHAR(50),
    [religion] NVARCHAR(50),
    [category] NVARCHAR(50),
    [physicallyChallenged] BIT NOT NULL CONSTRAINT [PersonalDetails_physicallyChallenged_df] DEFAULT 0,
    [personalEmail] NVARCHAR(100),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PersonalDetails_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [canteenAllowanceApplicable] BIT NOT NULL CONSTRAINT [PersonalDetails_canteenAllowanceApplicable_df] DEFAULT 0,
    [heightCm] DECIMAL(5,2),
    [internationalWorker] BIT NOT NULL CONSTRAINT [PersonalDetails_internationalWorker_df] DEFAULT 0,
    [issuedMobileNumber] NVARCHAR(20),
    [loanInstalmentMonth] NVARCHAR(20),
    [marriageDate] DATETIME2,
    [mobileDeductionApplicable] BIT NOT NULL CONSTRAINT [PersonalDetails_mobileDeductionApplicable_df] DEFAULT 0,
    [numberOfChildren] INT,
    [pantSize] NVARCHAR(10),
    [physicallyChallengedCategory] NVARCHAR(50),
    [shirtSize] NVARCHAR(10),
    [shoeSize] NVARCHAR(10),
    [weightKg] DECIMAL(5,2),
    [fitnessCertificate] BIT NOT NULL CONSTRAINT [PersonalDetails_fitnessCertificate_df] DEFAULT 0,
    [ndaDocument] BIT NOT NULL CONSTRAINT [PersonalDetails_ndaDocument_df] DEFAULT 0,
    CONSTRAINT [PersonalDetails_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PersonalDetails_employeeId_key] UNIQUE NONCLUSTERED ([employeeId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PetrolAllowanceEntry] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [month] INT NOT NULL,
    [year] INT NOT NULL,
    [travelDate] DATE NOT NULL,
    [km] DECIMAL(10,2) NOT NULL,
    [ratePerKm] DECIMAL(18,2) NOT NULL,
    [eligibleAmount] DECIMAL(18,2) NOT NULL,
    [approvedAmount] DECIMAL(18,2) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PetrolAllowanceEntry_status_df] DEFAULT 'PENDING',
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_PetrolAllowanceEntry_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [vehicleType] NVARCHAR(10),
    [claimId] INT,
    CONSTRAINT [PetrolAllowanceEntry_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PetrolClaim] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [benefitRateId] INT NOT NULL,
    [vehicleType] NVARCHAR(10) NOT NULL,
    [ratePerKm] DECIMAL(18,2) NOT NULL,
    [dayCount] INT NOT NULL,
    [totalKm] DECIMAL(10,2) NOT NULL,
    [eligibleAmount] DECIMAL(18,2) NOT NULL,
    [approvedAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PetrolClaim_approvedAmount_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PetrolClaim_status_df] DEFAULT 'PENDING',
    [remarks] NVARCHAR(500),
    [attachmentPath] NVARCHAR(500),
    [attachmentName] NVARCHAR(255),
    [attachmentType] NVARCHAR(100),
    [attachmentSize] INT,
    [decidedByUserId] INT,
    [decidedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PetrolClaim_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [PetrolClaim_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PetrolClaim_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PfNomination] (
    [id] INT NOT NULL IDENTITY(1,1),
    [candidateId] INT NOT NULL,
    [employeeName] NVARCHAR(200) NOT NULL,
    [aadhaar] NVARCHAR(20),
    [mobile] NVARCHAR(20),
    [uan] NVARCHAR(20),
    [employeeSignatureUrl] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PfNomination_status_df] DEFAULT 'Pending',
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PfNomination_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PfNomination_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PfNomination_candidateId_key] UNIQUE NONCLUSTERED ([candidateId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PfNominee] (
    [id] INT NOT NULL IDENTITY(1,1),
    [nominationId] INT NOT NULL,
    [nomineeName] NVARCHAR(200) NOT NULL,
    [relationship] NVARCHAR(50) NOT NULL,
    [age] INT,
    [proportion] DECIMAL(5,2),
    CONSTRAINT [PfNominee_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PfRate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [employeeContributionRate] DECIMAL(5,2) NOT NULL,
    [employerContributionRate] DECIMAL(5,2) NOT NULL,
    [pensionContributionRate] DECIMAL(5,2),
    [wageCeilingMonthly] DECIMAL(18,2) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [PfRate_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PfRate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PfRate_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PfRateComponent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [pfRateId] INT NOT NULL,
    [salaryComponentId] INT NOT NULL,
    [calculationType] NVARCHAR(10) NOT NULL,
    [value] DECIMAL(10,4) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PfRateComponent_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PfRateComponent_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PlatformDocument] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [documentTypeId] INT NOT NULL,
    [ownerEntityType] NVARCHAR(20) NOT NULL,
    [ownerEntityId] INT NOT NULL,
    [documentRef] NVARCHAR(40) NOT NULL,
    [versionNo] INT NOT NULL CONSTRAINT [PlatformDocument_versionNo_df] DEFAULT 1,
    [supersedesDocumentId] INT,
    [supersededByDocumentId] INT,
    [storageKey] NVARCHAR(400) NOT NULL,
    [originalFileName] NVARCHAR(260) NOT NULL,
    [mimeType] NVARCHAR(100) NOT NULL,
    [fileSizeBytes] BIGINT NOT NULL,
    [sha256Hash] CHAR(64) NOT NULL,
    [identifierMasked] NVARCHAR(40),
    [issueDate] DATE,
    [expiryDate] DATE,
    [verificationStatus] NVARCHAR(24) NOT NULL CONSTRAINT [PlatformDocument_verificationStatus_df] DEFAULT 'Uploaded',
    [verifiedByUserId] INT,
    [verifiedAt] DATETIME2,
    [verificationRemark] NVARCHAR(500),
    [rejectionReasonCode] NVARCHAR(30),
    [scanStatus] NVARCHAR(12) NOT NULL CONSTRAINT [PlatformDocument_scanStatus_df] DEFAULT 'Skipped',
    [uploadedByUserId] INT,
    [uploadedAt] DATETIME2 NOT NULL CONSTRAINT [PlatformDocument_uploadedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PlatformDocument_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PlatformDocument_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PlatformDocument_companyId_documentRef_key] UNIQUE NONCLUSTERED ([companyId] ASC,[documentRef] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PlatformDocumentType] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [category] NVARCHAR(30) NOT NULL,
    [appliesToEntity] NVARCHAR(20) NOT NULL,
    [documentClass] NVARCHAR(12) NOT NULL CONSTRAINT [PlatformDocumentType_documentClass_df] DEFAULT 'INTERNAL',
    [mandatoryFlag] BIT NOT NULL CONSTRAINT [PlatformDocumentType_mandatoryFlag_df] DEFAULT 0,
    [mandatoryFromStage] NVARCHAR(30),
    [applicableDepartment] NVARCHAR(200),
    [applicableDesignation] NVARCHAR(200),
    [applicableGrade] NVARCHAR(200),
    [applicableEmploymentType] NVARCHAR(200),
    [applicableLocation] NVARCHAR(200),
    [verificationRequired] BIT NOT NULL CONSTRAINT [PlatformDocumentType_verificationRequired_df] DEFAULT 1,
    [verifierRole] NVARCHAR(30),
    [expiryRequired] BIT NOT NULL CONSTRAINT [PlatformDocumentType_expiryRequired_df] DEFAULT 0,
    [expiryAlertOffsets] NVARCHAR(60),
    [allowedFileTypes] NVARCHAR(100) NOT NULL CONSTRAINT [PlatformDocumentType_allowedFileTypes_df] DEFAULT 'pdf,jpg,png',
    [maxFileSizeMb] INT NOT NULL CONSTRAINT [PlatformDocumentType_maxFileSizeMb_df] DEFAULT 5,
    [maxFileCount] INT NOT NULL CONSTRAINT [PlatformDocumentType_maxFileCount_df] DEFAULT 1,
    [retentionYears] INT NOT NULL CONSTRAINT [PlatformDocumentType_retentionYears_df] DEFAULT 8,
    [isActive] BIT NOT NULL CONSTRAINT [PlatformDocumentType_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PlatformDocumentType_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [businessCategory] NVARCHAR(30) NOT NULL CONSTRAINT [PlatformDocumentType_businessCategory_df] DEFAULT 'EMPLOYEE',
    [uploadMode] NVARCHAR(40) NOT NULL CONSTRAINT [PlatformDocumentType_uploadMode_df] DEFAULT 'EMPLOYEE_WITH_HR_VERIFICATION',
    CONSTRAINT [PlatformDocumentType_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PlatformDocumentType_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PmsIncentive] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [companyPercent] DECIMAL(5,2) NOT NULL CONSTRAINT [PmsIncentive_companyPercent_df] DEFAULT 0,
    [managerPercent] DECIMAL(5,2) NOT NULL CONSTRAINT [PmsIncentive_managerPercent_df] DEFAULT 0,
    [totalPercent] DECIMAL(5,2) NOT NULL CONSTRAINT [PmsIncentive_totalPercent_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PmsIncentive_status_df] DEFAULT 'draft',
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [hrActionByUserId] INT,
    [hrActionAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PmsIncentive_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [configId] INT,
    [financialYear] NVARCHAR(10),
    [calculationBasis] NVARCHAR(30),
    [salaryComponentId] INT,
    [incentiveType] NVARCHAR(20) NOT NULL CONSTRAINT [PmsIncentive_incentiveType_df] DEFAULT 'percentage',
    [basisAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_basisAmount_df] DEFAULT 0,
    [companyValue] DECIMAL(18,2),
    [individualValue] DECIMAL(18,2),
    [companyAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_companyAmount_df] DEFAULT 0,
    [individualAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_individualAmount_df] DEFAULT 0,
    [overallAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_overallAmount_df] DEFAULT 0,
    [supportingFileName] NVARCHAR(200),
    [supportingFilePath] NVARCHAR(500),
    [remarks] NVARCHAR(500),
    [performanceIncentive] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_performanceIncentive_df] DEFAULT 0,
    [monthDays] INT NOT NULL CONSTRAINT [PmsIncentive_monthDays_df] DEFAULT 0,
    [presentDays] DECIMAL(5,2) NOT NULL CONSTRAINT [PmsIncentive_presentDays_df] DEFAULT 0,
    [incentiveMoney] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_incentiveMoney_df] DEFAULT 0,
    [incentiveEarn] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_incentiveEarn_df] DEFAULT 0,
    [employeeEsi] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_employeeEsi_df] DEFAULT 0,
    [employerEsi] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_employerEsi_df] DEFAULT 0,
    [pmsNet] DECIMAL(18,2) NOT NULL CONSTRAINT [PmsIncentive_pmsNet_df] DEFAULT 0,
    CONSTRAINT [PmsIncentive_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PmsIncentive_employeeId_year_month_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[year] ASC,[month] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[PmsIncentiveConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [financialYear] NVARCHAR(10) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2 NOT NULL,
    [calculationBasis] NVARCHAR(30) NOT NULL CONSTRAINT [PmsIncentiveConfig_calculationBasis_df] DEFAULT 'basic',
    [salaryComponentId] INT,
    [incentiveType] NVARCHAR(20) NOT NULL CONSTRAINT [PmsIncentiveConfig_incentiveType_df] DEFAULT 'percentage',
    [companyPercent] DECIMAL(5,2) NOT NULL CONSTRAINT [PmsIncentiveConfig_companyPercent_df] DEFAULT 0,
    [companyValue] DECIMAL(18,2),
    [targetIncentiveAmount] DECIMAL(18,2),
    [remarks] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [PmsIncentiveConfig_status_df] DEFAULT 'active',
    [createdByUserId] INT,
    [updatedByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PmsIncentiveConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [PmsIncentiveConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [PmsIncentiveConfig_companyId_financialYear_key] UNIQUE NONCLUSTERED ([companyId] ASC,[financialYear] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ProfessionalTaxSlab] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [minSalary] DECIMAL(18,2) NOT NULL,
    [maxSalary] DECIMAL(18,2),
    [monthlyAmount] DECIMAL(18,2) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [ProfessionalTaxSlab_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ProfessionalTaxSlab_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ProfessionalTaxSlab_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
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
    CONSTRAINT [Project_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Project_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ProjectAssignment] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [projectId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [contributionPercent] DECIMAL(5,2) NOT NULL,
    [effectiveFrom] DATE NOT NULL,
    [effectiveTo] DATE,
    [batchName] NVARCHAR(100),
    [remarks] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ProjectAssignment_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ProjectAssignment_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ProjectAssignment_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[QuestionBank] (
    [id] INT NOT NULL CONSTRAINT [df_QuestionBank_id] DEFAULT NEXT VALUE FOR [dbo].[seq_QuestionBank],
    [companyId] INT NOT NULL,
    [groupId] INT,
    [question] NVARCHAR(1000) NOT NULL,
    [questionType] NVARCHAR(20),
    [options] NVARCHAR(max),
    [correctAnswer] NVARCHAR(500),
    [maxScore] INT NOT NULL,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [QuestionBank_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [difficulty] NVARCHAR(20),
    [explanation] NVARCHAR(1000),
    [competencyId] INT,
    [skillId] INT,
    [proficiencyLevelId] INT,
    [category] NVARCHAR(100),
    [topic] NVARCHAR(200),
    CONSTRAINT [QuestionBank_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[QuestionBankGroup] (
    [id] INT NOT NULL CONSTRAINT [df_QuestionBankGroup_id] DEFAULT NEXT VALUE FOR [dbo].[seq_QuestionBankGroup],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [QuestionBankGroup_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [passMark] FLOAT(53),
    [durationMinutes] INT,
    [randomQuestions] BIT NOT NULL CONSTRAINT [QuestionBankGroup_randomQuestions_df] DEFAULT 0,
    [negativeMarking] BIT NOT NULL CONSTRAINT [QuestionBankGroup_negativeMarking_df] DEFAULT 0,
    [competencyId] INT,
    [gradeId] INT,
    [skillId] INT,
    [proficiencyLevelId] INT,
    [trainingProgramId] INT,
    CONSTRAINT [QuestionBankGroup_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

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
    CONSTRAINT [RatingScale_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [RatingScale_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[RecruitmentApplicant] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [applicationNo] NVARCHAR(40) NOT NULL,
    [applicantDate] DATE NOT NULL CONSTRAINT [RecruitmentApplicant_applicantDate_df] DEFAULT CURRENT_TIMESTAMP,
    [title] NVARCHAR(10),
    [firstName] NVARCHAR(100) NOT NULL,
    [lastName] NVARCHAR(100) NOT NULL,
    [mobile] NVARCHAR(20) NOT NULL,
    [email] NVARCHAR(100) NOT NULL,
    [dateOfBirth] DATE,
    [aadhaarLast4] NVARCHAR(4),
    [departmentId] INT,
    [designationId] INT,
    [jobPostingId] INT,
    [source] NVARCHAR(100),
    [referenceComments] NVARCHAR(500),
    [expectedSalary] DECIMAL(18,2),
    [noticePeriod] NVARCHAR(50),
    [availableJoinDate] DATE,
    [proposedSalary] DECIMAL(18,2),
    [joiningDate] DATE,
    [offerNo] NVARCHAR(50),
    [status] NVARCHAR(24) NOT NULL CONSTRAINT [RecruitmentApplicant_status_df] DEFAULT 'REGISTERED',
    [employeeId] INT,
    [recruiterRemarks] NVARCHAR(1000),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentApplicant_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentApplicant_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [resumePath] NVARCHAR(255),
    [resumeFileName] NVARCHAR(255),
    CONSTRAINT [RecruitmentApplicant_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [RecruitmentApplicant_companyId_applicationNo_key] UNIQUE NONCLUSTERED ([companyId] ASC,[applicationNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[RecruitmentApplicationSequence] (
    [companyId] INT NOT NULL,
    [year] INT NOT NULL,
    [lastNumber] INT NOT NULL,
    CONSTRAINT [RecruitmentApplicationSequence_pkey] PRIMARY KEY CLUSTERED ([companyId] ASC,[year] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[RecruitmentApproval] (
    [id] INT NOT NULL IDENTITY(1,1),
    [entityType] NVARCHAR(30) NOT NULL,
    [entityId] INT NOT NULL,
    [round] INT NOT NULL CONSTRAINT [RecruitmentApproval_round_df] DEFAULT 1,
    [process] NVARCHAR(30) NOT NULL,
    [matrixId] INT,
    [approvalLevel] INT NOT NULL,
    [sequence] INT NOT NULL CONSTRAINT [RecruitmentApproval_sequence_df] DEFAULT 0,
    [approverType] NVARCHAR(30) NOT NULL,
    [approverId] INT,
    [mandatory] BIT NOT NULL CONSTRAINT [RecruitmentApproval_mandatory_df] DEFAULT 1,
    [escalationDays] INT,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [RecruitmentApproval_status_df] DEFAULT 'Pending',
    [dueAt] DATETIME2,
    [decidedByUserId] INT,
    [decidedAt] DATETIME2,
    [remarks] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentApproval_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RecruitmentApproval_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[RecruitmentApprovalMatrix] (
    [id] INT NOT NULL IDENTITY(1,1),
    [matrixCode] NVARCHAR(20) NOT NULL,
    [process] NVARCHAR(30) NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [employmentType] NVARCHAR(30),
    [minSalary] DECIMAL(18,2),
    [maxSalary] DECIMAL(18,2),
    [approvalLevel] INT NOT NULL,
    [approverType] NVARCHAR(30) NOT NULL,
    [approverId] INT,
    [mandatory] BIT NOT NULL CONSTRAINT [RecruitmentApprovalMatrix_mandatory_df] DEFAULT 1,
    [sequence] INT NOT NULL,
    [escalationDays] INT,
    [isActive] BIT NOT NULL CONSTRAINT [RecruitmentApprovalMatrix_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentApprovalMatrix_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [RecruitmentApprovalMatrix_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [RecruitmentApprovalMatrix_matrixCode_key] UNIQUE NONCLUSTERED ([matrixCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[RecruitmentReminderLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [kind] NVARCHAR(40) NOT NULL,
    [entityType] NVARCHAR(30) NOT NULL,
    [entityId] INT NOT NULL,
    [forDate] DATE NOT NULL,
    [sentAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentReminderLog_sentAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RecruitmentReminderLog_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [RecruitmentReminderLog_kind_entityId_forDate_key] UNIQUE NONCLUSTERED ([kind] ASC,[entityId] ASC,[forDate] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[RecruitmentStatus] (
    [id] INT NOT NULL IDENTITY(1,1),
    [statusCode] NVARCHAR(40) NOT NULL,
    [statusName] NVARCHAR(80) NOT NULL,
    [description] NVARCHAR(500),
    [sequence] INT NOT NULL,
    [stageCategory] NVARCHAR(30) NOT NULL,
    [isTerminal] BIT NOT NULL CONSTRAINT [RecruitmentStatus_isTerminal_df] DEFAULT 0,
    [color] NVARCHAR(20),
    [isActive] BIT NOT NULL CONSTRAINT [RecruitmentStatus_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecruitmentStatus_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [RecruitmentStatus_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [RecruitmentStatus_statusCode_key] UNIQUE NONCLUSTERED ([statusCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Role] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Role_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Role_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [companyId] INT NOT NULL,
    [essServicesEnabled] BIT NOT NULL CONSTRAINT [Role_essServicesEnabled_df] DEFAULT 1,
    [essServicesHidden] NVARCHAR(max),
    CONSTRAINT [Role_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Role_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[RolePermission] (
    [id] INT NOT NULL IDENTITY(1,1),
    [roleId] INT NOT NULL,
    [permissionId] INT NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RolePermission_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RolePermission_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [RolePermission_roleId_permissionId_key] UNIQUE NONCLUSTERED ([roleId] ASC,[permissionId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[RoundingConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [roundingMode] NVARCHAR(20) NOT NULL CONSTRAINT [RoundingConfig_roundingMode_df] DEFAULT 'NEAREST_1',
    [applyTo] NVARCHAR(20) NOT NULL CONSTRAINT [RoundingConfig_applyTo_df] DEFAULT 'NET_ONLY',
    [showRoundOff] BIT NOT NULL CONSTRAINT [RoundingConfig_showRoundOff_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_RoundingConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [RoundingConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [RoundingConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SalaryArrear] (
    [id] INT NOT NULL IDENTITY(1,1),
    [salaryRevisionRequestId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [companyId] INT NOT NULL,
    [oldGross] DECIMAL(18,2) NOT NULL,
    [revisedGross] DECIMAL(18,2) NOT NULL,
    [arrearFromYear] INT NOT NULL,
    [arrearFromMonth] INT NOT NULL,
    [arrearToYear] INT NOT NULL,
    [arrearToMonth] INT NOT NULL,
    [grossArrearTotal] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryArrear_grossArrearTotal_df] DEFAULT 0,
    [pfArrearTotal] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryArrear_pfArrearTotal_df] DEFAULT 0,
    [esiArrearTotal] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryArrear_esiArrearTotal_df] DEFAULT 0,
    [netArrearTotal] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryArrear_netArrearTotal_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [SalaryArrear_status_df] DEFAULT 'CALCULATED',
    [calculatedAt] DATETIME2 NOT NULL CONSTRAINT [SalaryArrear_calculatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [appliedPayrollRunId] INT,
    [appliedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SalaryArrear_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [SalaryArrear_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SalaryArrear_salaryRevisionRequestId_key] UNIQUE NONCLUSTERED ([salaryRevisionRequestId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SalaryArrearMonth] (
    [id] INT NOT NULL IDENTITY(1,1),
    [salaryArrearId] INT NOT NULL,
    [year] INT NOT NULL,
    [month] INT NOT NULL,
    [oldGross] DECIMAL(18,2) NOT NULL,
    [revisedGross] DECIMAL(18,2) NOT NULL,
    [grossDifference] DECIMAL(18,2) NOT NULL,
    [pfArrear] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryArrearMonth_pfArrear_df] DEFAULT 0,
    [esiArrear] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryArrearMonth_esiArrear_df] DEFAULT 0,
    [netArrear] DECIMAL(18,2) NOT NULL,
    CONSTRAINT [SalaryArrearMonth_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SalaryArrearMonth_salaryArrearId_year_month_key] UNIQUE NONCLUSTERED ([salaryArrearId] ASC,[year] ASC,[month] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SalaryComponent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [type] NVARCHAR(30) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [SalaryComponent_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SalaryComponent_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [companyId] INT NOT NULL,
    [isSystemDefined] BIT NOT NULL CONSTRAINT [SalaryComponent_isSystemDefined_df] DEFAULT 0,
    [includeInGratuity] BIT NOT NULL CONSTRAINT [SalaryComponent_includeInGratuity_df] DEFAULT 0,
    [includeInEsi] BIT NOT NULL CONSTRAINT [SalaryComponent_includeInEsi_df] DEFAULT 0,
    [includeInPf] BIT NOT NULL CONSTRAINT [SalaryComponent_includeInPf_df] DEFAULT 0,
    [includeInGross] BIT NOT NULL CONSTRAINT [SalaryComponent_includeInGross_df] DEFAULT 1,
    [grossTier] NVARCHAR(20) NOT NULL CONSTRAINT [SalaryComponent_grossTier_df] DEFAULT 'ADDITIONAL',
    [fnfPayable] BIT NOT NULL CONSTRAINT [DF_SalaryComponent_fnfPayable] DEFAULT 1,
    [fnfProration] NVARCHAR(20) NOT NULL CONSTRAINT [DF_SalaryComponent_fnfProration] DEFAULT 'PRO_RATA',
    [fnfTaxable] BIT NOT NULL CONSTRAINT [DF_SalaryComponent_fnfTaxable] DEFAULT 1,
    [glCode] NVARCHAR(30),
    [glName] NVARCHAR(150),
    CONSTRAINT [SalaryComponent_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SalaryComponent_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SalaryRevisionComponent] (
    [id] INT NOT NULL IDENTITY(1,1),
    [salaryRevisionRequestId] INT NOT NULL,
    [salaryComponentId] INT NOT NULL,
    [currentAmount] DECIMAL(18,2) NOT NULL,
    [revisedAmount] DECIMAL(18,2) NOT NULL,
    CONSTRAINT [SalaryRevisionComponent_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SalaryRevisionComponent_salaryRevisionRequestId_salaryComponentId_key] UNIQUE NONCLUSTERED ([salaryRevisionRequestId] ASC,[salaryComponentId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SalaryRevisionRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [revisionType] NVARCHAR(30) NOT NULL,
    [revisionMethod] NVARCHAR(20) NOT NULL,
    [currentGross] DECIMAL(18,2) NOT NULL,
    [incrementPercent] DECIMAL(7,2),
    [incrementAmount] DECIMAL(18,2),
    [revisedGross] DECIMAL(18,2) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [SalaryRevisionRequest_status_df] DEFAULT 'DRAFT',
    [holdReason] NVARCHAR(500),
    [rejectReason] NVARCHAR(500),
    [remarks] NVARCHAR(500),
    [appliedRevisionId] INT,
    [createdByUserId] INT,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SalaryRevisionRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [managerRejectReason] NVARCHAR(500),
    [approvalStage] INT,
    [heldFromStatus] NVARCHAR(20),
    CONSTRAINT [SalaryRevisionRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SalaryStructure] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [basic] DECIMAL(18,2) NOT NULL,
    [hra] DECIMAL(18,2) NOT NULL,
    [conveyanceAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryStructure_conveyanceAllowance_df] DEFAULT 0,
    [medicalAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryStructure_medicalAllowance_df] DEFAULT 0,
    [specialAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryStructure_specialAllowance_df] DEFAULT 0,
    [otherAllowance] DECIMAL(18,2) NOT NULL CONSTRAINT [SalaryStructure_otherAllowance_df] DEFAULT 0,
    [pfApplicable] BIT NOT NULL CONSTRAINT [SalaryStructure_pfApplicable_df] DEFAULT 1,
    [esiApplicable] BIT NOT NULL CONSTRAINT [SalaryStructure_esiApplicable_df] DEFAULT 0,
    [monthlyCtc] DECIMAL(18,2) NOT NULL,
    [annualCtc] DECIMAL(18,2) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SalaryStructure_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [SalaryStructure_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ShiftAssignmentOverride] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [shiftMasterId] INT NOT NULL,
    [reason] NVARCHAR(500),
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ShiftAssignmentOverride_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ShiftAssignmentOverride_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ShiftAssignmentOverride_employeeId_date_key] UNIQUE NONCLUSTERED ([employeeId] ASC,[date] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ShiftChangeNotification] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [date] DATE NOT NULL,
    [oldShiftMasterId] INT,
    [newShiftMasterId] INT NOT NULL,
    [reason] NVARCHAR(500),
    [isRead] BIT NOT NULL CONSTRAINT [ShiftChangeNotification_isRead_df] DEFAULT 0,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ShiftChangeNotification_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ShiftChangeNotification_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ShiftChangeRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [requestedDate] DATE NOT NULL,
    [currentShiftMasterId] INT,
    [requestedShiftMasterId] INT NOT NULL,
    [reason] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [ShiftChangeRequest_status_df] DEFAULT 'pending',
    [currentStageOrder] INT NOT NULL CONSTRAINT [ShiftChangeRequest_currentStageOrder_df] DEFAULT 1,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [rejectedByUserId] INT,
    [rejectedAt] DATETIME2,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ShiftChangeRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ShiftChangeRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ShiftMaster] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [startTime] NVARCHAR(8) NOT NULL,
    [endTime] NVARCHAR(8) NOT NULL,
    [graceMinutes] INT NOT NULL CONSTRAINT [ShiftMaster_graceMinutes_df] DEFAULT 0,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [ShiftMaster_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ShiftMaster_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [nightAllowed] BIT NOT NULL CONSTRAINT [ShiftMaster_nightAllowed_df] DEFAULT 0,
    [bufferMinutes] INT NOT NULL CONSTRAINT [ShiftMaster_bufferMinutes_df] DEFAULT 0,
    [snacksAllowed] BIT NOT NULL CONSTRAINT [ShiftMaster_snacksAllowed_df] DEFAULT 0,
    [mealsAllowed] BIT NOT NULL CONSTRAINT [ShiftMaster_mealsAllowed_df] DEFAULT 0,
    [snacksMealsDurationMinutes] INT,
    [breakMinutes] INT NOT NULL CONSTRAINT [ShiftMaster_breakMinutes_df] DEFAULT 0,
    [nightAllowanceAmount] DECIMAL(18,2),
    [nightAllowanceFromHour] INT,
    [snacksAllowanceAmount] DECIMAL(18,2),
    [foodAllowanceAmount] DECIMAL(18,2),
    [mealsAllowanceAmount] DECIMAL(18,2),
    [punchToleranceMinutes] INT NOT NULL CONSTRAINT [ShiftMaster_punchToleranceMinutes_df] DEFAULT 180,
    CONSTRAINT [ShiftMaster_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ShiftMaster_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ShiftRotationPlan] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [anchorDate] DATE NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [ShiftRotationPlan_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ShiftRotationPlan_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [ShiftRotationPlan_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ShiftRotationPlan_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[ShiftRotationSlot] (
    [id] INT NOT NULL IDENTITY(1,1),
    [shiftRotationPlanId] INT NOT NULL,
    [sequenceOrder] INT NOT NULL,
    [shiftMasterId] INT NOT NULL,
    CONSTRAINT [ShiftRotationSlot_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [ShiftRotationSlot_shiftRotationPlanId_sequenceOrder_key] UNIQUE NONCLUSTERED ([shiftRotationPlanId] ASC,[sequenceOrder] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Site] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [address] NVARCHAR(500),
    [city] NVARCHAR(100),
    [state] NVARCHAR(100),
    [pinCode] NVARCHAR(10),
    [isActive] BIT NOT NULL CONSTRAINT [Site_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Site_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [unitId] INT,
    [latitude] DECIMAL(9,6),
    [longitude] DECIMAL(9,6),
    [radiusMeters] INT,
    CONSTRAINT [Site_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Site_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SiteVisitLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [siteId] INT NOT NULL,
    [purpose] NVARCHAR(300) NOT NULL,
    [outcome] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DF__SiteVisit__statu__39251148] DEFAULT 'CHECKED_IN',
    [checkInTime] DATETIME2 NOT NULL CONSTRAINT [DF__SiteVisit__check__3A193581] DEFAULT CURRENT_TIMESTAMP,
    [checkInLat] DECIMAL(9,6) NOT NULL,
    [checkInLon] DECIMAL(9,6) NOT NULL,
    [checkOutTime] DATETIME2,
    [checkOutLat] DECIMAL(9,6),
    [checkOutLon] DECIMAL(9,6),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF__SiteVisit__creat__3B0D59BA] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DF__SiteVisit__updat__3C017DF3] DEFAULT CURRENT_TIMESTAMP,
    [checkInPhoto] NVARCHAR(max),
    [checkOutPhoto] NVARCHAR(max),
    CONSTRAINT [PK_SiteVisitLog] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Skill] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20),
    [name] NVARCHAR(100) NOT NULL,
    [category] NVARCHAR(50),
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Skill_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Skill_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [Skill_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SkillLevel] (
    [id] INT NOT NULL CONSTRAINT [df_SkillLevel_id] DEFAULT NEXT VALUE FOR [dbo].[seq_SkillLevel],
    [companyId] INT NOT NULL,
    [levelNumber] INT NOT NULL,
    [name] NVARCHAR(50) NOT NULL,
    [description] NVARCHAR(500),
    [color] NVARCHAR(7),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SkillLevel_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [SkillLevel_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SkillLevel_companyId_levelNumber_key] UNIQUE NONCLUSTERED ([companyId] ASC,[levelNumber] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SkillRequirement] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [skillId] INT NOT NULL,
    [departmentId] INT,
    [designationId] INT,
    [gradeId] INT,
    [requiredLevelId] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [SkillRequirement_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SkillRequirement_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [jobRole] NVARCHAR(100),
    CONSTRAINT [SkillRequirement_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SlaConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [stageCode] NVARCHAR(40) NOT NULL,
    [stageName] NVARCHAR(100) NOT NULL,
    [slaDays] INT NOT NULL,
    [escalationRole] NVARCHAR(100),
    [isActive] BIT NOT NULL CONSTRAINT [SlaConfig_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SlaConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [SlaConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SlaConfig_stageCode_key] UNIQUE NONCLUSTERED ([stageCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SourcingChannel] (
    [id] INT NOT NULL IDENTITY(1,1),
    [channelCode] NVARCHAR(20) NOT NULL,
    [channelName] NVARCHAR(100) NOT NULL,
    [channelType] NVARCHAR(30) NOT NULL,
    [notes] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [SourcingChannel_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SourcingChannel_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [SourcingChannel_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SourcingChannel_channelCode_key] UNIQUE NONCLUSTERED ([channelCode] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[StatePtConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [state] NVARCHAR(50) NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [slabCode] NVARCHAR(20) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [StatePtConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_StatePtConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [StatePtConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [StatePtConfig_companyId_state_effectiveFrom_key] UNIQUE NONCLUSTERED ([companyId] ASC,[state] ASC,[effectiveFrom] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SubCategory] (
    [id] INT NOT NULL IDENTITY(1,1),
    [name] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [SubCategory_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SubCategory_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [SubCategory_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [code] NVARCHAR(20) NOT NULL,
    [description] NVARCHAR(500),
    CONSTRAINT [SubCategory_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SubCategory_code_key] UNIQUE NONCLUSTERED ([code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[SubDepartment] (
    [id] INT NOT NULL IDENTITY(1,1),
    [departmentId] INT NOT NULL,
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [SubDepartment_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SubDepartment_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [sanctionedHeadcount] INT,
    CONSTRAINT [SubDepartment_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [SubDepartment_departmentId_code_key] UNIQUE NONCLUSTERED ([departmentId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TdsInvestmentDeclaration] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [companyId] INT NOT NULL,
    [financialYear] INT NOT NULL,
    [regime] NVARCHAR(20) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_regime_df] DEFAULT 'NEW',
    [section80C] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_section80C_df] DEFAULT 0,
    [section80D] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_section80D_df] DEFAULT 0,
    [section80CCD] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_section80CCD_df] DEFAULT 0,
    [section80G] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_section80G_df] DEFAULT 0,
    [section80E] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_section80E_df] DEFAULT 0,
    [section80TTA] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_section80TTA_df] DEFAULT 0,
    [otherDeductions] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_otherDeductions_df] DEFAULT 0,
    [hraExemption] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_hraExemption_df] DEFAULT 0,
    [otherIncome] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_otherIncome_df] DEFAULT 0,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [TdsInvestmentDeclaration_status_df] DEFAULT 'pending_hr',
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [remarks] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_TdsInvestmentDeclaration_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TdsInvestmentDeclaration_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TdsInvestmentProof] (
    [id] INT NOT NULL IDENTITY(1,1),
    [declarationId] INT NOT NULL,
    [section] NVARCHAR(20) NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [description] NVARCHAR(500),
    [documentUrl] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [TdsInvestmentProof_status_df] DEFAULT 'pending',
    [verifiedByUserId] INT,
    [verifiedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_TdsInvestmentProof_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TdsInvestmentProof_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TdsRegimeConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [defaultRegime] NVARCHAR(20) NOT NULL CONSTRAINT [TdsRegimeConfig_defaultRegime_df] DEFAULT 'NEW',
    [financialYearStart] INT NOT NULL CONSTRAINT [TdsRegimeConfig_financialYearStart_df] DEFAULT 4,
    [cessRate] DECIMAL(5,2) NOT NULL CONSTRAINT [TdsRegimeConfig_cessRate_df] DEFAULT 4,
    [surchargeThreshold] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsRegimeConfig_surchargeThreshold_df] DEFAULT 5000000,
    [surchargeRate] DECIMAL(5,2) NOT NULL CONSTRAINT [TdsRegimeConfig_surchargeRate_df] DEFAULT 10,
    [rebateUptoIncome] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsRegimeConfig_rebateUptoIncome_df] DEFAULT 500000,
    [rebateAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsRegimeConfig_rebateAmount_df] DEFAULT 12500,
    [standardDeduction] DECIMAL(18,2) NOT NULL CONSTRAINT [TdsRegimeConfig_standardDeduction_df] DEFAULT 50000,
    [isActive] BIT NOT NULL CONSTRAINT [TdsRegimeConfig_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF_TdsRegimeConfig_createdAt] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TdsRegimeConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [TdsRegimeConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TDSSlab] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [minSalary] DECIMAL(18,2) NOT NULL,
    [maxSalary] DECIMAL(18,2),
    [ratePercent] DECIMAL(5,2) NOT NULL,
    [effectiveFrom] DATETIME2 NOT NULL,
    [effectiveTo] DATETIME2,
    [isActive] BIT NOT NULL CONSTRAINT [TDSSlab_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TDSSlab_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TDSSlab_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Trainer] (
    [id] INT NOT NULL CONSTRAINT [df_Trainer_id] DEFAULT NEXT VALUE FOR [dbo].[seq_Trainer],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [email] NVARCHAR(100),
    [phone] NVARCHAR(20),
    [isExternal] BIT NOT NULL,
    [vendor] NVARCHAR(100),
    [commercialRate] DECIMAL(18,2),
    [contractDetails] NVARCHAR(500),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Trainer_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [employeeId] INT,
    [expertise] NVARCHAR(300),
    [certifications] NVARCHAR(500),
    [rating] DECIMAL(3,1),
    [experienceYears] FLOAT(53),
    CONSTRAINT [Trainer_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingAttendance] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingAttendance_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingAttendance],
    [companyId] INT NOT NULL,
    [trainingScheduleId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [status] NVARCHAR(20) NOT NULL,
    [attendedDuration] DECIMAL(8,2),
    [scheduledDuration] DECIMAL(8,2),
    [attendancePercent] DECIMAL(5,2),
    [markedByUserId] INT,
    [markedAt] DATETIME2,
    [remarks] NVARCHAR(500),
    [nominationId] INT,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingAttendance_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingAttendance_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingBudget] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingBudget_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingBudget],
    [companyId] INT NOT NULL,
    [year] NVARCHAR(9) NOT NULL,
    [departmentId] INT,
    [allocatedAmount] DECIMAL(18,2) NOT NULL,
    [utilizedAmount] DECIMAL(18,2) NOT NULL,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingBudget_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [locationId] INT,
    [category] NVARCHAR(50),
    [approvedAmount] DECIMAL(18,2),
    CONSTRAINT [TrainingBudget_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingCertificate] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingCertificate_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingCertificate],
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [trainingScheduleId] INT,
    [trainingProgramId] INT,
    [certificateNumber] NVARCHAR(50) NOT NULL,
    [issueDate] DATE,
    [expiryDate] DATE,
    [filePath] NVARCHAR(500),
    [issuedByUserId] INT,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingCertificate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingCertificate_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingChecklist] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingChecklist_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingChecklist],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [checklistType] NVARCHAR(30) NOT NULL,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingChecklist_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingChecklist_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingChecklistItem] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingChecklistItem_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingChecklistItem],
    [checklistId] INT NOT NULL,
    [label] NVARCHAR(300) NOT NULL,
    [sortOrder] INT NOT NULL,
    [isMandatory] BIT NOT NULL,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingChecklistItem_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingChecklistItem_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingCostItem] (
    [id] INT NOT NULL CONSTRAINT [TrainingCostItem_id_df] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingCostItem],
    [companyId] INT NOT NULL,
    [trainingScheduleId] INT,
    [externalTrainingId] INT,
    [head] NVARCHAR(30) NOT NULL,
    [amount] DECIMAL(18,2) NOT NULL,
    [description] NVARCHAR(300),
    [isActive] BIT NOT NULL CONSTRAINT [TrainingCostItem_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingCostItem_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingCostItem_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingDocument] (
    [id] INT NOT NULL CONSTRAINT [TrainingDocument_id_df] DEFAULT NEXT VALUE FOR [dbo].[TrainingDocument_seq],
    [companyId] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [docType] NVARCHAR(30) NOT NULL CONSTRAINT [TrainingDocument_docType_df] DEFAULT 'MATERIAL',
    [filePath] NVARCHAR(500) NOT NULL,
    [fileSize] INT,
    [mimeType] NVARCHAR(100),
    [trainingScheduleId] INT,
    [trainingProgramId] INT,
    [employeeId] INT,
    [uploadedByUserId] INT,
    [remarks] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [TrainingDocument_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingDocument_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [accessRoles] NVARCHAR(500),
    CONSTRAINT [TrainingDocument_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingEffectiveness] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingEffectiveness_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingEffectiveness],
    [companyId] INT NOT NULL,
    [trainingScheduleId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [preScore] FLOAT(53),
    [postScore] FLOAT(53),
    [scoreImprovement] INT,
    [level1Reaction] INT,
    [level2Learning] FLOAT(53),
    [level3Behavior] INT,
    [level4Results] INT,
    [effectivenessRating] NVARCHAR(20),
    [evaluationDate] DATE,
    [remarks] NVARCHAR(500),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingEffectiveness_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [evaluationStage] NVARCHAR(10),
    [applicationOfLearning] INT,
    [behavioralChange] INT,
    [skillImprovement] INT,
    [productivityImprovement] INT,
    [qualityImprovement] INT,
    [additionalTrainingRequired] BIT NOT NULL CONSTRAINT [TrainingEffectiveness_additionalTrainingRequired_df] DEFAULT 0,
    [trainingOutcome] NVARCHAR(500),
    [roiImpact] NVARCHAR(500),
    [recommendation] NVARCHAR(500),
    [followUpRequired] BIT NOT NULL CONSTRAINT [TrainingEffectiveness_followUpRequired_df] DEFAULT 0,
    CONSTRAINT [TrainingEffectiveness_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [TrainingEffectiveness_companyId_trainingScheduleId_employeeId_evaluationStage_key] UNIQUE NONCLUSTERED ([companyId] ASC,[trainingScheduleId] ASC,[employeeId] ASC,[evaluationStage] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingFeedback] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingFeedback_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingFeedback],
    [companyId] INT NOT NULL,
    [trainingScheduleId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [trainerRating] INT,
    [contentRating] INT,
    [venueRating] INT,
    [overallRating] INT,
    [comments] NVARCHAR(1000),
    [submittedAt] DATETIME2 NOT NULL CONSTRAINT [TrainingFeedback_submittedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingFeedback_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [materialRating] INT,
    [durationRating] INT,
    [relevanceRating] INT,
    [learningOutcomeRating] INT,
    CONSTRAINT [TrainingFeedback_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingHistory] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingHistory_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingHistory],
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [trainingScheduleId] INT,
    [trainingProgramId] INT,
    [programName] NVARCHAR(200) NOT NULL,
    [competencyId] INT,
    [scheduledDate] DATE,
    [method] NVARCHAR(50),
    [attendanceStatus] NVARCHAR(20),
    [attendancePercent] DECIMAL(5,2),
    [score] DECIMAL(8,2),
    [result] NVARCHAR(20),
    [certificateNumber] NVARCHAR(50),
    [certifiedDate] DATE,
    [trainerId] INT,
    [venueId] INT,
    [status] NVARCHAR(20) NOT NULL,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingHistory_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [duration] DECIMAL(8,2),
    [cost] DECIMAL(18,2),
    [effectivenessRating] NVARCHAR(20),
    CONSTRAINT [TrainingHistory_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingMentor] (
    [id] INT NOT NULL CONSTRAINT [TrainingMentor_id_df] DEFAULT NEXT VALUE FOR [dbo].[TrainingMentor_seq],
    [companyId] INT NOT NULL,
    [employeeId] INT,
    [name] NVARCHAR(100) NOT NULL,
    [email] NVARCHAR(100),
    [phone] NVARCHAR(20),
    [expertise] NVARCHAR(300),
    [role] NVARCHAR(100),
    [assignedToIds] NVARCHAR(max),
    [startDate] DATETIME2,
    [endDate] DATETIME2,
    [expectedOutcome] NVARCHAR(300),
    [notes] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [TrainingMentor_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingMentor_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingMentor_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingMethod] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20),
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [delivery] NVARCHAR(20),
    [mode] NVARCHAR(20),
    [isActive] BIT NOT NULL CONSTRAINT [TrainingMethod_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingMethod_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingMethod_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingNeedRequest] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingNeedRequest_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingNeedRequest],
    [companyId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [competencyId] INT,
    [trainingProgramId] INT,
    [source] NVARCHAR(30),
    [reason] NVARCHAR(500),
    [priority] NVARCHAR(20),
    [status] NVARCHAR(20) NOT NULL,
    [currentStageOrder] INT NOT NULL,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [rejectedByUserId] INT,
    [rejectedAt] DATETIME2,
    [tnaReference] NVARCHAR(100),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingNeedRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [tnaYear] INT,
    [category] NVARCHAR(50),
    [skillId] INT,
    [currentLevelId] INT,
    [requiredLevelId] INT,
    [gapLevel] NVARCHAR(20),
    [businessImpact] NVARCHAR(500),
    [isMandatory] BIT NOT NULL CONSTRAINT [TrainingNeedRequest_isMandatory_df] DEFAULT 0,
    [proposedMethod] NVARCHAR(50),
    [proposedTrainer] NVARCHAR(100),
    [targetDate] DATE,
    [estimatedCost] DECIMAL(18,2),
    [managerRemarks] NVARCHAR(500),
    CONSTRAINT [TrainingNeedRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingNomination] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingNomination_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingNomination],
    [companyId] INT NOT NULL,
    [trainingScheduleId] INT NOT NULL,
    [employeeId] INT NOT NULL,
    [reason] NVARCHAR(200),
    [priority] NVARCHAR(20),
    [nominationDate] DATETIME2 NOT NULL CONSTRAINT [TrainingNomination_nominationDate_df] DEFAULT CURRENT_TIMESTAMP,
    [status] NVARCHAR(20) NOT NULL,
    [currentStageOrder] INT NOT NULL,
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [rejectedByUserId] INT,
    [rejectedAt] DATETIME2,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingNomination_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [managerEmployeeId] INT,
    CONSTRAINT [TrainingNomination_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingPlan] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingPlan_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingPlan],
    [companyId] INT NOT NULL,
    [year] NVARCHAR(9) NOT NULL,
    [departmentId] INT,
    [title] NVARCHAR(200),
    [status] NVARCHAR(20) NOT NULL,
    [totalEstimatedCost] DECIMAL(18,2),
    [totalApprovedBudget] DECIMAL(18,2),
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingPlan_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [currentStageOrder] INT NOT NULL CONSTRAINT [TrainingPlan_currentStageOrder_df] DEFAULT 0,
    [rejectionReason] NVARCHAR(500),
    [rejectedByUserId] INT,
    [rejectedAt] DATETIME2,
    CONSTRAINT [TrainingPlan_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingPlanLine] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingPlanLine_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingPlanLine],
    [companyId] INT NOT NULL,
    [trainingPlanId] INT NOT NULL,
    [competencyId] INT,
    [plannedMonth] INT NOT NULL,
    [trainingProgramId] INT NOT NULL,
    [trainerId] INT,
    [trainingMethod] NVARCHAR(50),
    [duration] DECIMAL(8,2),
    [durationUnit] NVARCHAR(20),
    [participantCount] INT,
    [targetEmployeeIds] NVARCHAR(max),
    [estimatedCost] DECIMAL(18,2),
    [approvedAmount] DECIMAL(18,2),
    [priority] NVARCHAR(20),
    [isMandatory] BIT NOT NULL,
    [expectedOutcome] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL,
    [tnaReference] NVARCHAR(100),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingPlanLine_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [traineeCategory] NVARCHAR(20),
    [mentorType] NVARCHAR(20),
    [mentorEmployeeId] INT,
    [externalMentorName] NVARCHAR(150),
    [trainerType] NVARCHAR(100),
    [targetDepartments] NVARCHAR(500),
    [schedulePeriod] NVARCHAR(20),
    [monthFrom] INT,
    [monthTo] INT,
    [remarks] NVARCHAR(500),
    [postponedTo] DATETIME2,
    CONSTRAINT [TrainingPlanLine_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingPolicy] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingPolicy_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingPolicy],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [minAttendancePercent] FLOAT(53),
    [assessmentRequired] BIT NOT NULL,
    [feedbackRequired] BIT NOT NULL,
    [nominationCutoffDays] INT,
    [externalBudgetCap] DECIMAL(18,2),
    [mandatoryTrainingGraceDays] INT,
    [effectiveFrom] DATE,
    [effectiveTo] DATE,
    [remarks] NVARCHAR(500),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingPolicy_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [policyNumber] NVARCHAR(30),
    [version] NVARCHAR(20),
    [applicableDepartmentId] INT,
    [applicableLocationId] INT,
    [applicableGroup] NVARCHAR(100),
    [approvalStatus] NVARCHAR(20) NOT NULL CONSTRAINT [TrainingPolicy_approvalStatus_df] DEFAULT 'DRAFT',
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [attachmentPath] NVARCHAR(500),
    [reimbursementRules] NVARCHAR(500),
    [cancellationRules] NVARCHAR(500),
    [minTrainingHoursPerYear] FLOAT(53),
    [employeeObligations] NVARCHAR(500),
    [eligibilityRules] NVARCHAR(500),
    [nominationRules] NVARCHAR(500),
    [approvalHierarchy] NVARCHAR(500),
    [externalTrainingRules] NVARCHAR(500),
    [costPolicyRules] NVARCHAR(500),
    [certificationRules] NVARCHAR(500),
    [attendanceRules] NVARCHAR(500),
    [effectivenessRules] NVARCHAR(500),
    [validityRules] NVARCHAR(500),
    [refresherRules] NVARCHAR(500),
    [managerResponsibilities] NVARCHAR(500),
    [hrResponsibilities] NVARCHAR(500),
    CONSTRAINT [TrainingPolicy_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingProgram] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingProgram_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingProgram],
    [companyId] INT NOT NULL,
    [code] NVARCHAR(20),
    [name] NVARCHAR(100) NOT NULL,
    [category] NVARCHAR(50),
    [type] NVARCHAR(50),
    [objective] NVARCHAR(500),
    [learningOutcome] NVARCHAR(500),
    [targetAudience] NVARCHAR(200),
    [method] NVARCHAR(50),
    [duration] DECIMAL(8,2),
    [durationUnit] NVARCHAR(20),
    [assessmentRequired] BIT NOT NULL,
    [certificationRequired] BIT NOT NULL,
    [validityMonths] INT,
    [refresherFrequency] NVARCHAR(50),
    [estimatedCost] DECIMAL(18,2),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingProgram_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [competencyId] INT,
    [skillId] INT,
    [isMandatory] BIT NOT NULL CONSTRAINT [TrainingProgram_isMandatory_df] DEFAULT 0,
    CONSTRAINT [TrainingProgram_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingProvider] (
    [id] INT NOT NULL CONSTRAINT [TrainingProvider_id_df] DEFAULT NEXT VALUE FOR [dbo].[TrainingProvider_seq],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(150) NOT NULL,
    [contactName] NVARCHAR(100),
    [email] NVARCHAR(100),
    [phone] NVARCHAR(20),
    [website] NVARCHAR(200),
    [address] NVARCHAR(300),
    [categories] NVARCHAR(300),
    [rating] DECIMAL(3,1),
    [notes] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [TrainingProvider_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingProvider_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingProvider_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingResource] (
    [id] INT NOT NULL CONSTRAINT [TrainingResource_id_df] DEFAULT NEXT VALUE FOR [dbo].[TrainingResource_seq],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [resourceType] NVARCHAR(50),
    [venueId] INT,
    [serialNumber] NVARCHAR(100),
    [quantity] INT NOT NULL CONSTRAINT [TrainingResource_quantity_df] DEFAULT 1,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [TrainingResource_status_df] DEFAULT 'AVAILABLE',
    [notes] NVARCHAR(300),
    [isActive] BIT NOT NULL CONSTRAINT [TrainingResource_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingResource_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [TrainingResource_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingSchedule] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingSchedule_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingSchedule],
    [companyId] INT NOT NULL,
    [trainingPlanLineId] INT,
    [trainingProgramId] INT NOT NULL,
    [title] NVARCHAR(200),
    [scheduledDate] DATE,
    [startTime] NVARCHAR(8),
    [endTime] NVARCHAR(8),
    [duration] DECIMAL(8,2),
    [durationUnit] NVARCHAR(20),
    [method] NVARCHAR(50),
    [venueId] INT,
    [meetingLink] NVARCHAR(500),
    [trainerId] INT,
    [coTrainerId] INT,
    [coordinator] NVARCHAR(100),
    [maxParticipants] INT,
    [targetDepartmentId] INT,
    [targetEmployeeIds] NVARCHAR(max),
    [status] NVARCHAR(20) NOT NULL,
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingSchedule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [minParticipants] INT,
    [targetGradeId] INT,
    [mentorEmployeeId] INT,
    [materials] NVARCHAR(500),
    [assessmentRequired] BIT NOT NULL CONSTRAINT [TrainingSchedule_assessmentRequired_df] DEFAULT 0,
    [feedbackRequired] BIT NOT NULL CONSTRAINT [TrainingSchedule_feedbackRequired_df] DEFAULT 0,
    [certificationRequired] BIT NOT NULL CONSTRAINT [TrainingSchedule_certificationRequired_df] DEFAULT 0,
    [checklistId] INT,
    [checklistJson] NVARCHAR(max),
    [mentorId] INT,
    [mentorRole] NVARCHAR(100),
    [mentorStartDate] DATE,
    [mentorEndDate] DATE,
    [mentorOutcome] NVARCHAR(300),
    [resourceIds] NVARCHAR(max),
    CONSTRAINT [TrainingSchedule_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[TrainingVenue] (
    [id] INT NOT NULL CONSTRAINT [df_TrainingVenue_id] DEFAULT NEXT VALUE FOR [dbo].[seq_TrainingVenue],
    [companyId] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [capacity] INT,
    [location] NVARCHAR(200),
    [equipment] NVARCHAR(500),
    [isActive] BIT NOT NULL,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TrainingVenue_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [floor] NVARCHAR(50),
    [building] NVARCHAR(100),
    CONSTRAINT [TrainingVenue_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[Unit] (
    [id] INT NOT NULL IDENTITY(1,1),
    [code] NVARCHAR(20) NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [Unit_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Unit_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [companyId] INT NOT NULL,
    [address] NVARCHAR(500),
    [state] NVARCHAR(100),
    [businessUnitId] INT,
    [gstNumber] NVARCHAR(20),
    CONSTRAINT [Unit_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [Unit_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[User] (
    [id] INT NOT NULL IDENTITY(1,1),
    [email] NVARCHAR(100) NOT NULL,
    [passwordHash] NVARCHAR(255) NOT NULL,
    [roleId] INT,
    [isActive] BIT NOT NULL CONSTRAINT [User_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [User_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [companyId] INT,
    [isSuperAdmin] BIT NOT NULL CONSTRAINT [User_isSuperAdmin_df] DEFAULT 0,
    [loginId] NVARCHAR(30),
    [gateId] INT,
    CONSTRAINT [User_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [User_email_key] UNIQUE NONCLUSTERED ([email] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[UserScope] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [userId] INT NOT NULL,
    [scopeType] NVARCHAR(20) NOT NULL,
    [scopeValues] NVARCHAR(2000),
    [treeDepth] NVARCHAR(8),
    [isActive] BIT NOT NULL CONSTRAINT [UserScope_isActive_df] DEFAULT 1,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [UserScope_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [UserScope_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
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
    CONSTRAINT [UtilitySettings_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [UtilitySettings_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorApprovalRule] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorTypeValue] NVARCHAR(100),
    [departmentId] INT,
    [hostEmployeeId] INT,
    [approverEmpId] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [VisitorApprovalRule_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorApprovalRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorApprovalRule_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorAuditLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [entity] NVARCHAR(20) NOT NULL,
    [entityId] INT NOT NULL,
    [action] NVARCHAR(50) NOT NULL,
    [actorUserId] INT,
    [detail] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorAuditLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [VisitorAuditLog_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorDirectoryEntry] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorType] NVARCHAR(100) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [contact] NVARCHAR(200),
    [isActive] BIT NOT NULL CONSTRAINT [VisitorDirectoryEntry_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorDirectoryEntry_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorDirectoryEntry_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [VisitorDirectoryEntry_companyId_visitorType_name_key] UNIQUE NONCLUSTERED ([companyId] ASC,[visitorType] ASC,[name] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorGate] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [VisitorGate_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorGate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorGate_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [VisitorGate_companyId_name_key] UNIQUE NONCLUSTERED ([companyId] ASC,[name] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorGateConfig] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [defaultQrValidMinutes] INT NOT NULL CONSTRAINT [VisitorGateConfig_qrMin_df] DEFAULT 1440,
    [defaultQrMaxScans] INT NOT NULL CONSTRAINT [VisitorGateConfig_maxScans_df] DEFAULT 10,
    [allowEmergencyWalkIn] BIT NOT NULL CONSTRAINT [VisitorGateConfig_walkIn_df] DEFAULT 0,
    [photoRequiredOnCheckIn] BIT NOT NULL CONSTRAINT [VisitorGateConfig_photo_df] DEFAULT 0,
    [overdueEscalationEmpId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorGateConfig_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [earlyCheckInGraceMinutes] INT NOT NULL CONSTRAINT [VisitorGateConfig_earlyCheckInGraceMinutes_df] DEFAULT 0,
    [checkOutGraceMinutes] INT NOT NULL CONSTRAINT [VisitorGateConfig_checkOutGraceMinutes_df] DEFAULT 0,
    [checkoutReminderMinutes] INT NOT NULL CONSTRAINT [VisitorGateConfig_checkoutReminderMinutes_df] DEFAULT 30,
    [financeEmails] NVARCHAR(500),
    CONSTRAINT [VisitorGateConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [VisitorGateConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorGatePass] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [gatePassNo] NVARCHAR(50) NOT NULL,
    [passType] NVARCHAR(20) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [VisitorGatePass_status_df] DEFAULT 'DRAFT',
    [visitorName] NVARCHAR(100) NOT NULL,
    [mobileNo] NVARCHAR(15) NOT NULL,
    [mobilePrefix] NVARCHAR(5) NOT NULL CONSTRAINT [VisitorGatePass_mobilePrefix_df] DEFAULT '+91',
    [visitorTypeValue] NVARCHAR(100),
    [partyName] NVARCHAR(200),
    [email] NVARCHAR(200),
    [address] NVARCHAR(500),
    [visitDate] DATE NOT NULL,
    [validFrom] DATETIME2 NOT NULL,
    [validTo] DATETIME2 NOT NULL,
    [plannedInTime] NVARCHAR(5),
    [plannedOutTime] NVARCHAR(5),
    [personToMeetId] INT NOT NULL,
    [noOfPersons] INT NOT NULL CONSTRAINT [VisitorGatePass_noOfPersons_df] DEFAULT 1,
    [purposeValue] NVARCHAR(100),
    [foodRequired] BIT NOT NULL CONSTRAINT [VisitorGatePass_foodRequired_df] DEFAULT 0,
    [foodCategory] NVARCHAR(50),
    [foodType] NVARCHAR(50),
    [gadgets] NVARCHAR(50),
    [checkInBy] INT,
    [checkInTime] DATETIME2,
    [checkOutBy] INT,
    [checkOutTime] DATETIME2,
    [qrToken] NVARCHAR(64) NOT NULL,
    [qrValidMinutes] INT NOT NULL CONSTRAINT [VisitorGatePass_qrValidMinutes_df] DEFAULT 1440,
    [createdBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorGatePass_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedBy] INT,
    [updatedAt] DATETIME2 NOT NULL,
    [deletedAt] DATETIME2,
    [identityProofType] NVARCHAR(50),
    [identityProofNumber] NVARCHAR(100),
    [vehicleNumber] NVARCHAR(20),
    [vehicleType] NVARCHAR(50),
    [driverName] NVARCHAR(100),
    [driverMobile] NVARCHAR(15),
    [remarks] NVARCHAR(500),
    [approvedBy] INT,
    [approvedAt] DATETIME2,
    [approvalComments] NVARCHAR(500),
    [rejectionReason] NVARCHAR(500),
    [checkInGate] NVARCHAR(50),
    [checkOutGate] NVARCHAR(50),
    [isWalkIn] BIT NOT NULL CONSTRAINT [VisitorGatePass_isWalkIn_df] DEFAULT 0,
    [walkInReason] NVARCHAR(500),
    [qrScanCount] INT NOT NULL CONSTRAINT [VisitorGatePass_qrScanCount_df] DEFAULT 0,
    [qrMaxScans] INT NOT NULL CONSTRAINT [VisitorGatePass_qrMaxScans_df] DEFAULT 10,
    [pendingApproverEmpId] INT,
    [overdueNotifiedAt] DATETIME2,
    [photoUrl] NVARCHAR(500),
    [returnReason] NVARCHAR(500),
    [qrExtensionPending] BIT NOT NULL CONSTRAINT [VisitorGatePass_qrExtensionPending_df] DEFAULT 0,
    [qrExtensionMinutes] INT,
    [qrExtensionRequestedAt] DATETIME2,
    [qrExtensionRequestedBy] INT,
    [checkoutReminderSentAt] DATETIME2,
    [gateId] INT,
    CONSTRAINT [VisitorGatePass_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [VisitorGatePass_companyId_gatePassNo_key] UNIQUE NONCLUSTERED ([companyId] ASC,[gatePassNo] ASC),
    CONSTRAINT [VisitorGatePass_qrToken_key] UNIQUE NONCLUSTERED ([qrToken] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorNotificationLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [event] NVARCHAR(50) NOT NULL,
    [channel] NVARCHAR(20) NOT NULL CONSTRAINT [VisitorNotificationLog_channel_df] DEFAULT 'IN_APP',
    [recipient] NVARCHAR(200) NOT NULL,
    [subject] NVARCHAR(200),
    [body] NVARCHAR(1000),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [VisitorNotificationLog_status_df] DEFAULT 'PENDING',
    [visitorGatePassId] INT,
    [gnrId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DF__VisitorNo__creat__3A379A64] DEFAULT CURRENT_TIMESTAMP,
    [sentAt] DATETIME2,
    [readAt] DATETIME2,
    [error] NVARCHAR(500),
    CONSTRAINT [VisitorNotificationLog_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorScanLog] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorGatePassId] INT,
    [token] NVARCHAR(64),
    [result] NVARCHAR(20) NOT NULL,
    [reason] NVARCHAR(300),
    [gateLocation] NVARCHAR(50),
    [scannedBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorScanLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [VisitorScanLog_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorTypePurpose] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorType] NVARCHAR(100) NOT NULL,
    [label] NVARCHAR(150) NOT NULL,
    [value] NVARCHAR(100) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [VisitorTypePurpose_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdBy] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorTypePurpose_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorTypePurpose_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [VisitorTypePurpose_companyId_visitorType_value_key] UNIQUE NONCLUSTERED ([companyId] ASC,[visitorType] ASC,[value] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[VisitorWatchlist] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [visitorName] NVARCHAR(100),
    [mobileNo] NVARCHAR(15),
    [identityProofNumber] NVARCHAR(100),
    [reason] NVARCHAR(500) NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [VisitorWatchlist_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [VisitorWatchlist_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [VisitorWatchlist_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WfhRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [employeeId] INT NOT NULL,
    [fromDate] DATE NOT NULL,
    [toDate] DATE NOT NULL,
    [reason] NVARCHAR(500) NOT NULL,
    [remarks] NVARCHAR(500),
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [WfhRequest_status_df] DEFAULT 'pending_manager',
    [managerActionByUserId] INT,
    [managerActionAt] DATETIME2,
    [managerRejectionReason] NVARCHAR(500),
    [approvedByUserId] INT,
    [approvedAt] DATETIME2,
    [rejectionReason] NVARCHAR(500),
    [appliedAt] DATETIME2 NOT NULL CONSTRAINT [WfhRequest_appliedAt_df] DEFAULT getutcdate(),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WfhRequest_createdAt_df] DEFAULT getutcdate(),
    [updatedAt] DATETIME2 NOT NULL,
    [approvalStage] INT,
    CONSTRAINT [PK_WfhRequest] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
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
    CONSTRAINT [WhatsAppConfig_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [WhatsAppConfig_companyId_key] UNIQUE NONCLUSTERED ([companyId] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowAction] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [requestId] INT NOT NULL,
    [verb] NVARCHAR(20) NOT NULL,
    [fromStatus] NVARCHAR(24),
    [toStatus] NVARCHAR(24) NOT NULL,
    [levelNo] INT,
    [actorUserId] INT,
    [actorEmpId] INT,
    [onBehalfOfEmpId] INT,
    [delegationId] INT,
    [remark] NVARCHAR(1000),
    [detailJson] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowAction_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WorkflowAction_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowDelegation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [delegatorEmpId] INT NOT NULL,
    [delegateEmpId] INT NOT NULL,
    [scopeType] NVARCHAR(12) NOT NULL CONSTRAINT [WorkflowDelegation_scopeType_df] DEFAULT 'ALL',
    [scopeRefList] NVARCHAR(400),
    [fromDate] DATE NOT NULL,
    [toDate] DATE NOT NULL,
    [amountCeiling] DECIMAL(18,2),
    [reasonCode] NVARCHAR(20) NOT NULL,
    [reasonText] NVARCHAR(500),
    [includeInFlight] BIT NOT NULL CONSTRAINT [WorkflowDelegation_includeInFlight_df] DEFAULT 1,
    [notifyDelegator] BIT NOT NULL CONSTRAINT [WorkflowDelegation_notifyDelegator_df] DEFAULT 1,
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [WorkflowDelegation_status_df] DEFAULT 'Active',
    [approvalRequestId] INT,
    [revokedAt] DATETIME2,
    [revokedByUserId] INT,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowDelegation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [WorkflowDelegation_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowEscalation] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [requestId] INT NOT NULL,
    [levelNo] INT NOT NULL,
    [hopNo] INT NOT NULL,
    [fromApproverEmpId] INT,
    [toApproverEmpId] INT,
    [mode] NVARCHAR(8) NOT NULL,
    [dueAtBefore] DATETIME2,
    [dueAtAfter] DATETIME2,
    [elapsedBusinessDays] DECIMAL(6,2),
    [triggerType] NVARCHAR(10) NOT NULL,
    [triggeredByUserId] INT,
    [reasonText] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowEscalation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WorkflowEscalation_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowMatrix] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [requestTypeCode] NVARCHAR(30) NOT NULL,
    [versionNo] INT NOT NULL CONSTRAINT [WorkflowMatrix_versionNo_df] DEFAULT 1,
    [effectiveFrom] DATE NOT NULL,
    [effectiveTo] DATE,
    [isFallback] BIT NOT NULL CONSTRAINT [WorkflowMatrix_isFallback_df] DEFAULT 0,
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [WorkflowMatrix_status_df] DEFAULT 'Active',
    [minAmount] DECIMAL(18,2),
    [maxAmount] DECIMAL(18,2),
    [designationCodes] NVARCHAR(400),
    [departmentCodes] NVARCHAR(400),
    [gradeCodes] NVARCHAR(400),
    [employmentType] NVARCHAR(20),
    [locationCode] NVARCHAR(30),
    [costCentreCode] NVARCHAR(30),
    [requestSubType] NVARCHAR(30),
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowMatrix_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [WorkflowMatrix_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [WorkflowMatrix_companyId_code_versionNo_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC,[versionNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowMatrixLine] (
    [id] INT NOT NULL IDENTITY(1,1),
    [matrixId] INT NOT NULL,
    [levelNo] INT NOT NULL,
    [sequence] INT NOT NULL CONSTRAINT [WorkflowMatrixLine_sequence_df] DEFAULT 1,
    [parallelGroup] INT,
    [approverType] NVARCHAR(10) NOT NULL,
    [approverRef] NVARCHAR(60) NOT NULL,
    [mandatory] BIT NOT NULL CONSTRAINT [WorkflowMatrixLine_mandatory_df] DEFAULT 1,
    [quorumRule] NVARCHAR(12) NOT NULL CONSTRAINT [WorkflowMatrixLine_quorumRule_df] DEFAULT 'ALL',
    [quorumN] INT,
    [escalationDays] DECIMAL(4,1) NOT NULL CONSTRAINT [WorkflowMatrixLine_escalationDays_df] DEFAULT 2.0,
    [escalationTargetType] NVARCHAR(12) NOT NULL CONSTRAINT [WorkflowMatrixLine_escalationTargetType_df] DEFAULT 'POSITION',
    [escalationTargetRef] NVARCHAR(60),
    [escalationMode] NVARCHAR(8) NOT NULL CONSTRAINT [WorkflowMatrixLine_escalationMode_df] DEFAULT 'ADD',
    [maxEscalationHops] INT NOT NULL CONSTRAINT [WorkflowMatrixLine_maxEscalationHops_df] DEFAULT 2,
    [skipIfSameAsRequester] BIT NOT NULL CONSTRAINT [WorkflowMatrixLine_skipIfSameAsRequester_df] DEFAULT 1,
    [remarkMandatory] BIT NOT NULL CONSTRAINT [WorkflowMatrixLine_remarkMandatory_df] DEFAULT 0,
    CONSTRAINT [WorkflowMatrixLine_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowRequest] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [requestNo] NVARCHAR(50) NOT NULL,
    [requestTypeCode] NVARCHAR(30) NOT NULL,
    [moduleCode] NVARCHAR(4) NOT NULL,
    [sourceEntityType] NVARCHAR(40) NOT NULL,
    [sourceEntityId] INT NOT NULL,
    [title] NVARCHAR(200) NOT NULL,
    [requesterEmpId] INT NOT NULL,
    [requesterUserId] INT,
    [subjectEmpId] INT,
    [onBehalfOfEmpId] INT,
    [amount] DECIMAL(18,2),
    [requestSubType] NVARCHAR(30),
    [priority] NVARCHAR(10) NOT NULL CONSTRAINT [WorkflowRequest_priority_df] DEFAULT 'NORMAL',
    [payloadJson] NVARCHAR(max),
    [contextJson] NVARCHAR(max),
    [currentStatus] NVARCHAR(24) NOT NULL CONSTRAINT [WorkflowRequest_currentStatus_df] DEFAULT 'Draft',
    [currentLevel] INT NOT NULL CONSTRAINT [WorkflowRequest_currentLevel_df] DEFAULT 0,
    [matrixId] INT,
    [matrixVersionNo] INT,
    [snapshotId] INT,
    [levelEnteredAt] DATETIME2,
    [dueAt] DATETIME2,
    [slaBreachCount] INT NOT NULL CONSTRAINT [WorkflowRequest_slaBreachCount_df] DEFAULT 0,
    [escalationExhausted] BIT NOT NULL CONSTRAINT [WorkflowRequest_escalationExhausted_df] DEFAULT 0,
    [submittedAt] DATETIME2,
    [decidedAt] DATETIME2,
    [decisionRemark] NVARCHAR(1000),
    [validationErrorsJson] NVARCHAR(max),
    [reopenedFromRequestId] INT,
    [createdByUserId] INT,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowRequest_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [WorkflowRequest_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [WorkflowRequest_companyId_requestNo_key] UNIQUE NONCLUSTERED ([companyId] ASC,[requestNo] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowRequestType] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [code] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [moduleCode] NVARCHAR(4) NOT NULL,
    [handlerKey] NVARCHAR(60),
    [conditionFieldsUsed] NVARCHAR(200),
    [allowReturn] BIT NOT NULL CONSTRAINT [WorkflowRequestType_allowReturn_df] DEFAULT 1,
    [allowCancelAfterSubmit] BIT NOT NULL CONSTRAINT [WorkflowRequestType_allowCancelAfterSubmit_df] DEFAULT 1,
    [allowBulkApproval] BIT NOT NULL CONSTRAINT [WorkflowRequestType_allowBulkApproval_df] DEFAULT 0,
    [allowDelegation] BIT NOT NULL CONSTRAINT [WorkflowRequestType_allowDelegation_df] DEFAULT 1,
    [autoApproveOnExhaustion] BIT NOT NULL CONSTRAINT [WorkflowRequestType_autoApproveOnExhaustion_df] DEFAULT 0,
    [remarkMandatoryOnApprove] BIT NOT NULL CONSTRAINT [WorkflowRequestType_remarkMandatoryOnApprove_df] DEFAULT 0,
    [snapshotTypeCode] NVARCHAR(30),
    [retentionYears] INT NOT NULL CONSTRAINT [WorkflowRequestType_retentionYears_df] DEFAULT 8,
    [isActive] BIT NOT NULL CONSTRAINT [WorkflowRequestType_isActive_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowRequestType_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [WorkflowRequestType_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [WorkflowRequestType_companyId_code_key] UNIQUE NONCLUSTERED ([companyId] ASC,[code] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowSlot] (
    [id] INT NOT NULL IDENTITY(1,1),
    [requestId] INT NOT NULL,
    [levelNo] INT NOT NULL,
    [sequence] INT NOT NULL CONSTRAINT [WorkflowSlot_sequence_df] DEFAULT 1,
    [parallelGroup] INT,
    [approverType] NVARCHAR(10) NOT NULL,
    [approverRef] NVARCHAR(60) NOT NULL,
    [resolvedEmpId] INT,
    [resolvedUserId] INT,
    [isMandatory] BIT NOT NULL CONSTRAINT [WorkflowSlot_isMandatory_df] DEFAULT 1,
    [quorumRule] NVARCHAR(12) NOT NULL CONSTRAINT [WorkflowSlot_quorumRule_df] DEFAULT 'ALL',
    [quorumN] INT,
    [status] NVARCHAR(12) NOT NULL CONSTRAINT [WorkflowSlot_status_df] DEFAULT 'Pending',
    [escalationHop] INT NOT NULL CONSTRAINT [WorkflowSlot_escalationHop_df] DEFAULT 0,
    [actedByEmpId] INT,
    [actedByUserId] INT,
    [onBehalfOfEmpId] INT,
    [delegationId] INT,
    [actedAt] DATETIME2,
    [remark] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowSlot_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WorkflowSlot_pkey] PRIMARY KEY CLUSTERED ([id] ASC)
);

-- CreateTable
CREATE TABLE [dbo].[YearlyLeaveCalendar] (
    [id] INT NOT NULL IDENTITY(1,1),
    [companyId] INT NOT NULL,
    [date] DATE NOT NULL,
    [leaveTypeMasterId] INT NOT NULL,
    [name] NVARCHAR(100) NOT NULL,
    [description] NVARCHAR(500),
    [isActive] BIT NOT NULL CONSTRAINT [YearlyLeaveCalendar_isActive_df] DEFAULT 1,
    [deletedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [YearlyLeaveCalendar_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [YearlyLeaveCalendar_pkey] PRIMARY KEY CLUSTERED ([id] ASC),
    CONSTRAINT [YearlyLeaveCalendar_companyId_date_key] UNIQUE NONCLUSTERED ([companyId] ASC,[date] ASC)
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AllowanceConfig_companyId_idx] ON [dbo].[AllowanceConfig]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Announcement_companyId_status_publishedAt_idx] ON [dbo].[Announcement]([companyId] ASC, [status] ASC, [publishedAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Announcement_status_scheduledAt_idx] ON [dbo].[Announcement]([status] ASC, [scheduledAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AnnouncementRead_employeeId_idx] ON [dbo].[AnnouncementRead]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AppointmentOrder_appointmentTemplateId_idx] ON [dbo].[AppointmentOrder]([appointmentTemplateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AppointmentOrder_candidateId_idx] ON [dbo].[AppointmentOrder]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AppointmentOrder_offerLetterId_idx] ON [dbo].[AppointmentOrder]([offerLetterId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AppointmentTemplate_departmentId_idx] ON [dbo].[AppointmentTemplate]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AppointmentTemplate_designationId_idx] ON [dbo].[AppointmentTemplate]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ApprovalChainConfig_companyId_module_idx] ON [dbo].[ApprovalChainConfig]([companyId] ASC, [module] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Assessment_companyId_trainingProgramId_idx] ON [dbo].[Assessment]([companyId] ASC, [trainingProgramId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Assessment_companyId_trainingScheduleId_idx] ON [dbo].[Assessment]([companyId] ASC, [trainingScheduleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Assessment_promoteToLevelId_idx] ON [dbo].[Assessment]([promoteToLevelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AssessmentAttempt_companyId_assessmentId_employeeId_idx] ON [dbo].[AssessmentAttempt]([companyId] ASC, [assessmentId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AssessmentAttempt_companyId_employeeId_idx] ON [dbo].[AssessmentAttempt]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AttendanceSourceDay_date_idx] ON [dbo].[AttendanceSourceDay]([date] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AttendanceSyncRun_companyId_startedAt_idx] ON [dbo].[AttendanceSyncRun]([companyId] ASC, [startedAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AuditLog_actorUserId_idx] ON [dbo].[AuditLog]([actorUserId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AuditLog_companyId_createdAt_idx] ON [dbo].[AuditLog]([companyId] ASC, [createdAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AuditLog_companyId_entityType_entityId_idx] ON [dbo].[AuditLog]([companyId] ASC, [entityType] ASC, [entityId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AuditLog_correlationId_idx] ON [dbo].[AuditLog]([correlationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BankFileTemplate_companyId_idx] ON [dbo].[BankFileTemplate]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BankMailDispatch_companyId_payrollRunId_idx] ON [dbo].[BankMailDispatch]([companyId] ASC, [payrollRunId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BenefitRateByEmployeeType_employeeTypeId_idx] ON [dbo].[BenefitRateByEmployeeType]([employeeTypeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BenefitRequest_benefitRateId_idx] ON [dbo].[BenefitRequest]([benefitRateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BenefitRequest_companyId_status_idx] ON [dbo].[BenefitRequest]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BenefitRequest_employeeId_idx] ON [dbo].[BenefitRequest]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BiometricAttendanceImport_companyId_idx] ON [dbo].[BiometricAttendanceImport]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BiometricAttendanceImport_matchedEmployeeId_idx] ON [dbo].[BiometricAttendanceImport]([matchedEmployeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BiometricSyncRun_companyId_startedAt_idx] ON [dbo].[BiometricSyncRun]([companyId] ASC, [startedAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BonusRate_code_idx] ON [dbo].[BonusRate]([code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BonusRate_companyId_effectiveFrom_effectiveTo_idx] ON [dbo].[BonusRate]([companyId] ASC, [effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BonusRecord_companyId_acYear_status_idx] ON [dbo].[BonusRecord]([companyId] ASC, [acYear] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [BusinessUnit_companyId_idx] ON [dbo].[BusinessUnit]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CallInterview_candidateId_idx] ON [dbo].[CallInterview]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CallInterview_recruiterId_idx] ON [dbo].[CallInterview]([recruiterId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Candidate_createdById_idx] ON [dbo].[Candidate]([createdById] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Candidate_currentStatusId_idx] ON [dbo].[Candidate]([currentStatusId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Candidate_departmentId_idx] ON [dbo].[Candidate]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Candidate_designationId_idx] ON [dbo].[Candidate]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Candidate_jobPostingId_idx] ON [dbo].[Candidate]([jobPostingId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Candidate_sourceChannelId_idx] ON [dbo].[Candidate]([sourceChannelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateActivityLog_candidateId_idx] ON [dbo].[CandidateActivityLog]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateActivityLog_performedById_idx] ON [dbo].[CandidateActivityLog]([performedById] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateBgv_bgvStepId_idx] ON [dbo].[CandidateBgv]([bgvStepId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateBgv_candidateId_idx] ON [dbo].[CandidateBgv]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateChecklistItem_candidateId_idx] ON [dbo].[CandidateChecklistItem]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateChecklistItem_checklistMasterId_idx] ON [dbo].[CandidateChecklistItem]([checklistMasterId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateDocument_candidateId_idx] ON [dbo].[CandidateDocument]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateDocument_documentTypeId_idx] ON [dbo].[CandidateDocument]([documentTypeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateDocument_verifiedById_idx] ON [dbo].[CandidateDocument]([verifiedById] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateFollowUp_assignedToId_idx] ON [dbo].[CandidateFollowUp]([assignedToId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateFollowUp_candidateId_idx] ON [dbo].[CandidateFollowUp]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateFollowUp_status_dueDate_idx] ON [dbo].[CandidateFollowUp]([status] ASC, [dueDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateJoining_candidateId_idx] ON [dbo].[CandidateJoining]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateOtherDocument_candidateId_idx] ON [dbo].[CandidateOtherDocument]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidateOtherDocument_otherDocTypeId_idx] ON [dbo].[CandidateOtherDocument]([otherDocTypeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidatePortalMessage_candidateId_idx] ON [dbo].[CandidatePortalMessage]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidatePortalToken_candidateId_idx] ON [dbo].[CandidatePortalToken]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CandidatePortalToken_token_idx] ON [dbo].[CandidatePortalToken]([token] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CanteenToken_employeeId_date_idx] ON [dbo].[CanteenToken]([employeeId] ASC, [date] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CertificationMaster_companyId_idx] ON [dbo].[CertificationMaster]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ChatGroup_companyId_isArchived_idx] ON [dbo].[ChatGroup]([companyId] ASC, [isArchived] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ChatGroupMember_userId_idx] ON [dbo].[ChatGroupMember]([userId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ChatMessage_groupId_id_idx] ON [dbo].[ChatMessage]([groupId] ASC, [id] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CommunicationLog_candidateId_idx] ON [dbo].[CommunicationLog]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CommunicationLog_emailTemplateId_idx] ON [dbo].[CommunicationLog]([emailTemplateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CommunicationLog_eventType_idx] ON [dbo].[CommunicationLog]([eventType] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Competency_companyId_category_idx] ON [dbo].[Competency]([companyId] ASC, [category] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CompetencyRequirement_companyId_competencyId_idx] ON [dbo].[CompetencyRequirement]([companyId] ASC, [competencyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CompetencyRequirement_companyId_departmentId_designationId_gradeId_idx] ON [dbo].[CompetencyRequirement]([companyId] ASC, [departmentId] ASC, [designationId] ASC, [gradeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CompOffRequest_employeeId_idx] ON [dbo].[CompOffRequest]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CompOffRequest_status_idx] ON [dbo].[CompOffRequest]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CompOffTransaction_employeeId_date_idx] ON [dbo].[CompOffTransaction]([employeeId] ASC, [date] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ConfigSnapshot_companyId_snapshotTypeCode_sourceEntityType_sourceEntityId_idx] ON [dbo].[ConfigSnapshot]([companyId] ASC, [snapshotTypeCode] ASC, [sourceEntityType] ASC, [sourceEntityId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CostCentre_companyId_idx] ON [dbo].[CostCentre]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CostCentre_departmentId_idx] ON [dbo].[CostCentre]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CrossCompanyAccessLog_targetCompanyId_createdAt_idx] ON [dbo].[CrossCompanyAccessLog]([targetCompanyId] ASC, [createdAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DailyAttendance_date_idx] ON [dbo].[DailyAttendance]([date] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DailyAttendance_employeeId_idx] ON [dbo].[DailyAttendance]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DailyAttendance_leaveApplicationId_idx] ON [dbo].[DailyAttendance]([leaveApplicationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DailyAttendanceHistory_changedAt_idx] ON [dbo].[DailyAttendanceHistory]([changedAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DailyAttendanceHistory_employeeId_date_idx] ON [dbo].[DailyAttendanceHistory]([employeeId] ASC, [date] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DeductionRate_companyId_code_idx] ON [dbo].[DeductionRate]([companyId] ASC, [code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DeductionRate_effectiveFrom_effectiveTo_idx] ON [dbo].[DeductionRate]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DepartmentBudget_companyId_year_month_idx] ON [dbo].[DepartmentBudget]([companyId] ASC, [year] ASC, [month] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DepartmentWeeklyOff_companyId_departmentId_idx] ON [dbo].[DepartmentWeeklyOff]([companyId] ASC, [departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DesignationLevelMapping_designationId_idx] ON [dbo].[DesignationLevelMapping]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DesignationLevelMapping_designationLevelId_idx] ON [dbo].[DesignationLevelMapping]([designationLevelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DocumentTemplateFile_companyId_docType_isActive_idx] ON [dbo].[DocumentTemplateFile]([companyId] ASC, [docType] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DocumentType_departmentId_idx] ON [dbo].[DocumentType]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DocumentType_designationId_idx] ON [dbo].[DocumentType]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DoubleMachineEntry_employeeId_idx] ON [dbo].[DoubleMachineEntry]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DoubleMachineIncentive_companyId_year_month_idx] ON [dbo].[DoubleMachineIncentive]([companyId] ASC, [year] ASC, [month] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DoubleMachineIncentive_status_idx] ON [dbo].[DoubleMachineIncentive]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DropdownMaster_category_idx] ON [dbo].[DropdownMaster]([category] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmailTemplate_event_idx] ON [dbo].[EmailTemplate]([event] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Employee_jdId_idx] ON [dbo].[Employee]([jdId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Employee_lifecycleState_idx] ON [dbo].[Employee]([lifecycleState] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Employee_personUid_idx] ON [dbo].[Employee]([personUid] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Employee_reportingManagerId_idx] ON [dbo].[Employee]([reportingManagerId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Employee_secondReportingManagerId_idx] ON [dbo].[Employee]([secondReportingManagerId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Employee_status_idx] ON [dbo].[Employee]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeActivity_activityAt_idx] ON [dbo].[EmployeeActivity]([activityAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeActivity_employeeId_idx] ON [dbo].[EmployeeActivity]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeAssetAllocation_assetMasterId_idx] ON [dbo].[EmployeeAssetAllocation]([assetMasterId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeAssetAllocation_employeeId_idx] ON [dbo].[EmployeeAssetAllocation]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeAttendanceSite_siteId_idx] ON [dbo].[EmployeeAttendanceSite]([siteId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeBenefit_benefitRateId_idx] ON [dbo].[EmployeeBenefit]([benefitRateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeBenefit_employeeId_idx] ON [dbo].[EmployeeBenefit]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeCompetency_employeeId_idx] ON [dbo].[EmployeeCompetency]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeCtc_effectiveFrom_effectiveTo_idx] ON [dbo].[EmployeeCtc]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeCtc_employeeId_idx] ON [dbo].[EmployeeCtc]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeDependent_employeeId_idx] ON [dbo].[EmployeeDependent]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeDocument_docType_idx] ON [dbo].[EmployeeDocument]([docType] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeDocument_employeeId_idx] ON [dbo].[EmployeeDocument]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeDocument_expiryDate_idx] ON [dbo].[EmployeeDocument]([expiryDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeEducation_employeeId_idx] ON [dbo].[EmployeeEducation]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeEmergencyContact_employeeId_idx] ON [dbo].[EmployeeEmergencyContact]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeExperience_employeeId_idx] ON [dbo].[EmployeeExperience]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeGoalKpi_kpiId_idx] ON [dbo].[EmployeeGoalKpi]([kpiId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeGoalKra_kraId_idx] ON [dbo].[EmployeeGoalKra]([kraId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeGoalSet_companyId_employeeId_idx] ON [dbo].[EmployeeGoalSet]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeGoalSet_companyId_status_idx] ON [dbo].[EmployeeGoalSet]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeGoalSet_ratingScaleId_idx] ON [dbo].[EmployeeGoalSet]([ratingScaleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeKraCycle_companyId_status_idx] ON [dbo].[EmployeeKraCycle]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeKraLine_cycleId_idx] ON [dbo].[EmployeeKraLine]([cycleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeProjectAllocation_projectId_year_month_idx] ON [dbo].[EmployeeProjectAllocation]([projectId] ASC, [year] ASC, [month] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeReportingHistory_employeeId_effectiveFrom_idx] ON [dbo].[EmployeeReportingHistory]([employeeId] ASC, [effectiveFrom] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeReportingHistory_primaryManagerId_idx] ON [dbo].[EmployeeReportingHistory]([primaryManagerId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeSalaryRevision_effectiveFrom_effectiveTo_idx] ON [dbo].[EmployeeSalaryRevision]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeSalaryRevision_employeeId_idx] ON [dbo].[EmployeeSalaryRevision]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeSkill_employeeId_idx] ON [dbo].[EmployeeSkill]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeSkillLevel_employeeId_idx] ON [dbo].[EmployeeSkillLevel]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeStateTransition_companyId_toState_idx] ON [dbo].[EmployeeStateTransition]([companyId] ASC, [toState] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EmployeeStateTransition_employeeId_createdAt_idx] ON [dbo].[EmployeeStateTransition]([employeeId] ASC, [createdAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EsiRate_code_idx] ON [dbo].[EsiRate]([code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EsiRate_effectiveFrom_effectiveTo_idx] ON [dbo].[EsiRate]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EsiRateComponent_esiRateId_idx] ON [dbo].[EsiRateComponent]([esiRateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [EsiRateComponent_salaryComponentId_idx] ON [dbo].[EsiRateComponent]([salaryComponentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_ExpenseReimbursement_companyId_employeeId_status] ON [dbo].[ExpenseReimbursement]([companyId] ASC, [employeeId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_ExpenseReimbursement_employeeId_submissionDate] ON [dbo].[ExpenseReimbursement]([employeeId] ASC, [submissionDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_ExpenseReimbursement_status] ON [dbo].[ExpenseReimbursement]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_ExpenseReimbursementItem_expenseReimbursementId] ON [dbo].[ExpenseReimbursementItem]([expenseReimbursementId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ExternalTraining_companyId_providerName_idx] ON [dbo].[ExternalTraining]([companyId] ASC, [providerName] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ExternalTraining_companyId_status_idx] ON [dbo].[ExternalTraining]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ExternalTrainingParticipant_companyId_employeeId_idx] ON [dbo].[ExternalTrainingParticipant]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [FnFSettlement_companyId_status_idx] ON [dbo].[FnFSettlement]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [FnFSettlementLine_settlementId_idx] ON [dbo].[FnFSettlementLine]([settlementId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GateLocation_companyId_idx] ON [dbo].[GateLocation]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GateNumberRegister_companyId_dcNo_idx] ON [dbo].[GateNumberRegister]([companyId] ASC, [dcNo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GateNumberRegister_companyId_movementType_idx] ON [dbo].[GateNumberRegister]([companyId] ASC, [movementType] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GateNumberRegister_companyId_status_idx] ON [dbo].[GateNumberRegister]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GeneratedHrLetter_applicantId_idx] ON [dbo].[GeneratedHrLetter]([applicantId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GeneratedHrLetter_companyId_letterType_idx] ON [dbo].[GeneratedHrLetter]([companyId] ASC, [letterType] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GeneratedHrLetter_employeeId_idx] ON [dbo].[GeneratedHrLetter]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GNRLineItem_gnrId_idx] ON [dbo].[GNRLineItem]([gnrId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GNRNotificationRule_companyId_movementType_idx] ON [dbo].[GNRNotificationRule]([companyId] ASC, [movementType] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GoalTemplate_companyId_departmentId_designationId_idx] ON [dbo].[GoalTemplate]([companyId] ASC, [departmentId] ASC, [designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GoalTemplate_companyId_status_idx] ON [dbo].[GoalTemplate]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GoalTemplateKpi_kpiId_idx] ON [dbo].[GoalTemplateKpi]([kpiId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GoalTemplateKra_kraId_idx] ON [dbo].[GoalTemplateKra]([kraId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Grade_designationId_idx] ON [dbo].[Grade]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GradeDesignationMapping_designationId_idx] ON [dbo].[GradeDesignationMapping]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GradeDesignationMapping_gradeId_idx] ON [dbo].[GradeDesignationMapping]([gradeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GratuityNominee_nominationId_idx] ON [dbo].[GratuityNominee]([nominationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GratuityPolicy_code_idx] ON [dbo].[GratuityPolicy]([code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GratuityPolicy_companyId_effectiveFrom_effectiveTo_idx] ON [dbo].[GratuityPolicy]([companyId] ASC, [effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GratuityRecord_companyId_status_idx] ON [dbo].[GratuityRecord]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [GrossSplitRule_companyId_idx] ON [dbo].[GrossSplitRule]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [HolidayMaster_companyId_idx] ON [dbo].[HolidayMaster]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IncentivePolicy_companyId_type_idx] ON [dbo].[IncentivePolicy]([companyId] ASC, [type] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IncomeTaxSlab_code_idx] ON [dbo].[IncomeTaxSlab]([code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IncomeTaxSlab_regime_financialYear_idx] ON [dbo].[IncomeTaxSlab]([regime] ASC, [financialYear] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IndividualDevelopmentPlan_companyId_employeeId_idx] ON [dbo].[IndividualDevelopmentPlan]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IndividualDevelopmentPlan_companyId_status_idx] ON [dbo].[IndividualDevelopmentPlan]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InductionAssignment_companyId_employeeId_idx] ON [dbo].[InductionAssignment]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InductionAssignment_companyId_inductionProgramId_employeeId_idx] ON [dbo].[InductionAssignment]([companyId] ASC, [inductionProgramId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InductionProgram_companyId_departmentId_idx] ON [dbo].[InductionProgram]([companyId] ASC, [departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Internship_candidateId_idx] ON [dbo].[Internship]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Internship_departmentId_idx] ON [dbo].[Internship]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Internship_mentorId_idx] ON [dbo].[Internship]([mentorId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewCriteria_departmentId_idx] ON [dbo].[InterviewCriteria]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewCriteria_designationId_idx] ON [dbo].[InterviewCriteria]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewCriteria_interviewLevelId_idx] ON [dbo].[InterviewCriteria]([interviewLevelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewCriteria_interviewTypeId_idx] ON [dbo].[InterviewCriteria]([interviewTypeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewEvaluation_criteriaId_idx] ON [dbo].[InterviewEvaluation]([criteriaId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewEvaluation_scheduleId_idx] ON [dbo].[InterviewEvaluation]([scheduleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewLevel_interviewTypeId_idx] ON [dbo].[InterviewLevel]([interviewTypeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewPanel_departmentId_idx] ON [dbo].[InterviewPanel]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewPanel_designationId_idx] ON [dbo].[InterviewPanel]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewPanel_eligibleInterviewerId_idx] ON [dbo].[InterviewPanel]([eligibleInterviewerId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewPanel_interviewLevelId_idx] ON [dbo].[InterviewPanel]([interviewLevelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewProcess_departmentId_idx] ON [dbo].[InterviewProcess]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewProcess_designationId_idx] ON [dbo].[InterviewProcess]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewProcessLevel_interviewLevelId_idx] ON [dbo].[InterviewProcessLevel]([interviewLevelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewProcessLevel_processId_idx] ON [dbo].[InterviewProcessLevel]([processId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewSchedule_candidateId_idx] ON [dbo].[InterviewSchedule]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewSchedule_interviewerId_idx] ON [dbo].[InterviewSchedule]([interviewerId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewSchedule_interviewLevelId_idx] ON [dbo].[InterviewSchedule]([interviewLevelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewSchedule_scheduledDate_idx] ON [dbo].[InterviewSchedule]([scheduledDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewScoreConfig_criteriaId_idx] ON [dbo].[InterviewScoreConfig]([criteriaId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewScoreConfig_departmentId_idx] ON [dbo].[InterviewScoreConfig]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewScoreConfig_designationId_idx] ON [dbo].[InterviewScoreConfig]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [InterviewScoreConfig_interviewLevelId_idx] ON [dbo].[InterviewScoreConfig]([interviewLevelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobDescription_createdByUserId_idx] ON [dbo].[JobDescription]([createdByUserId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobDescription_departmentId_idx] ON [dbo].[JobDescription]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobDescription_designationId_idx] ON [dbo].[JobDescription]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobDescription_status_idx] ON [dbo].[JobDescription]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobDescriptionTag_tag_idx] ON [dbo].[JobDescriptionTag]([tag] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobDescriptionVersion_editedByUserId_idx] ON [dbo].[JobDescriptionVersion]([editedByUserId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobDescriptionVersion_jobDescriptionId_idx] ON [dbo].[JobDescriptionVersion]([jobDescriptionId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobInfo_costCentreId_idx] ON [dbo].[JobInfo]([costCentreId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobInfo_departmentId_idx] ON [dbo].[JobInfo]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobInfo_designationId_idx] ON [dbo].[JobInfo]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobInfo_effectiveFrom_effectiveTo_idx] ON [dbo].[JobInfo]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobInfo_employeeId_idx] ON [dbo].[JobInfo]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobInfo_locationId_idx] ON [dbo].[JobInfo]([locationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobInfo_shiftRotationPlanId_idx] ON [dbo].[JobInfo]([shiftRotationPlanId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobPosting_createdByUserId_idx] ON [dbo].[JobPosting]([createdByUserId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobPosting_departmentId_idx] ON [dbo].[JobPosting]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobPosting_designationId_idx] ON [dbo].[JobPosting]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JobPosting_jdId_idx] ON [dbo].[JobPosting]([jdId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JoiningApprovalMatrix_approverId_idx] ON [dbo].[JoiningApprovalMatrix]([approverId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JoiningApprovalMatrix_departmentId_idx] ON [dbo].[JoiningApprovalMatrix]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [JoiningApprovalMatrix_designationLevelId_idx] ON [dbo].[JoiningApprovalMatrix]([designationLevelId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Kpi_companyId_kraId_idx] ON [dbo].[Kpi]([companyId] ASC, [kraId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Kpi_companyId_status_idx] ON [dbo].[Kpi]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [KpiGoal_companyId_isActive_idx] ON [dbo].[KpiGoal]([companyId] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [KpiRevision_goalKpiId_idx] ON [dbo].[KpiRevision]([goalKpiId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [KpiRevision_status_idx] ON [dbo].[KpiRevision]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [KpiTemplate_companyId_kpiFor_idx] ON [dbo].[KpiTemplate]([companyId] ASC, [kpiFor] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Kra_companyId_departmentId_designationId_idx] ON [dbo].[Kra]([companyId] ASC, [departmentId] ASC, [designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Kra_companyId_status_idx] ON [dbo].[Kra]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveAccrualRun_companyId_leaveYear_period_runType_idx] ON [dbo].[LeaveAccrualRun]([companyId] ASC, [leaveYear] ASC, [period] ASC, [runType] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveApplication_employeeId_idx] ON [dbo].[LeaveApplication]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveApplication_leaveMasterId_idx] ON [dbo].[LeaveApplication]([leaveMasterId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveApplication_status_idx] ON [dbo].[LeaveApplication]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveEncashmentRequest_companyId_employeeId_status_idx] ON [dbo].[LeaveEncashmentRequest]([companyId] ASC, [employeeId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveEncashmentRequest_companyId_leaveYear_status_idx] ON [dbo].[LeaveEncashmentRequest]([companyId] ASC, [leaveYear] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveTransaction_companyId_employeeId_leaveMasterId_leaveYear_idx] ON [dbo].[LeaveTransaction]([companyId] ASC, [employeeId] ASC, [leaveMasterId] ASC, [leaveYear] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveTransaction_employeeId_txnDate_idx] ON [dbo].[LeaveTransaction]([employeeId] ASC, [txnDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveTransaction_runId_idx] ON [dbo].[LeaveTransaction]([runId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveTransaction_sourceRefType_sourceRefId_idx] ON [dbo].[LeaveTransaction]([sourceRefType] ASC, [sourceRefId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LeaveTypeMaster_companyId_idx] ON [dbo].[LeaveTypeMaster]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Level_gradeId_idx] ON [dbo].[Level]([gradeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Loan_companyId_status_idx] ON [dbo].[Loan]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Loan_employeeId_idx] ON [dbo].[Loan]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LoanInstallment_loanId_installmentNumber_idx] ON [dbo].[LoanInstallment]([loanId] ASC, [installmentNumber] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Location_companyId_idx] ON [dbo].[Location]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Location_siteId_idx] ON [dbo].[Location]([siteId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [LwfRate_companyId_state_idx] ON [dbo].[LwfRate]([companyId] ASC, [state] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ManpowerRequisition_departmentId_idx] ON [dbo].[ManpowerRequisition]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ManpowerRequisition_designationId_idx] ON [dbo].[ManpowerRequisition]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ManpowerRequisition_status_idx] ON [dbo].[ManpowerRequisition]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ManualArrear_companyId_status_idx] ON [dbo].[ManualArrear]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ManualArrear_employeeId_idx] ON [dbo].[ManualArrear]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MispunchCorrection_employeeId_idx] ON [dbo].[MispunchCorrection]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MispunchCorrection_status_idx] ON [dbo].[MispunchCorrection]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MonthlyAttendanceSummary_employeeId_idx] ON [dbo].[MonthlyAttendanceSummary]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MonthlyTrainingPlan_companyId_year_month_idx] ON [dbo].[MonthlyTrainingPlan]([companyId] ASC, [year] ASC, [month] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MonthlyTrainingPlanLine_companyId_monthlyPlanId_idx] ON [dbo].[MonthlyTrainingPlanLine]([companyId] ASC, [monthlyPlanId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [NotificationDelivery_companyId_eventCode_idx] ON [dbo].[NotificationDelivery]([companyId] ASC, [eventCode] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [NotificationDelivery_companyId_status_nextAttemptAt_idx] ON [dbo].[NotificationDelivery]([companyId] ASC, [status] ASC, [nextAttemptAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [NotificationDelivery_correlationId_idx] ON [dbo].[NotificationDelivery]([correlationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [NotificationDelivery_recipientType_recipientId_idx] ON [dbo].[NotificationDelivery]([recipientType] ASC, [recipientId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [NotificationInApp_companyId_recipientEmpId_isRead_idx] ON [dbo].[NotificationInApp]([companyId] ASC, [recipientEmpId] ASC, [isRead] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [NotificationInApp_companyId_recipientUserId_isRead_idx] ON [dbo].[NotificationInApp]([companyId] ASC, [recipientUserId] ASC, [isRead] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [NotificationTemplate_companyId_eventCode_channel_status_idx] ON [dbo].[NotificationTemplate]([companyId] ASC, [eventCode] ASC, [channel] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OfferLetter_candidateId_idx] ON [dbo].[OfferLetter]([candidateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OfferLetter_offerTemplateId_idx] ON [dbo].[OfferLetter]([offerTemplateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OfferLetter_status_idx] ON [dbo].[OfferLetter]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OfferTemplate_departmentId_idx] ON [dbo].[OfferTemplate]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OfferTemplate_designationId_idx] ON [dbo].[OfferTemplate]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OjtAssignment_companyId_employeeId_idx] ON [dbo].[OjtAssignment]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OnDutyRequest_employeeId_idx] ON [dbo].[OnDutyRequest]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OnDutyRequest_status_idx] ON [dbo].[OnDutyRequest]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OtConversionRequest_employeeId_workedDate_idx] ON [dbo].[OtConversionRequest]([employeeId] ASC, [workedDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OtConversionRequest_status_idx] ON [dbo].[OtConversionRequest]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OTIncentiveSlab_companyId_code_idx] ON [dbo].[OTIncentiveSlab]([companyId] ASC, [code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OTIncentiveSlab_effectiveFrom_effectiveTo_idx] ON [dbo].[OTIncentiveSlab]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OTRequest_employeeId_idx] ON [dbo].[OTRequest]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OTRequest_status_idx] ON [dbo].[OTRequest]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PasswordResetToken_userId_idx] ON [dbo].[PasswordResetToken]([userId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PayrollLine_employeeId_idx] ON [dbo].[PayrollLine]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PayrollLineComponent_payrollLineId_idx] ON [dbo].[PayrollLineComponent]([payrollLineId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PerformanceCycle_companyId_status_idx] ON [dbo].[PerformanceCycle]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Permission_module_submodule_page_idx] ON [dbo].[Permission]([module] ASC, [submodule] ASC, [page] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PermissionRequest_employeeId_idx] ON [dbo].[PermissionRequest]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PermissionRequest_status_idx] ON [dbo].[PermissionRequest]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PetrolAllowanceEntry_claimId_idx] ON [dbo].[PetrolAllowanceEntry]([claimId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PetrolAllowanceEntry_employeeId_idx] ON [dbo].[PetrolAllowanceEntry]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PetrolAllowanceEntry_employeeId_year_month_idx] ON [dbo].[PetrolAllowanceEntry]([employeeId] ASC, [year] ASC, [month] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PetrolClaim_companyId_status_idx] ON [dbo].[PetrolClaim]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PetrolClaim_employeeId_idx] ON [dbo].[PetrolClaim]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PfNominee_nominationId_idx] ON [dbo].[PfNominee]([nominationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PfRate_code_idx] ON [dbo].[PfRate]([code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PfRate_effectiveFrom_effectiveTo_idx] ON [dbo].[PfRate]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PfRateComponent_pfRateId_idx] ON [dbo].[PfRateComponent]([pfRateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PfRateComponent_salaryComponentId_idx] ON [dbo].[PfRateComponent]([salaryComponentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PlatformDocument_companyId_documentTypeId_verificationStatus_idx] ON [dbo].[PlatformDocument]([companyId] ASC, [documentTypeId] ASC, [verificationStatus] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PlatformDocument_companyId_ownerEntityType_ownerEntityId_idx] ON [dbo].[PlatformDocument]([companyId] ASC, [ownerEntityType] ASC, [ownerEntityId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PlatformDocument_expiryDate_idx] ON [dbo].[PlatformDocument]([expiryDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PlatformDocumentType_companyId_businessCategory_idx] ON [dbo].[PlatformDocumentType]([companyId] ASC, [businessCategory] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PmsIncentive_configId_idx] ON [dbo].[PmsIncentive]([configId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PmsIncentive_status_idx] ON [dbo].[PmsIncentive]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ProfessionalTaxSlab_code_idx] ON [dbo].[ProfessionalTaxSlab]([code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ProfessionalTaxSlab_effectiveFrom_effectiveTo_idx] ON [dbo].[ProfessionalTaxSlab]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Project_companyId_idx] ON [dbo].[Project]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ProjectAssignment_companyId_idx] ON [dbo].[ProjectAssignment]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ProjectAssignment_employeeId_effectiveFrom_idx] ON [dbo].[ProjectAssignment]([employeeId] ASC, [effectiveFrom] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ProjectAssignment_projectId_effectiveFrom_idx] ON [dbo].[ProjectAssignment]([projectId] ASC, [effectiveFrom] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [QuestionBank_companyId_groupId_idx] ON [dbo].[QuestionBank]([companyId] ASC, [groupId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [QuestionBankGroup_companyId_idx] ON [dbo].[QuestionBankGroup]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RatingScale_companyId_isActive_idx] ON [dbo].[RatingScale]([companyId] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecruitmentApplicant_companyId_email_idx] ON [dbo].[RecruitmentApplicant]([companyId] ASC, [email] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecruitmentApplicant_companyId_mobile_idx] ON [dbo].[RecruitmentApplicant]([companyId] ASC, [mobile] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecruitmentApplicant_companyId_status_idx] ON [dbo].[RecruitmentApplicant]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecruitmentApproval_entityType_entityId_idx] ON [dbo].[RecruitmentApproval]([entityType] ASC, [entityId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecruitmentApproval_status_idx] ON [dbo].[RecruitmentApproval]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecruitmentApprovalMatrix_departmentId_idx] ON [dbo].[RecruitmentApprovalMatrix]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecruitmentApprovalMatrix_designationId_idx] ON [dbo].[RecruitmentApprovalMatrix]([designationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecruitmentStatus_stageCategory_idx] ON [dbo].[RecruitmentStatus]([stageCategory] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Role_companyId_idx] ON [dbo].[Role]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RolePermission_permissionId_idx] ON [dbo].[RolePermission]([permissionId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SalaryRevisionRequest_companyId_status_idx] ON [dbo].[SalaryRevisionRequest]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SalaryRevisionRequest_employeeId_idx] ON [dbo].[SalaryRevisionRequest]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SalaryStructure_effectiveFrom_effectiveTo_idx] ON [dbo].[SalaryStructure]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SalaryStructure_employeeId_idx] ON [dbo].[SalaryStructure]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ShiftAssignmentOverride_date_idx] ON [dbo].[ShiftAssignmentOverride]([date] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ShiftAssignmentOverride_employeeId_idx] ON [dbo].[ShiftAssignmentOverride]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ShiftChangeNotification_employeeId_idx] ON [dbo].[ShiftChangeNotification]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ShiftChangeNotification_isRead_idx] ON [dbo].[ShiftChangeNotification]([isRead] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ShiftChangeRequest_employeeId_idx] ON [dbo].[ShiftChangeRequest]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ShiftChangeRequest_status_idx] ON [dbo].[ShiftChangeRequest]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ShiftRotationSlot_shiftMasterId_idx] ON [dbo].[ShiftRotationSlot]([shiftMasterId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Site_companyId_idx] ON [dbo].[Site]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Site_unitId_idx] ON [dbo].[Site]([unitId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_SiteVisitLog_companyId] ON [dbo].[SiteVisitLog]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_SiteVisitLog_employeeId] ON [dbo].[SiteVisitLog]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [IX_SiteVisitLog_siteId] ON [dbo].[SiteVisitLog]([siteId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Skill_companyId_category_idx] ON [dbo].[Skill]([companyId] ASC, [category] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SkillLevel_companyId_idx] ON [dbo].[SkillLevel]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SkillRequirement_companyId_departmentId_designationId_gradeId_idx] ON [dbo].[SkillRequirement]([companyId] ASC, [departmentId] ASC, [designationId] ASC, [gradeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SkillRequirement_companyId_skillId_idx] ON [dbo].[SkillRequirement]([companyId] ASC, [skillId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [StatePtConfig_companyId_state_idx] ON [dbo].[StatePtConfig]([companyId] ASC, [state] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SubDepartment_departmentId_idx] ON [dbo].[SubDepartment]([departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TdsInvestmentDeclaration_companyId_financialYear_idx] ON [dbo].[TdsInvestmentDeclaration]([companyId] ASC, [financialYear] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TdsInvestmentDeclaration_employeeId_financialYear_idx] ON [dbo].[TdsInvestmentDeclaration]([employeeId] ASC, [financialYear] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TdsInvestmentProof_declarationId_idx] ON [dbo].[TdsInvestmentProof]([declarationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TDSSlab_code_idx] ON [dbo].[TDSSlab]([code] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TDSSlab_effectiveFrom_effectiveTo_idx] ON [dbo].[TDSSlab]([effectiveFrom] ASC, [effectiveTo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Trainer_companyId_idx] ON [dbo].[Trainer]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingAttendance_companyId_trainingScheduleId_employeeId_idx] ON [dbo].[TrainingAttendance]([companyId] ASC, [trainingScheduleId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingAttendance_companyId_trainingScheduleId_idx] ON [dbo].[TrainingAttendance]([companyId] ASC, [trainingScheduleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingAttendance_nominationId_idx] ON [dbo].[TrainingAttendance]([nominationId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingBudget_companyId_year_departmentId_idx] ON [dbo].[TrainingBudget]([companyId] ASC, [year] ASC, [departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingBudget_companyId_year_idx] ON [dbo].[TrainingBudget]([companyId] ASC, [year] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingCertificate_companyId_certificateNumber_idx] ON [dbo].[TrainingCertificate]([companyId] ASC, [certificateNumber] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingCertificate_companyId_employeeId_idx] ON [dbo].[TrainingCertificate]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingChecklist_companyId_idx] ON [dbo].[TrainingChecklist]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingChecklistItem_checklistId_idx] ON [dbo].[TrainingChecklistItem]([checklistId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingCostItem_companyId_externalTrainingId_idx] ON [dbo].[TrainingCostItem]([companyId] ASC, [externalTrainingId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingCostItem_companyId_trainingScheduleId_idx] ON [dbo].[TrainingCostItem]([companyId] ASC, [trainingScheduleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingDocument_companyId_employeeId_idx] ON [dbo].[TrainingDocument]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingDocument_companyId_trainingProgramId_idx] ON [dbo].[TrainingDocument]([companyId] ASC, [trainingProgramId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingDocument_companyId_trainingScheduleId_idx] ON [dbo].[TrainingDocument]([companyId] ASC, [trainingScheduleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingEffectiveness_companyId_employeeId_idx] ON [dbo].[TrainingEffectiveness]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingEffectiveness_companyId_trainingScheduleId_employeeId_idx] ON [dbo].[TrainingEffectiveness]([companyId] ASC, [trainingScheduleId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingEffectiveness_companyId_trainingScheduleId_idx] ON [dbo].[TrainingEffectiveness]([companyId] ASC, [trainingScheduleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingFeedback_companyId_trainingScheduleId_employeeId_idx] ON [dbo].[TrainingFeedback]([companyId] ASC, [trainingScheduleId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingFeedback_companyId_trainingScheduleId_idx] ON [dbo].[TrainingFeedback]([companyId] ASC, [trainingScheduleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingHistory_companyId_employeeId_idx] ON [dbo].[TrainingHistory]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingHistory_companyId_trainingScheduleId_idx] ON [dbo].[TrainingHistory]([companyId] ASC, [trainingScheduleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingMentor_companyId_idx] ON [dbo].[TrainingMentor]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingMethod_companyId_idx] ON [dbo].[TrainingMethod]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingNeedRequest_companyId_employeeId_idx] ON [dbo].[TrainingNeedRequest]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingNeedRequest_companyId_status_idx] ON [dbo].[TrainingNeedRequest]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingNomination_companyId_employeeId_idx] ON [dbo].[TrainingNomination]([companyId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingNomination_companyId_status_idx] ON [dbo].[TrainingNomination]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingNomination_companyId_trainingScheduleId_employeeId_idx] ON [dbo].[TrainingNomination]([companyId] ASC, [trainingScheduleId] ASC, [employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingPlan_companyId_departmentId_idx] ON [dbo].[TrainingPlan]([companyId] ASC, [departmentId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingPlan_companyId_year_idx] ON [dbo].[TrainingPlan]([companyId] ASC, [year] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingPlanLine_companyId_plannedMonth_idx] ON [dbo].[TrainingPlanLine]([companyId] ASC, [plannedMonth] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingPlanLine_companyId_trainingPlanId_idx] ON [dbo].[TrainingPlanLine]([companyId] ASC, [trainingPlanId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingPolicy_companyId_idx] ON [dbo].[TrainingPolicy]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingProgram_companyId_category_idx] ON [dbo].[TrainingProgram]([companyId] ASC, [category] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingProvider_companyId_idx] ON [dbo].[TrainingProvider]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingResource_companyId_idx] ON [dbo].[TrainingResource]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingSchedule_companyId_scheduledDate_idx] ON [dbo].[TrainingSchedule]([companyId] ASC, [scheduledDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingSchedule_companyId_status_idx] ON [dbo].[TrainingSchedule]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TrainingVenue_companyId_idx] ON [dbo].[TrainingVenue]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Unit_businessUnitId_idx] ON [dbo].[Unit]([businessUnitId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Unit_companyId_idx] ON [dbo].[Unit]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [User_companyId_idx] ON [dbo].[User]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [User_roleId_idx] ON [dbo].[User]([roleId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [UserScope_companyId_idx] ON [dbo].[UserScope]([companyId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [UserScope_userId_isActive_idx] ON [dbo].[UserScope]([userId] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorApprovalRule_companyId_isActive_idx] ON [dbo].[VisitorApprovalRule]([companyId] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorAuditLog_companyId_createdAt_idx] ON [dbo].[VisitorAuditLog]([companyId] ASC, [createdAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorAuditLog_companyId_entity_entityId_idx] ON [dbo].[VisitorAuditLog]([companyId] ASC, [entity] ASC, [entityId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorDirectoryEntry_companyId_visitorType_isActive_idx] ON [dbo].[VisitorDirectoryEntry]([companyId] ASC, [visitorType] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorGate_companyId_isActive_idx] ON [dbo].[VisitorGate]([companyId] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorGatePass_companyId_gateId_idx] ON [dbo].[VisitorGatePass]([companyId] ASC, [gateId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorGatePass_companyId_status_idx] ON [dbo].[VisitorGatePass]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorGatePass_companyId_visitDate_idx] ON [dbo].[VisitorGatePass]([companyId] ASC, [visitDate] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorNotificationLog_companyId_createdAt_idx] ON [dbo].[VisitorNotificationLog]([companyId] ASC, [createdAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorNotificationLog_companyId_event_idx] ON [dbo].[VisitorNotificationLog]([companyId] ASC, [event] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorNotificationLog_companyId_status_idx] ON [dbo].[VisitorNotificationLog]([companyId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorScanLog_companyId_createdAt_idx] ON [dbo].[VisitorScanLog]([companyId] ASC, [createdAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorScanLog_companyId_result_idx] ON [dbo].[VisitorScanLog]([companyId] ASC, [result] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorTypePurpose_companyId_visitorType_isActive_idx] ON [dbo].[VisitorTypePurpose]([companyId] ASC, [visitorType] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [VisitorWatchlist_companyId_isActive_idx] ON [dbo].[VisitorWatchlist]([companyId] ASC, [isActive] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WfhRequest_employeeId_idx] ON [dbo].[WfhRequest]([employeeId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WfhRequest_status_idx] ON [dbo].[WfhRequest]([status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowAction_companyId_createdAt_idx] ON [dbo].[WorkflowAction]([companyId] ASC, [createdAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowAction_requestId_idx] ON [dbo].[WorkflowAction]([requestId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowDelegation_companyId_delegateEmpId_status_idx] ON [dbo].[WorkflowDelegation]([companyId] ASC, [delegateEmpId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowDelegation_companyId_delegatorEmpId_status_idx] ON [dbo].[WorkflowDelegation]([companyId] ASC, [delegatorEmpId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowEscalation_companyId_createdAt_idx] ON [dbo].[WorkflowEscalation]([companyId] ASC, [createdAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowEscalation_requestId_idx] ON [dbo].[WorkflowEscalation]([requestId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowMatrix_companyId_requestTypeCode_status_idx] ON [dbo].[WorkflowMatrix]([companyId] ASC, [requestTypeCode] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowMatrixLine_matrixId_levelNo_idx] ON [dbo].[WorkflowMatrixLine]([matrixId] ASC, [levelNo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowRequest_companyId_currentStatus_idx] ON [dbo].[WorkflowRequest]([companyId] ASC, [currentStatus] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowRequest_companyId_requestTypeCode_sourceEntityType_sourceEntityId_idx] ON [dbo].[WorkflowRequest]([companyId] ASC, [requestTypeCode] ASC, [sourceEntityType] ASC, [sourceEntityId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowRequest_dueAt_idx] ON [dbo].[WorkflowRequest]([dueAt] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowRequest_requesterEmpId_idx] ON [dbo].[WorkflowRequest]([requesterEmpId] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowSlot_requestId_levelNo_idx] ON [dbo].[WorkflowSlot]([requestId] ASC, [levelNo] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowSlot_resolvedEmpId_status_idx] ON [dbo].[WorkflowSlot]([resolvedEmpId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowSlot_resolvedUserId_status_idx] ON [dbo].[WorkflowSlot]([resolvedUserId] ASC, [status] ASC);

-- CreateIndex
CREATE NONCLUSTERED INDEX [YearlyLeaveCalendar_companyId_idx] ON [dbo].[YearlyLeaveCalendar]([companyId] ASC);

-- AddForeignKey
ALTER TABLE [dbo].[AllowanceConfig] ADD CONSTRAINT [AllowanceConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[AnnouncementRead] ADD CONSTRAINT [FK_AnnouncementRead_announcement] FOREIGN KEY ([announcementId]) REFERENCES [dbo].[Announcement]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AnnouncementRead] ADD CONSTRAINT [FK_AnnouncementRead_employee] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AppointmentOrder] ADD CONSTRAINT [AppointmentOrder_appointmentTemplateId_fkey] FOREIGN KEY ([appointmentTemplateId]) REFERENCES [dbo].[AppointmentTemplate]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AppointmentOrder] ADD CONSTRAINT [AppointmentOrder_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[AppointmentOrder] ADD CONSTRAINT [AppointmentOrder_offerLetterId_fkey] FOREIGN KEY ([offerLetterId]) REFERENCES [dbo].[OfferLetter]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AppointmentTemplate] ADD CONSTRAINT [AppointmentTemplate_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AppointmentTemplate] ADD CONSTRAINT [AppointmentTemplate_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ApprovalChainConfig] ADD CONSTRAINT [ApprovalChainConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[AssessmentAttempt] ADD CONSTRAINT [AssessmentAttempt_assessmentId_fkey] FOREIGN KEY ([assessmentId]) REFERENCES [dbo].[Assessment]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AttendanceBonusConfig] ADD CONSTRAINT [AttendanceBonusConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[AttendanceColorConfig] ADD CONSTRAINT [AttendanceColorConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[AttendancePolicy] ADD CONSTRAINT [AttendancePolicy_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[AttendanceSourceDay] ADD CONSTRAINT [AttendanceSourceDay_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BankFileTemplate] ADD CONSTRAINT [BankFileTemplate_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[BenefitRateByEmployeeType] ADD CONSTRAINT [BenefitRateByEmployeeType_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BenefitRateByEmployeeType] ADD CONSTRAINT [BenefitRateByEmployeeType_employeeTypeId_fkey] FOREIGN KEY ([employeeTypeId]) REFERENCES [dbo].[EmployeeType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BenefitRateByEmployeeType] ADD CONSTRAINT [BenefitRateByEmployeeType_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BenefitRequest] ADD CONSTRAINT [BenefitRequest_benefitRateId_fkey] FOREIGN KEY ([benefitRateId]) REFERENCES [dbo].[BenefitRateByEmployeeType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BenefitRequest] ADD CONSTRAINT [BenefitRequest_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BenefitRequest] ADD CONSTRAINT [BenefitRequest_decidedByUserId_fkey] FOREIGN KEY ([decidedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BenefitRequest] ADD CONSTRAINT [BenefitRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BiometricAttendanceImport] ADD CONSTRAINT [BiometricAttendanceImport_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BiometricAttendanceImport] ADD CONSTRAINT [BiometricAttendanceImport_matchedEmployeeId_fkey] FOREIGN KEY ([matchedEmployeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BonusRate] ADD CONSTRAINT [BonusRate_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BonusRecord] ADD CONSTRAINT [BonusRecord_appliedPayrollRunId_fkey] FOREIGN KEY ([appliedPayrollRunId]) REFERENCES [dbo].[PayrollRun]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BonusRecord] ADD CONSTRAINT [BonusRecord_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[BonusRecord] ADD CONSTRAINT [BonusRecord_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CallInterview] ADD CONSTRAINT [CallInterview_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CallInterview] ADD CONSTRAINT [CallInterview_recruiterId_fkey] FOREIGN KEY ([recruiterId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Candidate] ADD CONSTRAINT [Candidate_convertedEmployeeId_fkey] FOREIGN KEY ([convertedEmployeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Candidate] ADD CONSTRAINT [Candidate_createdById_fkey] FOREIGN KEY ([createdById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Candidate] ADD CONSTRAINT [Candidate_currentStatusId_fkey] FOREIGN KEY ([currentStatusId]) REFERENCES [dbo].[RecruitmentStatus]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Candidate] ADD CONSTRAINT [Candidate_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Candidate] ADD CONSTRAINT [Candidate_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Candidate] ADD CONSTRAINT [Candidate_jobPostingId_fkey] FOREIGN KEY ([jobPostingId]) REFERENCES [dbo].[JobPosting]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Candidate] ADD CONSTRAINT [Candidate_sourceChannelId_fkey] FOREIGN KEY ([sourceChannelId]) REFERENCES [dbo].[SourcingChannel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateActivityLog] ADD CONSTRAINT [CandidateActivityLog_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateActivityLog] ADD CONSTRAINT [CandidateActivityLog_performedById_fkey] FOREIGN KEY ([performedById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateBgv] ADD CONSTRAINT [CandidateBgv_bgvStepId_fkey] FOREIGN KEY ([bgvStepId]) REFERENCES [dbo].[BgvStep]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateBgv] ADD CONSTRAINT [CandidateBgv_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateChecklistItem] ADD CONSTRAINT [CandidateChecklistItem_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateChecklistItem] ADD CONSTRAINT [CandidateChecklistItem_checklistMasterId_fkey] FOREIGN KEY ([checklistMasterId]) REFERENCES [dbo].[ChecklistMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateChecklistItem] ADD CONSTRAINT [CandidateChecklistItem_updatedById_fkey] FOREIGN KEY ([updatedById]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateDetail] ADD CONSTRAINT [CandidateDetail_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateDocument] ADD CONSTRAINT [CandidateDocument_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateDocument] ADD CONSTRAINT [CandidateDocument_documentTypeId_fkey] FOREIGN KEY ([documentTypeId]) REFERENCES [dbo].[DocumentType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateDocument] ADD CONSTRAINT [CandidateDocument_verifiedById_fkey] FOREIGN KEY ([verifiedById]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateFollowUp] ADD CONSTRAINT [CandidateFollowUp_assignedToId_fkey] FOREIGN KEY ([assignedToId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateFollowUp] ADD CONSTRAINT [CandidateFollowUp_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateFollowUp] ADD CONSTRAINT [CandidateFollowUp_createdById_fkey] FOREIGN KEY ([createdById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateJoining] ADD CONSTRAINT [CandidateJoining_approverId_fkey] FOREIGN KEY ([approverId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateJoining] ADD CONSTRAINT [CandidateJoining_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateJoining] ADD CONSTRAINT [CandidateJoining_offerLetterId_fkey] FOREIGN KEY ([offerLetterId]) REFERENCES [dbo].[OfferLetter]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateOtherDocument] ADD CONSTRAINT [CandidateOtherDocument_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CandidateOtherDocument] ADD CONSTRAINT [CandidateOtherDocument_otherDocTypeId_fkey] FOREIGN KEY ([otherDocTypeId]) REFERENCES [dbo].[OtherJoiningDocType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CandidatePortalMessage] ADD CONSTRAINT [CandidatePortalMessage_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CandidatePortalToken] ADD CONSTRAINT [CandidatePortalToken_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CanteenToken] ADD CONSTRAINT [CanteenToken_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ChatGroupMember] ADD CONSTRAINT [ChatGroupMember_groupId_fkey] FOREIGN KEY ([groupId]) REFERENCES [dbo].[ChatGroup]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ChatMessage] ADD CONSTRAINT [ChatMessage_groupId_fkey] FOREIGN KEY ([groupId]) REFERENCES [dbo].[ChatGroup]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CommunicationLog] ADD CONSTRAINT [CommunicationLog_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CommunicationLog] ADD CONSTRAINT [CommunicationLog_createdById_fkey] FOREIGN KEY ([createdById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CommunicationLog] ADD CONSTRAINT [CommunicationLog_emailTemplateId_fkey] FOREIGN KEY ([emailTemplateId]) REFERENCES [dbo].[EmailTemplate]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CompanyModule] ADD CONSTRAINT [CompanyModule_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CompanyPayableGl] ADD CONSTRAINT [CompanyPayableGl_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CompOffBalance] ADD CONSTRAINT [CompOffBalance_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[CompOffPolicy] ADD CONSTRAINT [CompOffPolicy_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CompOffRequest] ADD CONSTRAINT [CompOffRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[CompOffTransaction] ADD CONSTRAINT [CompOffTransaction_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DailyAttendance] ADD CONSTRAINT [DailyAttendance_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[DailyAttendance] ADD CONSTRAINT [DailyAttendance_leaveApplicationId_fkey] FOREIGN KEY ([leaveApplicationId]) REFERENCES [dbo].[LeaveApplication]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DailyAttendance] ADD CONSTRAINT [DailyAttendance_shiftMasterId_fkey] FOREIGN KEY ([shiftMasterId]) REFERENCES [dbo].[ShiftMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DailyAttendanceHistory] ADD CONSTRAINT [DailyAttendanceHistory_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DeductionRate] ADD CONSTRAINT [DeductionRate_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DepartmentBudget] ADD CONSTRAINT [DepartmentBudget_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DepartmentBudget] ADD CONSTRAINT [DepartmentBudget_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DepartmentWeeklyOff] ADD CONSTRAINT [DepartmentWeeklyOff_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[DepartmentWeeklyOff] ADD CONSTRAINT [DepartmentWeeklyOff_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Designation] ADD CONSTRAINT [Designation_reportsToId_fkey] FOREIGN KEY ([reportsToId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DesignationLevel] ADD CONSTRAINT [DesignationLevel_defaultApproverId_fkey] FOREIGN KEY ([defaultApproverId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DesignationLevelMapping] ADD CONSTRAINT [DesignationLevelMapping_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DesignationLevelMapping] ADD CONSTRAINT [DesignationLevelMapping_designationLevelId_fkey] FOREIGN KEY ([designationLevelId]) REFERENCES [dbo].[DesignationLevel]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[DocumentTemplateFile] ADD CONSTRAINT [DocumentTemplateFile_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[DocumentType] ADD CONSTRAINT [DocumentType_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DocumentType] ADD CONSTRAINT [DocumentType_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DoubleMachineEntry] ADD CONSTRAINT [DoubleMachineEntry_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DoubleMachineIncentive] ADD CONSTRAINT [DoubleMachineIncentive_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DoubleMachineIncentive] ADD CONSTRAINT [DoubleMachineIncentive_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmailTemplate] ADD CONSTRAINT [EmailTemplate_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmailTemplate] ADD CONSTRAINT [EmailTemplate_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Employee] ADD CONSTRAINT [Employee_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Employee] ADD CONSTRAINT [Employee_jdId_fkey] FOREIGN KEY ([jdId]) REFERENCES [dbo].[JobDescription]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Employee] ADD CONSTRAINT [Employee_reportingManagerId_fkey] FOREIGN KEY ([reportingManagerId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Employee] ADD CONSTRAINT [Employee_secondReportingManagerId_fkey] FOREIGN KEY ([secondReportingManagerId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Employee] ADD CONSTRAINT [Employee_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeActivity] ADD CONSTRAINT [EmployeeActivity_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeAssetAllocation] ADD CONSTRAINT [EmployeeAssetAllocation_assetMasterId_fkey] FOREIGN KEY ([assetMasterId]) REFERENCES [dbo].[AssetMaster]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeAssetAllocation] ADD CONSTRAINT [EmployeeAssetAllocation_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeAttendanceSite] ADD CONSTRAINT [EmployeeAttendanceSite_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeAttendanceSite] ADD CONSTRAINT [EmployeeAttendanceSite_siteId_fkey] FOREIGN KEY ([siteId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeBankDetail] ADD CONSTRAINT [EmployeeBankDetail_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeBenefit] ADD CONSTRAINT [EmployeeBenefit_benefitRateId_fkey] FOREIGN KEY ([benefitRateId]) REFERENCES [dbo].[BenefitRateByEmployeeType]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeBenefit] ADD CONSTRAINT [EmployeeBenefit_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeContactDetails] ADD CONSTRAINT [EmployeeContactDetails_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeCtc] ADD CONSTRAINT [EmployeeCtc_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeCtcComponent] ADD CONSTRAINT [EmployeeCtcComponent_employeeCtcId_fkey] FOREIGN KEY ([employeeCtcId]) REFERENCES [dbo].[EmployeeCtc]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeCtcComponent] ADD CONSTRAINT [EmployeeCtcComponent_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeDeductionExclusion] ADD CONSTRAINT [EmployeeDeductionExclusion_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeDependent] ADD CONSTRAINT [EmployeeDependent_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeDocument] ADD CONSTRAINT [EmployeeDocument_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeEducation] ADD CONSTRAINT [EmployeeEducation_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeEmergencyContact] ADD CONSTRAINT [EmployeeEmergencyContact_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeExperience] ADD CONSTRAINT [EmployeeExperience_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeGoalKpi] ADD CONSTRAINT [EmployeeGoalKpi_goalKraId_fkey] FOREIGN KEY ([goalKraId]) REFERENCES [dbo].[EmployeeGoalKra]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeGoalKpi] ADD CONSTRAINT [EmployeeGoalKpi_kpiId_fkey] FOREIGN KEY ([kpiId]) REFERENCES [dbo].[Kpi]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeGoalKra] ADD CONSTRAINT [EmployeeGoalKra_goalSetId_fkey] FOREIGN KEY ([goalSetId]) REFERENCES [dbo].[EmployeeGoalSet]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeGoalKra] ADD CONSTRAINT [EmployeeGoalKra_kraId_fkey] FOREIGN KEY ([kraId]) REFERENCES [dbo].[Kra]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeGoalSet] ADD CONSTRAINT [EmployeeGoalSet_cycleId_fkey] FOREIGN KEY ([cycleId]) REFERENCES [dbo].[PerformanceCycle]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeGoalSet] ADD CONSTRAINT [EmployeeGoalSet_ratingScaleId_fkey] FOREIGN KEY ([ratingScaleId]) REFERENCES [dbo].[RatingScale]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeKraLine] ADD CONSTRAINT [EmployeeKraLine_cycleId_fkey] FOREIGN KEY ([cycleId]) REFERENCES [dbo].[EmployeeKraCycle]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeKyc] ADD CONSTRAINT [EmployeeKyc_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeePassport] ADD CONSTRAINT [EmployeePassport_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeProjectAllocation] ADD CONSTRAINT [EmployeeProjectAllocation_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeProjectAllocation] ADD CONSTRAINT [EmployeeProjectAllocation_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[Project]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeSalaryComponent] ADD CONSTRAINT [EmployeeSalaryComponent_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeSalaryComponent] ADD CONSTRAINT [EmployeeSalaryComponent_salaryRevisionId_fkey] FOREIGN KEY ([salaryRevisionId]) REFERENCES [dbo].[EmployeeSalaryRevision]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeSalaryRevision] ADD CONSTRAINT [EmployeeSalaryRevision_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeSkill] ADD CONSTRAINT [EmployeeSkill_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeSkillLevel] ADD CONSTRAINT [EmployeeSkillLevel_currentLevelId_fkey] FOREIGN KEY ([currentLevelId]) REFERENCES [dbo].[SkillLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeSkillLevel] ADD CONSTRAINT [EmployeeSkillLevel_skillId_fkey] FOREIGN KEY ([skillId]) REFERENCES [dbo].[Skill]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EmployeeSkillLevel] ADD CONSTRAINT [EmployeeSkillLevel_targetLevelId_fkey] FOREIGN KEY ([targetLevelId]) REFERENCES [dbo].[SkillLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[EsiApplication] ADD CONSTRAINT [EsiApplication_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EsiRateComponent] ADD CONSTRAINT [EsiRateComponent_esiRateId_fkey] FOREIGN KEY ([esiRateId]) REFERENCES [dbo].[EsiRate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[EsiRateComponent] ADD CONSTRAINT [EsiRateComponent_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ExitClearanceCheck] ADD CONSTRAINT [ExitClearanceCheck_exitInterviewId_fkey] FOREIGN KEY ([exitInterviewId]) REFERENCES [dbo].[ExitInterview]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ExitInterview] ADD CONSTRAINT [ExitInterview_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ExpenseReimbursementItem] ADD CONSTRAINT [FK_ExpenseReimbursementItem_ExpenseReimbursement_expenseReimbursementId] FOREIGN KEY ([expenseReimbursementId]) REFERENCES [dbo].[ExpenseReimbursement]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[FnFSettlement] ADD CONSTRAINT [FnFSettlement_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[FnFSettlement] ADD CONSTRAINT [FnFSettlement_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[FnFSettlement] ADD CONSTRAINT [FnFSettlement_exitInterviewId_fkey] FOREIGN KEY ([exitInterviewId]) REFERENCES [dbo].[ExitInterview]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[FnFSettlementLine] ADD CONSTRAINT [FnFSettlementLine_settlementId_fkey] FOREIGN KEY ([settlementId]) REFERENCES [dbo].[FnFSettlement]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[FullAndFinalConfig] ADD CONSTRAINT [FullAndFinalConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[GateNumberRegister] ADD CONSTRAINT [GateNumberRegister_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GNRLineItem] ADD CONSTRAINT [GNRLineItem_gnrId_fkey] FOREIGN KEY ([gnrId]) REFERENCES [dbo].[GateNumberRegister]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GoalTemplateKpi] ADD CONSTRAINT [GoalTemplateKpi_kpiId_fkey] FOREIGN KEY ([kpiId]) REFERENCES [dbo].[Kpi]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GoalTemplateKpi] ADD CONSTRAINT [GoalTemplateKpi_templateKraId_fkey] FOREIGN KEY ([templateKraId]) REFERENCES [dbo].[GoalTemplateKra]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[GoalTemplateKra] ADD CONSTRAINT [GoalTemplateKra_kraId_fkey] FOREIGN KEY ([kraId]) REFERENCES [dbo].[Kra]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GoalTemplateKra] ADD CONSTRAINT [GoalTemplateKra_templateId_fkey] FOREIGN KEY ([templateId]) REFERENCES [dbo].[GoalTemplate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Grade] ADD CONSTRAINT [Grade_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GradeDesignationMapping] ADD CONSTRAINT [GradeDesignationMapping_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GradeDesignationMapping] ADD CONSTRAINT [GradeDesignationMapping_gradeId_fkey] FOREIGN KEY ([gradeId]) REFERENCES [dbo].[Grade]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GratuityNomination] ADD CONSTRAINT [GratuityNomination_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[GratuityNominee] ADD CONSTRAINT [GratuityNominee_nominationId_fkey] FOREIGN KEY ([nominationId]) REFERENCES [dbo].[GratuityNomination]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[GratuityPolicy] ADD CONSTRAINT [GratuityPolicy_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GratuityRecord] ADD CONSTRAINT [GratuityRecord_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GratuityRecord] ADD CONSTRAINT [GratuityRecord_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GratuityRecord] ADD CONSTRAINT [GratuityRecord_exitInterviewId_fkey] FOREIGN KEY ([exitInterviewId]) REFERENCES [dbo].[ExitInterview]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GrossSplitRule] ADD CONSTRAINT [GrossSplitRule_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[GrossSplitRule] ADD CONSTRAINT [GrossSplitRule_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[HealthInsuranceConfig] ADD CONSTRAINT [HealthInsuranceConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[HolidayMaster] ADD CONSTRAINT [HolidayMaster_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[IncentivePolicy] ADD CONSTRAINT [IncentivePolicy_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[InductionAssignment] ADD CONSTRAINT [InductionAssignment_inductionProgramId_fkey] FOREIGN KEY ([inductionProgramId]) REFERENCES [dbo].[InductionProgram]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InsuranceForm] ADD CONSTRAINT [InsuranceForm_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Internship] ADD CONSTRAINT [Internship_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Internship] ADD CONSTRAINT [Internship_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Internship] ADD CONSTRAINT [Internship_mentorId_fkey] FOREIGN KEY ([mentorId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Internship] ADD CONSTRAINT [Internship_policyId_fkey] FOREIGN KEY ([policyId]) REFERENCES [dbo].[InternshipPolicy]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewCriteria] ADD CONSTRAINT [InterviewCriteria_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewCriteria] ADD CONSTRAINT [InterviewCriteria_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewCriteria] ADD CONSTRAINT [InterviewCriteria_interviewLevelId_fkey] FOREIGN KEY ([interviewLevelId]) REFERENCES [dbo].[InterviewLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewCriteria] ADD CONSTRAINT [InterviewCriteria_interviewTypeId_fkey] FOREIGN KEY ([interviewTypeId]) REFERENCES [dbo].[InterviewType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewEvaluation] ADD CONSTRAINT [InterviewEvaluation_criteriaId_fkey] FOREIGN KEY ([criteriaId]) REFERENCES [dbo].[InterviewCriteria]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewEvaluation] ADD CONSTRAINT [InterviewEvaluation_scheduleId_fkey] FOREIGN KEY ([scheduleId]) REFERENCES [dbo].[InterviewSchedule]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewEvaluation] ADD CONSTRAINT [InterviewEvaluation_submittedById_fkey] FOREIGN KEY ([submittedById]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewEvaluationSummary] ADD CONSTRAINT [InterviewEvaluationSummary_scheduleId_fkey] FOREIGN KEY ([scheduleId]) REFERENCES [dbo].[InterviewSchedule]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewLevel] ADD CONSTRAINT [InterviewLevel_interviewTypeId_fkey] FOREIGN KEY ([interviewTypeId]) REFERENCES [dbo].[InterviewType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewPanel] ADD CONSTRAINT [InterviewPanel_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewPanel] ADD CONSTRAINT [InterviewPanel_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewPanel] ADD CONSTRAINT [InterviewPanel_eligibleInterviewerId_fkey] FOREIGN KEY ([eligibleInterviewerId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewPanel] ADD CONSTRAINT [InterviewPanel_interviewLevelId_fkey] FOREIGN KEY ([interviewLevelId]) REFERENCES [dbo].[InterviewLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewPanel] ADD CONSTRAINT [InterviewPanel_interviewTypeId_fkey] FOREIGN KEY ([interviewTypeId]) REFERENCES [dbo].[InterviewType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewProcess] ADD CONSTRAINT [InterviewProcess_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewProcess] ADD CONSTRAINT [InterviewProcess_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewProcessLevel] ADD CONSTRAINT [InterviewProcessLevel_interviewLevelId_fkey] FOREIGN KEY ([interviewLevelId]) REFERENCES [dbo].[InterviewLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewProcessLevel] ADD CONSTRAINT [InterviewProcessLevel_interviewTypeId_fkey] FOREIGN KEY ([interviewTypeId]) REFERENCES [dbo].[InterviewType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewProcessLevel] ADD CONSTRAINT [InterviewProcessLevel_processId_fkey] FOREIGN KEY ([processId]) REFERENCES [dbo].[InterviewProcess]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewSchedule] ADD CONSTRAINT [InterviewSchedule_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewSchedule] ADD CONSTRAINT [InterviewSchedule_interviewerId_fkey] FOREIGN KEY ([interviewerId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewSchedule] ADD CONSTRAINT [InterviewSchedule_interviewLevelId_fkey] FOREIGN KEY ([interviewLevelId]) REFERENCES [dbo].[InterviewLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewSchedule] ADD CONSTRAINT [InterviewSchedule_interviewTypeId_fkey] FOREIGN KEY ([interviewTypeId]) REFERENCES [dbo].[InterviewType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewSchedule] ADD CONSTRAINT [InterviewSchedule_unitId_fkey] FOREIGN KEY ([unitId]) REFERENCES [dbo].[Unit]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewScoreConfig] ADD CONSTRAINT [InterviewScoreConfig_criteriaId_fkey] FOREIGN KEY ([criteriaId]) REFERENCES [dbo].[InterviewCriteria]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewScoreConfig] ADD CONSTRAINT [InterviewScoreConfig_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewScoreConfig] ADD CONSTRAINT [InterviewScoreConfig_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewScoreConfig] ADD CONSTRAINT [InterviewScoreConfig_interviewLevelId_fkey] FOREIGN KEY ([interviewLevelId]) REFERENCES [dbo].[InterviewLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[InterviewScoreConfig] ADD CONSTRAINT [InterviewScoreConfig_interviewTypeId_fkey] FOREIGN KEY ([interviewTypeId]) REFERENCES [dbo].[InterviewType]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobDescription] ADD CONSTRAINT [JobDescription_createdByUserId_fkey] FOREIGN KEY ([createdByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobDescription] ADD CONSTRAINT [JobDescription_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobDescription] ADD CONSTRAINT [JobDescription_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobDescriptionTag] ADD CONSTRAINT [JobDescriptionTag_jobDescriptionId_fkey] FOREIGN KEY ([jobDescriptionId]) REFERENCES [dbo].[JobDescription]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobDescriptionVersion] ADD CONSTRAINT [JobDescriptionVersion_editedByUserId_fkey] FOREIGN KEY ([editedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobDescriptionVersion] ADD CONSTRAINT [JobDescriptionVersion_jobDescriptionId_fkey] FOREIGN KEY ([jobDescriptionId]) REFERENCES [dbo].[JobDescription]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_categoryId_fkey] FOREIGN KEY ([categoryId]) REFERENCES [dbo].[Category]([id]) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_employeeTypeId_fkey] FOREIGN KEY ([employeeTypeId]) REFERENCES [dbo].[EmployeeType]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_gradeId_fkey] FOREIGN KEY ([gradeId]) REFERENCES [dbo].[Grade]([id]) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_levelId_fkey] FOREIGN KEY ([levelId]) REFERENCES [dbo].[Level]([id]) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_shiftMasterId_fkey] FOREIGN KEY ([shiftMasterId]) REFERENCES [dbo].[ShiftMaster]([id]) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_shiftRotationPlanId_fkey] FOREIGN KEY ([shiftRotationPlanId]) REFERENCES [dbo].[ShiftRotationPlan]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_subDepartmentId_fkey] FOREIGN KEY ([subDepartmentId]) REFERENCES [dbo].[SubDepartment]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobInfo] ADD CONSTRAINT [JobInfo_unitId_fkey] FOREIGN KEY ([unitId]) REFERENCES [dbo].[Unit]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_createdByUserId_fkey] FOREIGN KEY ([createdByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_jdId_fkey] FOREIGN KEY ([jdId]) REFERENCES [dbo].[JobDescription]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_locationId_fkey] FOREIGN KEY ([locationId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JobPosting] ADD CONSTRAINT [JobPosting_requisitionId_fkey] FOREIGN KEY ([requisitionId]) REFERENCES [dbo].[ManpowerRequisition]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JoiningApprovalMatrix] ADD CONSTRAINT [JoiningApprovalMatrix_approverId_fkey] FOREIGN KEY ([approverId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JoiningApprovalMatrix] ADD CONSTRAINT [JoiningApprovalMatrix_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JoiningApprovalMatrix] ADD CONSTRAINT [JoiningApprovalMatrix_designationLevelId_fkey] FOREIGN KEY ([designationLevelId]) REFERENCES [dbo].[DesignationLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JoiningForm] ADD CONSTRAINT [JoiningForm_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JoiningForm] ADD CONSTRAINT [JoiningForm_verifiedById_fkey] FOREIGN KEY ([verifiedById]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JoiningReport] ADD CONSTRAINT [JoiningReport_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[JoiningReport] ADD CONSTRAINT [JoiningReport_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[JoiningReport] ADD CONSTRAINT [JoiningReport_locationId_fkey] FOREIGN KEY ([locationId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Kpi] ADD CONSTRAINT [Kpi_kraId_fkey] FOREIGN KEY ([kraId]) REFERENCES [dbo].[Kra]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[KpiRevision] ADD CONSTRAINT [KpiRevision_goalKpiId_fkey] FOREIGN KEY ([goalKpiId]) REFERENCES [dbo].[EmployeeGoalKpi]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LeaveApplication] ADD CONSTRAINT [LeaveApplication_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LeaveApplication] ADD CONSTRAINT [LeaveApplication_leaveMasterId_fkey] FOREIGN KEY ([leaveMasterId]) REFERENCES [dbo].[LeaveMaster]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LeaveBalance] ADD CONSTRAINT [LeaveBalance_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LeaveBalance] ADD CONSTRAINT [LeaveBalance_leaveMasterId_fkey] FOREIGN KEY ([leaveMasterId]) REFERENCES [dbo].[LeaveMaster]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LeaveEncashmentConfig] ADD CONSTRAINT [LeaveEncashmentConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LeaveTypeMaster] ADD CONSTRAINT [LeaveTypeMaster_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Level] ADD CONSTRAINT [Level_gradeId_fkey] FOREIGN KEY ([gradeId]) REFERENCES [dbo].[Grade]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[LicDeductionConfig] ADD CONSTRAINT [LicDeductionConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Loan] ADD CONSTRAINT [Loan_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Loan] ADD CONSTRAINT [Loan_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Loan] ADD CONSTRAINT [Loan_loanTypeId_fkey] FOREIGN KEY ([loanTypeId]) REFERENCES [dbo].[LoanType]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LoanInstallment] ADD CONSTRAINT [LoanInstallment_loanId_fkey] FOREIGN KEY ([loanId]) REFERENCES [dbo].[Loan]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LomConfig] ADD CONSTRAINT [LomConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[LwfRate] ADD CONSTRAINT [LwfRate_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ManpowerRequisition] ADD CONSTRAINT [ManpowerRequisition_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ManpowerRequisition] ADD CONSTRAINT [ManpowerRequisition_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ManpowerRequisition] ADD CONSTRAINT [ManpowerRequisition_locationId_fkey] FOREIGN KEY ([locationId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ManpowerRequisition] ADD CONSTRAINT [ManpowerRequisition_raisedByUserId_fkey] FOREIGN KEY ([raisedByUserId]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ManualArrear] ADD CONSTRAINT [ManualArrear_appliedPayrollRunId_fkey] FOREIGN KEY ([appliedPayrollRunId]) REFERENCES [dbo].[PayrollRun]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ManualArrear] ADD CONSTRAINT [ManualArrear_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ManualArrear] ADD CONSTRAINT [ManualArrear_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[MispunchCorrection] ADD CONSTRAINT [MispunchCorrection_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[MispunchPolicy] ADD CONSTRAINT [FK_MispunchPolicy_Company] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[MonthlyAttendanceSummary] ADD CONSTRAINT [MonthlyAttendanceSummary_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[MonthlyTrainingPlanLine] ADD CONSTRAINT [MonthlyTrainingPlanLine_monthlyPlanId_fkey] FOREIGN KEY ([monthlyPlanId]) REFERENCES [dbo].[MonthlyTrainingPlan]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[MonthlyTrainingPlanLine] ADD CONSTRAINT [MonthlyTrainingPlanLine_trainingProgramId_fkey] FOREIGN KEY ([trainingProgramId]) REFERENCES [dbo].[TrainingProgram]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OfferLetter] ADD CONSTRAINT [OfferLetter_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[OfferLetter] ADD CONSTRAINT [OfferLetter_createdById_fkey] FOREIGN KEY ([createdById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OfferLetter] ADD CONSTRAINT [OfferLetter_locationId_fkey] FOREIGN KEY ([locationId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OfferLetter] ADD CONSTRAINT [OfferLetter_offerTemplateId_fkey] FOREIGN KEY ([offerTemplateId]) REFERENCES [dbo].[OfferTemplate]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OfferLetter] ADD CONSTRAINT [OfferLetter_reportingManagerId_fkey] FOREIGN KEY ([reportingManagerId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OfferLetter] ADD CONSTRAINT [OfferLetter_unitId_fkey] FOREIGN KEY ([unitId]) REFERENCES [dbo].[Unit]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OfferTemplate] ADD CONSTRAINT [OfferTemplate_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OfferTemplate] ADD CONSTRAINT [OfferTemplate_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OnDutyRequest] ADD CONSTRAINT [FK_OnDutyRequest_employee] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OtConversionRequest] ADD CONSTRAINT [OtConversionRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OTIncentiveSlab] ADD CONSTRAINT [OTIncentiveSlab_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[OTPlan] ADD CONSTRAINT [OTPlan_payComponentId_fkey] FOREIGN KEY ([payComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[OTRequest] ADD CONSTRAINT [OTRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PasswordResetToken] ADD CONSTRAINT [PasswordResetToken_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PayrollDisplayConfig] ADD CONSTRAINT [PayrollDisplayConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PayrollLine] ADD CONSTRAINT [PayrollLine_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PayrollLine] ADD CONSTRAINT [PayrollLine_payrollRunId_fkey] FOREIGN KEY ([payrollRunId]) REFERENCES [dbo].[PayrollRun]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PayrollLineComponent] ADD CONSTRAINT [PayrollLineComponent_payrollLineId_fkey] FOREIGN KEY ([payrollLineId]) REFERENCES [dbo].[PayrollLine]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PayrollLineComponent] ADD CONSTRAINT [PayrollLineComponent_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PayrollRun] ADD CONSTRAINT [PayrollRun_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PayrollValidationConfig] ADD CONSTRAINT [PayrollValidationConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PayrollWorkflowConfig] ADD CONSTRAINT [PayrollWorkflowConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PermissionPolicy] ADD CONSTRAINT [PermissionPolicy_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PermissionRequest] ADD CONSTRAINT [PermissionRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PersonalDetails] ADD CONSTRAINT [PersonalDetails_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PetrolAllowanceEntry] ADD CONSTRAINT [PetrolAllowanceEntry_claimId_fkey] FOREIGN KEY ([claimId]) REFERENCES [dbo].[PetrolClaim]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PetrolAllowanceEntry] ADD CONSTRAINT [PetrolAllowanceEntry_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PetrolClaim] ADD CONSTRAINT [PetrolClaim_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PfNomination] ADD CONSTRAINT [PfNomination_candidateId_fkey] FOREIGN KEY ([candidateId]) REFERENCES [dbo].[Candidate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PfNominee] ADD CONSTRAINT [PfNominee_nominationId_fkey] FOREIGN KEY ([nominationId]) REFERENCES [dbo].[PfNomination]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PfRateComponent] ADD CONSTRAINT [PfRateComponent_pfRateId_fkey] FOREIGN KEY ([pfRateId]) REFERENCES [dbo].[PfRate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PfRateComponent] ADD CONSTRAINT [PfRateComponent_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PmsIncentive] ADD CONSTRAINT [PmsIncentive_configId_fkey] FOREIGN KEY ([configId]) REFERENCES [dbo].[PmsIncentiveConfig]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PmsIncentive] ADD CONSTRAINT [PmsIncentive_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[PmsIncentive] ADD CONSTRAINT [PmsIncentive_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PmsIncentiveConfig] ADD CONSTRAINT [PmsIncentiveConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[PmsIncentiveConfig] ADD CONSTRAINT [PmsIncentiveConfig_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Project] ADD CONSTRAINT [Project_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ProjectAssignment] ADD CONSTRAINT [ProjectAssignment_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ProjectAssignment] ADD CONSTRAINT [ProjectAssignment_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ProjectAssignment] ADD CONSTRAINT [ProjectAssignment_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[Project]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[QuestionBank] ADD CONSTRAINT [QuestionBank_groupId_fkey] FOREIGN KEY ([groupId]) REFERENCES [dbo].[QuestionBankGroup]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RecruitmentApprovalMatrix] ADD CONSTRAINT [RecruitmentApprovalMatrix_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RecruitmentApprovalMatrix] ADD CONSTRAINT [RecruitmentApprovalMatrix_designationId_fkey] FOREIGN KEY ([designationId]) REFERENCES [dbo].[Designation]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Role] ADD CONSTRAINT [Role_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[RolePermission] ADD CONSTRAINT [RolePermission_permissionId_fkey] FOREIGN KEY ([permissionId]) REFERENCES [dbo].[Permission]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[RolePermission] ADD CONSTRAINT [RolePermission_roleId_fkey] FOREIGN KEY ([roleId]) REFERENCES [dbo].[Role]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[RoundingConfig] ADD CONSTRAINT [RoundingConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryArrear] ADD CONSTRAINT [SalaryArrear_appliedPayrollRunId_fkey] FOREIGN KEY ([appliedPayrollRunId]) REFERENCES [dbo].[PayrollRun]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryArrear] ADD CONSTRAINT [SalaryArrear_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryArrear] ADD CONSTRAINT [SalaryArrear_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryArrear] ADD CONSTRAINT [SalaryArrear_salaryRevisionRequestId_fkey] FOREIGN KEY ([salaryRevisionRequestId]) REFERENCES [dbo].[SalaryRevisionRequest]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryArrearMonth] ADD CONSTRAINT [SalaryArrearMonth_salaryArrearId_fkey] FOREIGN KEY ([salaryArrearId]) REFERENCES [dbo].[SalaryArrear]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryComponent] ADD CONSTRAINT [SalaryComponent_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryRevisionComponent] ADD CONSTRAINT [SalaryRevisionComponent_salaryComponentId_fkey] FOREIGN KEY ([salaryComponentId]) REFERENCES [dbo].[SalaryComponent]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryRevisionComponent] ADD CONSTRAINT [SalaryRevisionComponent_salaryRevisionRequestId_fkey] FOREIGN KEY ([salaryRevisionRequestId]) REFERENCES [dbo].[SalaryRevisionRequest]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryRevisionRequest] ADD CONSTRAINT [SalaryRevisionRequest_appliedRevisionId_fkey] FOREIGN KEY ([appliedRevisionId]) REFERENCES [dbo].[EmployeeSalaryRevision]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryRevisionRequest] ADD CONSTRAINT [SalaryRevisionRequest_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryRevisionRequest] ADD CONSTRAINT [SalaryRevisionRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SalaryStructure] ADD CONSTRAINT [SalaryStructure_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftAssignmentOverride] ADD CONSTRAINT [ShiftAssignmentOverride_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftAssignmentOverride] ADD CONSTRAINT [ShiftAssignmentOverride_shiftMasterId_fkey] FOREIGN KEY ([shiftMasterId]) REFERENCES [dbo].[ShiftMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftChangeNotification] ADD CONSTRAINT [ShiftChangeNotification_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftChangeNotification] ADD CONSTRAINT [ShiftChangeNotification_newShiftMasterId_fkey] FOREIGN KEY ([newShiftMasterId]) REFERENCES [dbo].[ShiftMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftChangeNotification] ADD CONSTRAINT [ShiftChangeNotification_oldShiftMasterId_fkey] FOREIGN KEY ([oldShiftMasterId]) REFERENCES [dbo].[ShiftMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftChangeRequest] ADD CONSTRAINT [ShiftChangeRequest_currentShiftMasterId_fkey] FOREIGN KEY ([currentShiftMasterId]) REFERENCES [dbo].[ShiftMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftChangeRequest] ADD CONSTRAINT [ShiftChangeRequest_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftChangeRequest] ADD CONSTRAINT [ShiftChangeRequest_requestedShiftMasterId_fkey] FOREIGN KEY ([requestedShiftMasterId]) REFERENCES [dbo].[ShiftMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftRotationSlot] ADD CONSTRAINT [ShiftRotationSlot_shiftMasterId_fkey] FOREIGN KEY ([shiftMasterId]) REFERENCES [dbo].[ShiftMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[ShiftRotationSlot] ADD CONSTRAINT [ShiftRotationSlot_shiftRotationPlanId_fkey] FOREIGN KEY ([shiftRotationPlanId]) REFERENCES [dbo].[ShiftRotationPlan]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Site] ADD CONSTRAINT [Site_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SiteVisitLog] ADD CONSTRAINT [FK_SiteVisitLog_Company] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SiteVisitLog] ADD CONSTRAINT [FK_SiteVisitLog_Employee] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SiteVisitLog] ADD CONSTRAINT [FK_SiteVisitLog_Site] FOREIGN KEY ([siteId]) REFERENCES [dbo].[Site]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SkillRequirement] ADD CONSTRAINT [SkillRequirement_requiredLevelId_fkey] FOREIGN KEY ([requiredLevelId]) REFERENCES [dbo].[SkillLevel]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SkillRequirement] ADD CONSTRAINT [SkillRequirement_skillId_fkey] FOREIGN KEY ([skillId]) REFERENCES [dbo].[Skill]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[StatePtConfig] ADD CONSTRAINT [StatePtConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[SubDepartment] ADD CONSTRAINT [SubDepartment_departmentId_fkey] FOREIGN KEY ([departmentId]) REFERENCES [dbo].[Department]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[TdsInvestmentDeclaration] ADD CONSTRAINT [TdsInvestmentDeclaration_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[TdsInvestmentDeclaration] ADD CONSTRAINT [TdsInvestmentDeclaration_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TdsInvestmentProof] ADD CONSTRAINT [TdsInvestmentProof_declarationId_fkey] FOREIGN KEY ([declarationId]) REFERENCES [dbo].[TdsInvestmentDeclaration]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[TdsRegimeConfig] ADD CONSTRAINT [TdsRegimeConfig_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[TrainingAttendance] ADD CONSTRAINT [TrainingAttendance_nominationId_fkey] FOREIGN KEY ([nominationId]) REFERENCES [dbo].[TrainingNomination]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TrainingAttendance] ADD CONSTRAINT [TrainingAttendance_trainingScheduleId_fkey] FOREIGN KEY ([trainingScheduleId]) REFERENCES [dbo].[TrainingSchedule]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TrainingChecklistItem] ADD CONSTRAINT [TrainingChecklistItem_checklistId_fkey] FOREIGN KEY ([checklistId]) REFERENCES [dbo].[TrainingChecklist]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TrainingFeedback] ADD CONSTRAINT [TrainingFeedback_trainingScheduleId_fkey] FOREIGN KEY ([trainingScheduleId]) REFERENCES [dbo].[TrainingSchedule]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TrainingNomination] ADD CONSTRAINT [TrainingNomination_trainingScheduleId_fkey] FOREIGN KEY ([trainingScheduleId]) REFERENCES [dbo].[TrainingSchedule]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[Unit] ADD CONSTRAINT [Unit_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_roleId_fkey] FOREIGN KEY ([roleId]) REFERENCES [dbo].[Role]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[VisitorGatePass] ADD CONSTRAINT [VisitorGatePass_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[VisitorGatePass] ADD CONSTRAINT [VisitorGatePass_personToMeetId_fkey] FOREIGN KEY ([personToMeetId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[WfhRequest] ADD CONSTRAINT [FK_WfhRequest_employee] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[YearlyLeaveCalendar] ADD CONSTRAINT [YearlyLeaveCalendar_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[YearlyLeaveCalendar] ADD CONSTRAINT [YearlyLeaveCalendar_leaveTypeMasterId_fkey] FOREIGN KEY ([leaveTypeMasterId]) REFERENCES [dbo].[LeaveTypeMaster]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

