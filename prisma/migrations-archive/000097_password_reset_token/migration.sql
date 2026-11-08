-- Forgot-password flow. Only the SHA-256 hash of the raw reset token is
-- stored; the raw token lives only in the emailed link.
CREATE TABLE [dbo].[PasswordResetToken] (
    [id] INT NOT NULL IDENTITY(1,1),
    [userId] INT NOT NULL,
    [tokenHash] NVARCHAR(64) NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    [usedAt] DATETIME2 NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PasswordResetToken_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PasswordResetToken_pkey] PRIMARY KEY ([id]),
    CONSTRAINT [PasswordResetToken_tokenHash_key] UNIQUE ([tokenHash]),
    CONSTRAINT [PasswordResetToken_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[User] ([id]) ON DELETE CASCADE
);
CREATE INDEX [PasswordResetToken_userId_idx] ON [dbo].[PasswordResetToken]([userId]);
