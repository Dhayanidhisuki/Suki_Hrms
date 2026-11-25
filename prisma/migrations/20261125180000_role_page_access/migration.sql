-- Per-page View / Edit for a role (Admin > Roles > Module Management).
-- A role with no rows follows its module permissions, exactly as before.
-- Additive. Safe to run again.
IF OBJECT_ID('dbo.RolePageAccess', 'U') IS NULL
  CREATE TABLE [dbo].[RolePageAccess] (
    [id] INT NOT NULL IDENTITY(1,1),
    [roleId] INT NOT NULL,
    [path] NVARCHAR(200) NOT NULL,
    [level] NVARCHAR(10) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RolePageAccess_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RolePageAccess_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [RolePageAccess_roleId_path_key] UNIQUE NONCLUSTERED ([roleId], [path]),
    CONSTRAINT [RolePageAccess_roleId_fkey] FOREIGN KEY ([roleId]) REFERENCES [dbo].[Role]([id]) ON DELETE CASCADE ON UPDATE NO ACTION
  );
